/* Coog Estates — browser rooms opened from a shareable HTTPS link. */
(function () {
  'use strict';

  const LABEL = 'coog-estates-link-v1';
  const MAX_PLAYERS = 6;
  const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const SHORT_CODE = /^[2-9A-HJ-NP-Z]{12}$/i;
  const LEGACY_ID = /^coog-[a-f0-9]{32}$/i;
  const validTicket = /^[a-f0-9]{32}$/;
  const randomId = () => crypto.randomUUID().replace(/-/g, '');
  const cleanName = (value) => typeof value === 'string' ? value.trim().slice(0, 18) : '';
  const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];

  function makeRoomId() {
    const code = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => CODE_ALPHABET[byte & 31]).join('');
    return `coog-${code.toLowerCase()}`;
  }

  function roomFromCode(text) {
    const value = text.trim();
    if (LEGACY_ID.test(value)) return value.toLowerCase();
    const code = value.replace(/^coog-/i, '').replace(/[\s-]/g, '');
    return SHORT_CODE.test(code) ? `coog-${code.toLowerCase()}` : null;
  }

  function roomFromUrl(url) {
    const fragment = new URLSearchParams(url.hash.slice(1));
    return roomFromCode(url.searchParams.get('room') || '') || roomFromCode(fragment.get('room') || '');
  }

  function parseInvite(text) {
    if (!text.trim()) return null;
    const id = roomFromCode(text);
    if (id) return id;
    try { return roomFromUrl(new URL(text.trim(), location.href)); } catch (e) { return null; }
  }

  function formatCode(id) {
    return LEGACY_ID.test(id) ? id : id.slice(5).toUpperCase().match(/.{4}/g).join('-');
  }

  function createRoom(callbacks) {
    const $ = (id) => document.getElementById(id);
    const dialog = $('dlg-online');
    const nameInput = $('online-name');
    const codeInput = $('online-room-code');
    const linkInput = $('online-link');
    const lobbyLink = $('room-lobby-link');
    const status = (message) => {
      $('online-status').textContent = message;
      $('room-lobby-status').textContent = message;
    };
    let invite = roomFromUrl(new URL(location.href));
    if (invite) codeInput.value = formatCode(invite);
    let room = null;
    let broker = null;
    let deciding = false;
    let joinTimer = 0;
    let signalingTimer = 0;

    const remotes = (host) => host.players.filter((player) => player.peer);
    const hostRoster = (host) => host.players.map(({ id, name, host: owner, isBot, peer, look }) => ({
      id, name, host: !!owner, isBot: !!isBot, connected: !peer || peer.ready, look,
    }));

    function publishLobby() {
      render();
      if (room?.role !== 'host' || room.started) return;
      const message = { kind: 'lobby', players: hostRoster(room), settings: room.settings, mode: room.settings?.mode };
      for (const seat of remotes(room)) seat.peer.send(message);
    }

    function showLobby() {
      if (!room || room.started) return;
      if (dialog.open) dialog.close();
      const host = room.role === 'host';
      callbacks.onLobby({
        host, connected: host || room.peer.ready, connecting: deciding,
        ownId: room.ownId, players: host ? hostRoster(room) : room.roster, settings: room.settings,
        canStart: host && canStart(),
      });
    }

    function canStart() {
      return room?.role === 'host' && !room.transportLost && !room.started && room.players.length >= 2 && remotes(room).every((seat) => seat.peer.ready);
    }

    function configure(settings) {
      if (room?.role !== 'host' || room.started) return;
      if (JSON.stringify(room.settings) === JSON.stringify(settings)) return;
      room.settings = settings;
      publishLobby();
    }

    function addBot() {
      if (room?.role !== 'host' || room.started || room.players.length >= MAX_PLAYERS) return;
      let n = 1;
      while (room.players.some((player) => player.name.toLowerCase() === `computer ${n}`)) n++;
      room.players.push({ id: room.nextId++, name: `Computer ${n}`, isBot: true,
        look: window.CoogEngine.normLook(null, room.players.length) });
      publishLobby();
    }

    function removePlayer(id) {
      if (room?.role !== 'host' || room.started) return;
      const player = room.players.find((p) => p.id === id);
      if (!player || (!player.isBot && (!player.peer || player.peer.ready))) return;
      room.players = room.players.filter((p) => p !== player);
      player.peer?.close();
      publishLobby();
    }

    function shuffle() {
      if (room?.role !== 'host' || room.started) return;
      for (let i = room.players.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [room.players[i], room.players[j]] = [room.players[j], room.players[i]];
      }
      publishLobby();
    }

    function setLook(id, look) {
      if (!room || room.started) return;
      if (room.role === 'guest') {
        if (id === room.ownId) room.peer.send({ kind: 'look', look });
        return;
      }
      const player = room.players.find((p) => p.id === id);
      if (!player || (!player.host && !player.isBot)) return;
      player.look = window.CoogEngine.normLook(look, room.players.indexOf(player));
      publishLobby();
    }

    function render() {
      const host = room?.role === 'host';
      const choosing = !room;
      $('online-welcome').hidden = !choosing;
      $('online-welcome-message').textContent = invite
        ? 'Enter your name to join your friend’s game.'
        : 'Create a room or paste a friend’s room code or invite link.';
      $('online-title').textContent = choosing ? (invite ? 'Join Coog Estates' : 'Play Online') : 'Online Room';
      $('online-create').hidden = false;
      $('online-join').hidden = false;
      $('online-room-code-field').hidden = !choosing;
      $('online-create').disabled = $('online-join').disabled = codeInput.disabled = deciding;
      $('online-lobby').hidden = !room;
      $('online-mode-field').hidden = true;
      $('online-invite').hidden = true;
      $('online-start').hidden = true;
      $('online-link-panel').hidden = !host;
      $('online-leave').hidden = !room;
      $('online-leave').textContent = host ? 'Close Room' : 'Leave Room';
      $('online-link-reconnect').hidden = room?.role !== 'guest' || room.peer.ready || deciding;


      const list = $('online-players');
      list.replaceChildren();
      showLobby();
      if (!room) return;
      if (!host) {
        const li = document.createElement('li');
        li.textContent = `Playing as ${room.name}`;
        list.append(li);
        return;
      }
      const url = new URL(location.pathname, location.origin);
      url.searchParams.set('room', room.id);
      lobbyLink.value = linkInput.value = url.href;
      $('room-lobby-code').value = formatCode(room.id);
      for (const seat of hostRoster(room)) {
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = `${seat.name} · ${seat.host ? 'You' : seat.isBot ? 'Computer' : seat.connected ? 'Connected' : 'Disconnected'}`;
        li.append(label);
        list.append(li);
      }
    }

    function transport(connection) {
      return {
        get ready() { return connection.open; },
        close() { connection.close(); },
        send(message) {
          if (!connection.open) return false;
          try { connection.send(JSON.stringify(message)); return true; } catch (e) { return false; }
        },
      };
    }

    function readMessage(text) {
      if (typeof text !== 'string' || text.length > 65536) return null;
      try { return JSON.parse(text); } catch (e) { return null; }
    }

    function receiveConnection(connection) {
      if (room?.role !== 'host' || connection.label !== LABEL || room.unverified.size >= 8) {
        connection.close();
        return;
      }
      const host = room;
      const peer = transport(connection);
      let seat;
      let ended = false;
      host.unverified.add(peer);
      const timer = setTimeout(() => {
        host.unverified.delete(peer);
        peer.close();
      }, 15000);
      function closed() {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        host.unverified.delete(peer);
        if (room === host && seat?.peer === peer && host.players.includes(seat)) {
          status(`${seat.name} disconnected.`);
          publishLobby();
        }
      }
      connection.on('close', closed);
      connection.on('error', () => { connection.close(); closed(); });
      connection.on('data', (text) => {
        if (room !== host) return;
        const message = readMessage(text);
        if (!message) return;
        if (seat) {
          if (seat.peer !== peer) return;
          if (host.started && message.kind === 'action') callbacks.onAction(seat, message);
          if (!host.started && message.kind === 'look') {
            seat.look = window.CoogEngine.normLook(message.look, host.players.indexOf(seat));
            publishLobby();
          }
          return;
        }
        if (message.kind !== 'hello' || typeof message.ticket !== 'string' || !validTicket.test(message.ticket)) return;
        const previous = host.players.find((entry) => entry.ticket === message.ticket);
        const name = previous?.name || cleanName(message.name);
        let refusal;
        if (!name) refusal = 'Enter a name to join the room.';
        else if (!previous && host.started) refusal = 'This game has already started.';
        else if (!previous && host.players.length >= MAX_PLAYERS) refusal = 'This room is full.';
        else if (!previous && host.players.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) refusal = 'Someone in the room already has that name.';
        clearTimeout(timer);
        host.unverified.delete(peer);
        if (refusal) {
          peer.send({ kind: 'refused', message: refusal });
          setTimeout(() => peer.close(), 500);
          return;
        }
        if (previous) {
          const oldPeer = previous.peer;
          previous.peer = peer;
          oldPeer.close();
          seat = previous;
        } else {
          seat = { id: host.nextId++, name, ticket: message.ticket, peer,
            look: window.CoogEngine.normLook(null, host.players.length) };
          host.players.push(seat);
        }
        peer.send({ kind: 'welcome', name, id: seat.id, started: host.started });
        status(`${name} joined.`);
        publishLobby();
        if (host.started) callbacks.onPeerReady(seat);
      });
    }

    function connect(name, hostId, attempt = 1, direct = LEGACY_ID.test(hostId || '')) {
      clearTimeout(joinTimer);
      clearTimeout(signalingTimer);
      const relay = !direct && window.CoogRelayPeer;
      if (!relay && (!window.Peer || !window.RTCPeerConnection)) {
        deciding = false;
        status('Online play is unavailable here. Open the game in Chrome or Safari and try again.');
        render();
        return;
      }
      deciding = true;
      status(hostId ? (attempt === 1 ? 'Finding the room…' : 'Retrying the connection…') : 'Creating your room…');
      render();
      const previous = broker;
      broker = null;
      previous?.destroy();
      const id = hostId ? `coog-client-${randomId()}` : (room?.id || makeRoomId());
      const peer = relay ? new window.CoogRelayPeer(hostId || id, !hostId, LABEL)
        : new window.Peer(id, { secure: true, config: { iceServers: ICE_SERVERS, sdpSemantics: 'unified-plan' } });
      broker = peer;
      let connection;
      let channel;
      let ticket;
      let greeted = false;
      let firstSnapshot = true;

      function fail(message, retryable = false) {
        if (broker !== peer) return;
        clearTimeout(joinTimer);
        broker = null;
        peer.destroy();
        if (hostId && retryable && !greeted && attempt === 1) {
          status('Retrying the connection…');
          joinTimer = setTimeout(() => connect(name, hostId, 2, direct), 600);
          return;
        }
        deciding = false;
        if (room?.role === 'guest') callbacks.onStatus();
        status(message);
        render();
      }
      joinTimer = setTimeout(() => fail(hostId
        ? 'The connection timed out. Check that the host’s tab is open. If it is, try Chrome or Safari on another network.'
        : 'Could not reach online play. Check your connection and try again.', true), attempt === 1 ? 12000 : 16000);

      if (!hostId) peer.on('connection', receiveConnection);
      peer.on('open', () => {
        if (broker !== peer) return;
        if (!hostId) {
          clearTimeout(joinTimer);
          deciding = false;
          if (room?.role !== 'host') room = { role: 'host', name, id, ownId: 1, started: false,
            players: [{ id: 1, name, host: true, look: window.CoogEngine.normLook(null, 0) }], nextId: 2, unverified: new Set() };
          status('Share the room link or code, then start when everyone is here.');
          render();
          return;
        }
        status('Connecting to the host…');
        const storageKey = `coog-estates.room.${hostId}`;
        ticket = randomId();
        try {
          const saved = sessionStorage.getItem(storageKey);
          if (validTicket.test(saved || '')) ticket = saved;
          else sessionStorage.setItem(storageKey, ticket);
        } catch (e) { /* The connection can still be used without session storage. */ }
        connection = peer.connect(hostId, { label: LABEL, reliable: true });
        channel = transport(connection);
        connection.on('open', () => channel.send({ kind: 'hello', name, ticket }));
        connection.on('error', () => fail('Could not connect to the host. Try Chrome or Safari on another network.', true));
        connection.on('close', () => fail('Disconnected from the room.', true));
        connection.on('data', (text) => {
          if (broker !== peer) return;
          const message = readMessage(text);
          if (!message) return;
          if (!greeted && message.kind === 'refused') {
            fail(typeof message.message === 'string' ? message.message : 'Could not join the room.');
            return;
          }
          if (!greeted && message.kind === 'welcome') {
            greeted = true;
            clearTimeout(joinTimer);
            deciding = false;
            const playerName = cleanName(message.name) || name;
            invite = hostId;
            room = { role: 'guest', name: playerName, ownId: message.id, peer: channel, started: message.started === true || !!room?.started,
              roster: room?.roster || [{ id: message.id, name: playerName, connected: true }], settings: room?.settings };
            status(room.started ? 'Reconnected.' : 'You’re in. Waiting for your friend to start the game.');
            render();
            callbacks.onStatus();
            return;
          }
          if (!greeted) return;
          if (message.kind === 'state') {
            if (firstSnapshot && dialog.open) dialog.close();
            firstSnapshot = false;
            room.started = true;
            callbacks.onSnapshot(message, channel);
          } else if (message.kind === 'lobby' && !room.started && Array.isArray(message.players)) {
            room.roster = message.players.slice(0, MAX_PLAYERS).filter((entry) => cleanName(entry?.name))
              .map((entry, k) => ({
                id: Number.isInteger(entry.id) ? entry.id : k + 1, name: cleanName(entry.name),
                host: entry.host === true, isBot: entry.isBot === true, connected: entry.connected === true,
                look: window.CoogEngine.normLook(entry.look, k),
              }));
            if (room.ownId == null) room.ownId = room.roster.find((player) => player.name === room.name)?.id;
            room.settings = message.settings || { mode: message.mode };
            showLobby();
          } else if (message.kind === 'error') callbacks.onError(message);
        });
      });
      peer.on('error', (error) => {
        if (broker !== peer) return;
        if (error.type === 'relay-unavailable' && !greeted) {
          if (hostId && error.status !== 404 && attempt === 1) {
            fail('The room service is temporarily unavailable.', true);
            return;
          }
          connect(name, hostId, attempt, true);
          return;
        }
        if (error.type === 'relay-refused') {
          if (room?.role === 'host' && !deciding) {
            room.transportLost = true;
            status('The room connection was lost. Close the room and create a new one.');
            render();
            return;
          }
          fail(error.message || 'The room service is temporarily unavailable.');
          return;
        }
        if (room?.role === 'host' && !deciding) {
          status('Someone could not connect. Ask them to reopen the room link.');
          return;
        }
        if (error.type === 'browser-incompatible') {
          fail('This browser can’t connect to online rooms. Open the invite in Chrome or Safari.');
          return;
        }
        fail(error.type === 'peer-unavailable'
          ? 'Room not found. Check the code and make sure the host still has the game open.'
          : 'Could not reach online play. Check your connection and try again.', true);
      });
      peer.on('disconnected', () => {
        if (broker !== peer || peer.destroyed) return;
        if (room?.role === 'host') {
          status('Reconnecting invitations…');
          clearTimeout(signalingTimer);
          signalingTimer = setTimeout(() => {
            if (broker === peer && !peer.destroyed && peer.disconnected) peer.reconnect();
          }, 1000);
        } else if (!greeted) fail('Connection service interrupted. Try again.', true);
      });
    }

    function begin(hostId) {
      const name = cleanName(nameInput.value);
      if (!name) { status('Enter your name first.'); nameInput.focus(); return; }
      if (!deciding) connect(name, hostId);
    }

    $('online-create').addEventListener('click', () => begin(null));
    function join() {
      const id = parseInvite(codeInput.value);
      if (!id) { status('Paste a valid room code or invite link.'); codeInput.focus(); return; }
      begin(id);
    }
    $('online-join').addEventListener('click', join);
    nameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        if (codeInput.value.trim()) join(); else begin(null);
      }
    });
    codeInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) join();
    });
    function bindCopy(button, field, label = 'Room link') {
      button.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(field.value);
          status(`${label} copied. Send it to your friends.`);
        } catch (e) {
          field.focus();
          field.select();
          status(`Copy the selected ${label.toLowerCase()}.`);
        }
      });
    }
    bindCopy($('online-link-copy'), linkInput);
    bindCopy($('room-lobby-copy'), lobbyLink);
    bindCopy($('room-lobby-copy-code'), $('room-lobby-code'), 'Room code');
    function retry() { if (!deciding && invite && room?.name) connect(room.name, invite); }
    $('online-link-reconnect').addEventListener('click', retry);
    $('room-lobby-reconnect').addEventListener('click', retry);
    function start(settings) {
      if (!canStart()) return;
      room.started = true;
      room.players.forEach((player, i) => { player.pid = i; });
      const players = room.players.map(({ name, isBot, look }) => ({ name, isBot, look }));
      callbacks.onStartGame({ ...settings, players }, room.players.find((player) => player.host).pid);
    }
    function closeRoom() {
      if (!callbacks.canLeave()) { status('Wait for the current move to finish.'); return; }
      if (room?.started && !window.confirm(room.role === 'host' ? 'Close the room and end this match for everyone?' : 'Leave this match?')) return;
      if (dialog.open) dialog.close();
      callbacks.onLeave();
    }
    $('online-leave').addEventListener('click', closeRoom);

    function open() {
      if (!window.CoogRelayPeer && (!window.Peer || !window.RTCPeerConnection)) { callbacks.onUnavailable(); return; }
      render();
      if (room && !room.started) return;
      if (!dialog.open) dialog.showModal();
      if (!room) nameInput.focus();
    }

    return {
      open, configure, addBot, removePlayer, shuffle, setLook, start, closeRoom,
      openFromLink() { if (invite) open(); },
      leave() {
        clearTimeout(joinTimer);
        clearTimeout(signalingTimer);
        const peer = broker;
        broker = null;
        room = null;
        deciding = false;
        peer?.destroy();
        if (invite) {
          invite = null;
          const url = new URL(location.href);
          url.searchParams.delete('room');
          if (new URLSearchParams(url.hash.slice(1)).has('room')) url.hash = '';
          history.replaceState(null, '', url);
        }
        codeInput.value = '';
        status('');
        render();
      },
      guestPeer: () => room?.role === 'guest' ? room.peer : null,
      seats: () => room?.role === 'host' ? remotes(room) : [],
    };
  }

  window.CoogLinkRoom = { createRoom };
})();
