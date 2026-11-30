/* Coog Estates — same-origin HTTPS room transport. */
(function () {
  'use strict';

  const POLL_MS = 1250;

  class Events {
    handlers = new Map();
    on(event, callback) {
      if (!this.handlers.has(event)) this.handlers.set(event, []);
      this.handlers.get(event).push(callback);
    }
    emit(event, ...args) {
      for (const callback of this.handlers.get(event) || []) callback(...args);
    }
  }

  class RoomChannel extends Events {
    open = true;
    buffer = [];
    sent = 0;
    received = 0;
    revision = 0;
    delivered = 0;

    constructor(peer, id, label) {
      super();
      this.peer = peer;
      this.id = id;
      this.label = label;
    }
    send(text) {
      if (!this.open) return;
      this.buffer.push({ n: ++this.sent, text });
      if (this.buffer.length > 12) {
        // Preserve the initial room handshake while dropping older updates.
        const first = JSON.parse(this.buffer[0].text).kind;
        this.buffer.splice(first === 'hello' || first === 'welcome' ? 1 : 0, 1);
      }
      this.revision++;
      this.peer.wake(35);
    }
    accept(items) {
      for (const item of items) {
        if (!this.open) break;
        if (item.n <= this.received) continue;
        this.received = item.n;
        this.emit('data', item.text);
      }
    }
    end() {
      if (!this.open) return;
      this.open = false;
      this.emit('close');
    }
    close() {
      if (!this.open) return;
      this.revision++;
      this.end();
      if (this.peer.host) this.peer.wake(35);
      else this.peer.destroy();
    }
  }

  async function post(payload, keepalive = false) {
    const response = await fetch('/api/room', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), keepalive, signal: AbortSignal.timeout?.(5500),
    });
    const value = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(value.error || 'The room service is unavailable.');
      error.status = response.status;
      throw error;
    }
    return value;
  }

  class RelayPeer extends Events {
    destroyed = false;
    busy = false;
    contacts = new Map();
    failures = 0;

    constructor(room, host, label) {
      super();
      this.room = room;
      this.host = host;
      this.label = label;
      this.leaving = () => this.destroy();
      addEventListener('pagehide', this.leaving);
      this.open();
    }

    request(op, fields, keepalive) {
      return post({ room: this.room, op, ...fields }, keepalive);
    }
    async open() {
      try {
        const access = await this.request(this.host ? 'create' : 'join');
        if (this.destroyed) return;
        this.access = access;
        this.emit('open');
        this.wake(30);
      } catch (error) {
        if (this.destroyed) return;
        this.emit('error', {
          type: error.status === 409 ? 'relay-refused' : 'relay-unavailable',
          message: error.message,
          status: error.status,
        });
      }
    }
    connect(hostId, options) {
      this.channel = new RoomChannel(this, hostId, options.label);
      queueMicrotask(() => { if (this.channel.open) this.channel.emit('open'); });
      return this.channel;
    }
    wake(delay) {
      if (this.destroyed || this.busy || !this.access) return;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.sync(), delay);
    }
    async sync() {
      this.busy = true;
      try {
        if (this.host) await this.syncHost();
        else await this.syncGuest();
        this.failures = 0;
      } catch (error) {
        if (this.destroyed) return;
        if ([403, 404, 409, 410].includes(error.status) || ++this.failures >= 5) {
          this.emit('error', { type: 'relay-refused', message: error.message });
          this.destroy();
        }
      } finally {
        this.busy = false;
        const channels = this.host ? [...this.contacts.values()] : [this.channel];
        const pending = channels.some((channel) => channel && channel.revision > channel.delivered);
        this.wake(pending && !this.failures ? 35 : POLL_MS);
      }
    }
    async syncHost() {
      const active = [...this.contacts.values()].filter((channel) => channel.open || channel.revision > channel.delivered);
      const pending = active.filter((channel) => channel.revision > channel.delivered)
        .map((channel) => ({ channel, revision: channel.revision, id: channel.id, items: channel.buffer.slice(), closed: !channel.open }));
      const response = await this.request('host', {
        token: this.access.token, known: active.filter((channel) => channel.open).map((channel) => channel.id),
        writes: pending.map(({ id, items, closed }) => ({ id, items, closed })),
      });
      if (this.destroyed) return;
      for (const item of pending) item.channel.delivered = item.revision;
      for (const guest of response.guests) {
        let channel = this.contacts.get(guest.id);
        if (!guest.connected) {
          channel?.end();
          this.contacts.delete(guest.id);
          continue;
        }
        if (!channel) {
          channel = new RoomChannel(this, guest.id, this.label);
          this.contacts.set(guest.id, channel);
          this.emit('connection', channel);
        }
        channel.accept(guest.items);
      }
      const present = new Set(response.guests.map((guest) => guest.id));
      for (const [id, channel] of this.contacts) if (!channel.open && !present.has(id)) this.contacts.delete(id);
    }
    async syncGuest() {
      const channel = this.channel;
      if (!channel?.open) return;
      const revision = channel.revision;
      const response = await this.request('guest', {
        ...this.access, items: revision > channel.delivered ? channel.buffer.slice() : undefined,
      });
      if (this.destroyed) return;
      this.access.slot = response.slot;
      channel.delivered = revision;
      channel.accept(response.items);
    }
    destroy() {
      if (this.destroyed) return;
      this.destroyed = true;
      clearTimeout(this.timer);
      removeEventListener('pagehide', this.leaving);
      this.channel?.end();
      for (const channel of this.contacts.values()) channel.end();
      if (this.access) this.request(this.host ? 'close' : 'leave', this.access, true).catch(() => {});
    }
  }

  window.CoogRelayPeer = RelayPeer;
})();
