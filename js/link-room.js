/* Coog Estates — browser rooms opened from a shareable HTTPS link. */
(function () {
  'use strict';

  const LABEL = 'coog-estates-link-v1';
  const MAX_PLAYERS = 6;
  const validRoom = /^coog-[a-f0-9]{32}$/;
  const validTicket = /^[a-f0-9]{32}$/;
  const randomId = () => crypto.randomUUID().replace(/-/g, '');
  const cleanName = (value) => typeof value === 'string' ? value.trim().slice(0, 18) : '';

  function createRoom(callbacks) {
    const $ = (id) => document.getElementById(id);
    const dialog = $('dlg-online');
    const nameInput = $('online-name');
    const linkInput = $('online-link');
    const lobbyLink = $('room-lobby-link');
    const status = (message) => {
      $('online-status').textContent = message;
      $('room-lobby-status').textContent = message;
    };
    let invite = new URLSearchParams(location.hash.slice(1)).get('room');
    if (!validRoom.test(invite || '')) invite = null;
    let room = null;
    let broker = null;
    let deciding = false;
    let joinTimer = 0;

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
      return room?.role === 'host' && !room.started && room.players.length >= 2 && remotes(room).every((seat) => seat.peer.ready);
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
        : 'Create a room and share its link with your friends.';
      $('online-title').textContent = choosing ? (invite ? 'Join Coog Estates' : 'Play Online') : 'Online Room';
      $('online-create').hidden = !!invite;
      $('online-join').hidden = !invite;
      $('online-create').disabled = $('online-join').disabled = deciding;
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
      const url = new URL(location.href);
      url.hash = `room=${room.id}`;
      url.search = '';
      lobbyLink.value = linkInput.value = url.href;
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

    function connect(name, hostId) {
      deciding = true;
      status(hostId ? 'Joining room…' : 'Creating your room…');
      render();
      broker?.destroy();
      const id = `coog-${randomId()}`;
      const peer = new window.Peer(id, { secure: true });
      broker = peer;
      let connection;
      let channel;
      let ticket;
      let greeted = false;
      let firstSnapshot = true;

      function fail(message) {
        if (broker !== peer) return;
        clearTimeout(joinTimer);
        broker = null;
        deciding = false;
        peer.destroy();
        if (room?.role === 'guest') callbacks.onStatus();
        status(message);
        render();
      }
      joinTimer = setTimeout(() => fail('Could not connect. Check that your friend’s room is still open and try again.'), 20000);

      if (!hostId) peer.on('connection', receiveConnection);
      peer.on('open', () => {
        if (broker !== peer) return;
        if (!hostId) {
          clearTimeout(joinTimer);
          deciding = false;
          if (room?.role !== 'host') room = { role: 'host', name, id, ownId: 1, started: false,
            players: [{ id: 1, name, host: true, look: window.CoogEngine.normLook(null, 0) }], nextId: 2, unverified: new Set() };
          status('Share the room link, then start when everyone is here.');
          render();
          return;
        }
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
        connection.on('error', () => fail('The connection failed. If the room is still open, try joining again.'));
        connection.on('close', () => fail('Disconnected from the room.'));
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
        if (room?.role === 'host' && !deciding) {
          status('Someone could not connect. Ask them to reopen the room link.');
          return;
        }
        fail(error.type === 'peer-unavailable'
          ? 'This room is no longer open. Ask your friend for a new link.'
          : 'Could not connect to online play. Try again.');
      });
      peer.on('disconnected', () => {
        if (broker !== peer || peer.destroyed) return;
        if (room?.role === 'host') {
          status('Reconnecting invitations…');
          peer.reconnect();
        } else if (!greeted) fail('Connection service interrupted. Try again.');
      });
    }

    function begin(hostId) {
      const name = cleanName(nameInput.value);
      if (!name) { status('Enter your name first.'); nameInput.focus(); return; }
      if (!deciding) connect(name, hostId);
    }

    $('online-create').addEventListener('click', () => begin(null));
    $('online-join').addEventListener('click', () => { if (invite) begin(invite); });
    nameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) begin(invite);
    });
    function bindCopy(button, field) {
      button.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(field.value);
          status('Room link copied. Send it to your friends.');
        } catch (e) {
          field.focus();
          field.select();
          status('Copy the selected room link.');
        }
      });
    }
    bindCopy($('online-link-copy'), linkInput);
    bindCopy($('room-lobby-copy'), lobbyLink);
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
      if (!window.Peer || !window.RTCPeerConnection) { callbacks.onUnavailable(); return; }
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
        const peer = broker;
        broker = null;
        room = null;
        deciding = false;
        peer?.destroy();
        if (invite) {
          invite = null;
          history.replaceState(null, '', `${location.pathname}${location.search}`);
        }
        status('');
        render();
      },
      guestPeer: () => room?.role === 'guest' ? room.peer : null,
      seats: () => room?.role === 'host' ? remotes(room) : [],
    };
  }

  window.CoogLinkRoom = { createRoom };
})();
