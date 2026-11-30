// HTTPS transport for short-lived Coog Estates rooms.
import { getCache } from '@vercel/functions';
import { randomBytes } from 'node:crypto';

const ROOM = /^coog-[2-9a-hj-np-z]{12}$/;
const TOKEN = /^[a-f0-9]{32}$/;
const SLOTS = 8;
const HEARTBEAT = 12_000;
const IDLE = 95_000;
const TTL = 120;
const HOST_KINDS = new Set(['welcome', 'refused', 'lobby', 'state', 'error']);
const GUEST_KINDS = new Set(['hello', 'look', 'action']);

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

function packets(items, allowed, limit) {
  if (!Array.isArray(items) || items.length > limit) throw new TypeError('Invalid room messages.');
  return items.map((item) => {
    const { n, text } = item || {};
    if (!Number.isSafeInteger(n) || n < 1 || typeof text !== 'string' || text.length > 65536) throw new TypeError('Invalid room message.');
    if (!allowed.has(JSON.parse(text)?.kind)) throw new TypeError('Invalid room message type.');
    return { n, text };
  });
}

function online(entry, now) {
  return entry && !entry.closed && now - entry.at < IDLE;
}

export function roomHandler(cache) {
  return async function fetch(request) {
    if (request.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);
    let body;
    try {
      const raw = await request.text();
      if (raw.length > 1_500_000) return json({ error: 'Room request is too large.' }, 413);
      body = JSON.parse(raw);
      if (!ROOM.test(body?.room || '')) return json({ error: 'Room not found.' }, 404);
    } catch {
      return json({ error: 'Invalid room request.' }, 400);
    }

    const { room, op, token, client, slot } = body;
    const now = Date.now();
    const prefix = `coog-relay-1/${room}/`;
    const get = (part) => cache.get(prefix + part);
    const put = (part, data) => cache.set(prefix + part, data, { ttl: TTL });
    const slotKey = (i) => `slot/${i}`;
    const fromGuest = (id) => `up/${id}`;
    const fromHost = (id) => `down/${id}`;

    try {
      const host = await get('host');
      if (op === 'create') {
        if (host && online(host, now)) return json({ error: 'Room code already in use.' }, 409);
        const key = randomBytes(16).toString('hex');
        await put('host', { key, at: now });
        return json({ token: key });
      }
      if (!online(host, now)) return json({ error: 'This room is closed or no longer available.' }, 404);

      if (op === 'host' || op === 'close') {
        if (!TOKEN.test(token || '') || token !== host.key) return json({ error: 'Host access required.' }, 403);
        if (op === 'close') {
          await put('host', { ...host, closed: true });
          return json({ ok: true });
        }
        const known = Array.isArray(body.known) ? body.known.filter((id) => TOKEN.test(id)).slice(0, SLOTS) : [];
        const writes = Array.isArray(body.writes) ? body.writes : [];
        if (writes.length > SLOTS) return json({ error: 'Too many room messages.' }, 400);
        const updates = writes.map(({ id, items, closed }) => {
          if (!TOKEN.test(id || '')) throw new TypeError('Invalid guest.');
          return [fromHost(id), { items: packets(items, HOST_KINDS, 12), closed: closed === true }];
        });
        if (now - host.at >= HEARTBEAT) updates.push(['host', { ...host, at: now }]);

        const [slots] = await Promise.all([
          Promise.all(Array.from({ length: SLOTS }, (_, i) => get(slotKey(i)))),
          Promise.all(updates.map(([key, data]) => put(key, data))),
        ]);
        const active = slots.filter((entry) => online(entry, now)).map((entry) => entry.id);
        const ids = [...new Set([...known, ...active])];
        const guests = await Promise.all(ids.map(async (id) => {
          const message = await get(fromGuest(id));
          return { id, connected: !!online(message, now), items: message?.items || [] };
        }));
        return json({ guests });
      }

      if (op === 'join') {
        const reservations = await Promise.all(Array.from({ length: SLOTS }, (_, i) => get(slotKey(i))));
        const empty = reservations.flatMap((entry, i) => online(entry, now) ? [] : [i]);
        if (!empty.length) return json({ error: 'This room is busy or full.' }, 409);
        // Guests write separate mailboxes. If two guests pick the same slot, the
        // unacknowledged guest can reserve another without replacing either mailbox.
        const id = randomBytes(16).toString('hex');
        const index = empty[randomBytes(1)[0] % empty.length];
        await Promise.all([
          put(slotKey(index), { id, at: now }),
          put(fromGuest(id), { slot: index, at: now, items: [] }),
        ]);
        return json({ client: id, slot: index });
      }

      if (op !== 'guest' && op !== 'leave') return json({ error: 'Unsupported room request.' }, 400);
      if (!TOKEN.test(client || '') || !Number.isInteger(slot) || slot < 0 || slot >= SLOTS) {
        return json({ error: 'Guest access required.' }, 403);
      }
      const [guest, down] = await Promise.all([get(fromGuest(client)), get(fromHost(client))]);
      if (!guest || guest.slot !== slot) return json({ error: 'Your connection expired. Rejoin the room.' }, 410);
      if (op === 'leave') {
        const reservation = await get(slotKey(slot));
        await Promise.all([
          put(fromGuest(client), { ...guest, at: now, closed: true }),
          reservation?.id === client && put(slotKey(slot), { ...reservation, closed: true }),
        ]);
        return json({ ok: true });
      }
      if (down?.closed) return json({ error: 'Disconnected from the room.' }, 410);
      const items = body.items === undefined ? guest.items : packets(body.items, GUEST_KINDS, 12);
      const writes = [];
      let index = slot;
      if (!down) {
        const reservation = await get(slotKey(slot));
        if (reservation?.id !== client) {
          const reservations = await Promise.all(Array.from({ length: SLOTS }, (_, i) => get(slotKey(i))));
          const free = reservations.findIndex((entry) => !online(entry, now));
          if (free < 0) return json({ error: 'The room is busy. Try joining again.' }, 409);
          index = free;
          writes.push(put(slotKey(index), { id: client, at: now }));
        } else if (now - reservation.at >= HEARTBEAT) writes.push(put(slotKey(slot), { id: client, at: now }));
      } else if (now - guest.at >= HEARTBEAT) {
        const reservation = await get(slotKey(slot));
        if (reservation?.id === client) writes.push(put(slotKey(slot), { id: client, at: now }));
      }
      if (body.items !== undefined || index !== slot || now - guest.at >= HEARTBEAT) {
        writes.push(put(fromGuest(client), { slot: index, at: now, items }));
      }
      await Promise.all(writes);
      return json({ slot: index, items: down?.items || [] });
    } catch (error) {
      if (error instanceof TypeError || error instanceof SyntaxError) return json({ error: 'Invalid room messages.' }, 400);
      return json({ error: 'The room service is temporarily unavailable.' }, 503);
    }
  };
}

export default { fetch: (request) => roomHandler(getCache())(request) };
