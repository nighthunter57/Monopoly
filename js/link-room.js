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
    const lobby = $('screen-online-lobby');
    const lobbyLink = $('room-lobby-link');
    const lobbyMode = $('room-lobby-mode');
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

    function hostRoster(host) {
      return [{ name: host.name, host: true, connected: true },
        ...host.seats.map((seat) => ({ name: seat.name, connected: seat.peer.ready }))];
    }

    function publishLobby() {
      render();
      if (room?.role !== 'host' || room.started) return;
      const message = { kind: 'lobby', players: hostRoster(room), mode: room.mode };
      for (const seat of room.seats) seat.peer.send(message);
    }

    function enterLobby() {
      if (dialog.open) dialog.close();
      if (lobby.hidden) callbacks.onLobby();
    }

    function canStart() {
      return room?.role === 'host' && !room.started && room.seats.length > 0 && room.seats.every((seat) => seat.peer.ready);
    }

    function renderLobby() {
      if (!room) return;
      const host = room.role === 'host';
      const online = host || room.peer.ready;
      const players = host ? hostRoster(room) : room.roster;
      $('room-lobby-count').textContent = `${players.length} / ${MAX_PLAYERS} players`;
      $('room-lobby-mode-field').hidden = !host;
      $('room-lobby-mode-text').hidden = host || !room.mode;
      $('room-lobby-mode-text').textContent = room.mode === 'classic' ? 'Classic' : 'Quick Semester (12 rounds)';
      $('room-lobby-invite').hidden = !host;
      $('room-lobby-start').hidden = !host;
      $('room-lobby-start').disabled = !canStart();
      $('room-lobby-leave').textContent = host ? 'Close Room' : 'Leave Room';
      $('room-lobby-reconnect').hidden = online || deciding;
      const list = $('room-lobby-players');
      list.replaceChildren();
      for (const player of players) {
        const li = document.createElement('li');
        const ownSeat = player.name === room.name;
        const presence = online ? (player.connected ? 'Connected' : 'Disconnected') : (ownSeat ? 'Disconnected' : 'Last seen in room');
        li.dataset.connected = String(online && player.connected);
        const name = document.createElement('strong');
        name.textContent = ownSeat ? `${player.name} (you)` : player.name;
        const label = document.createElement('span');
        label.className = 'seat-status';
        label.textContent = player.host ? `Host · ${presence}` : presence;
        li.append(name, label);
        if (host && !player.connected && !room.started) {
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'btn btn-small';
          remove.textContent = 'Remove';
          remove.setAttribute('aria-label', `Remove ${player.name}`);
          remove.addEventListener('click', () => {
            room.seats = room.seats.filter((seat) => seat.name !== player.name);
            publishLobby();
            status(`${player.name} was removed from the lobby.`);
          });
          li.append(remove);
        }
        list.append(li);
      }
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

      renderLobby();

      const list = $('online-players');
      list.replaceChildren();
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
      for (const seat of [{ name: room.name, local: true }, ...room.seats]) {
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = `${seat.name} · ${seat.local ? 'You' : seat.peer.ready ? 'Connected' : 'Disconnected'}`;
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
        if (room === host && seat?.peer === peer) {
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
          if (seat.peer === peer && host.started && message.kind === 'action') callbacks.onAction(seat, message);
          return;
        }
        if (message.kind !== 'hello' || typeof message.ticket !== 'string' || !validTicket.test(message.ticket)) return;
        const previous = host.seats.find((entry) => entry.ticket === message.ticket);
        const name = previous?.name || cleanName(message.name);
        let refusal;
        if (!name) refusal = 'Enter a name to join the room.';
        else if (!previous && host.started) refusal = 'This game has already started.';
        else if (!previous && host.seats.length >= MAX_PLAYERS - 1) refusal = 'This room is full.';
        else if (!previous && [host, ...host.seats].some((entry) => entry.name.toLowerCase() === name.toLowerCase())) refusal = 'Someone in the room already has that name.';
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
          seat = { name, ticket: message.ticket, peer };
          host.seats.push(seat);
        }
        peer.send({ kind: 'welcome', name, started: host.started });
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
          if (room?.role !== 'host') room = { role: 'host', name, id, mode: lobbyMode.value, started: false, seats: [], unverified: new Set() };
          status('Share the room link, then start when everyone is here.');
          render();
          if (!room.started) enterLobby();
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
            room = { role: 'guest', name: playerName, peer: channel, started: message.started === true || !!room?.started,
              roster: room?.roster || [{ name: playerName, connected: true }], mode: room?.mode };
            status(room.started ? 'Reconnected.' : 'You’re in. Waiting for your friend to start the game.');
            render();
            if (!room.started) enterLobby();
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
              .map((entry) => ({ name: cleanName(entry.name), host: entry.host === true, connected: entry.connected === true }));
            room.mode = message.mode === 'classic' ? 'classic' : 'quick';
            renderLobby();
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
    lobbyMode.addEventListener('change', () => {
      if (room?.role !== 'host' || room.started) return;
      room.mode = lobbyMode.value;
      publishLobby();
    });
    $('room-lobby-start').addEventListener('click', () => {
      if (!canStart()) return;
      room.started = true;
      room.seats.forEach((seat, i) => { seat.pid = i + 1; });
      callbacks.onStart([room.name, ...room.seats.map((seat) => seat.name)], room.mode);
    });
    function closeRoom() {
      if (!callbacks.canLeave()) { status('Wait for the current move to finish.'); return; }
      if (room?.started && !window.confirm(room.role === 'host' ? 'Close the room and end this match for everyone?' : 'Leave this match?')) return;
      if (dialog.open) dialog.close();
      callbacks.onLeave();
    }
    $('online-leave').addEventListener('click', closeRoom);
    $('room-lobby-leave').addEventListener('click', closeRoom);

    function open() {
      if (!window.Peer || !window.RTCPeerConnection) { callbacks.onUnavailable(); return; }
      render();
      if (room && !room.started) { enterLobby(); return; }
      if (!dialog.open) dialog.showModal();
      if (!room) nameInput.focus();
    }

    return {
      open,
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
      seats: () => room?.role === 'host' ? room.seats : [],
    };
  }

  window.CoogLinkRoom = { createRoom };
})();
