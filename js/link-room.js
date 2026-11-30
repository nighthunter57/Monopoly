/* Coog Estates — browser rooms opened from a shareable HTTPS link. */
(function () {
  'use strict';

  const LABEL = 'coog-estates-link-v1';
  const validRoom = /^coog-[a-f0-9]{32}$/;
  const validTicket = /^[a-f0-9]{32}$/;
  const randomId = () => crypto.randomUUID().replace(/-/g, '');
  const cleanName = (value) => typeof value === 'string' ? value.trim().slice(0, 18) : '';

  function createRoom(callbacks) {
    const $ = (id) => document.getElementById(id);
    const dialog = $('dlg-online');
    const nameInput = $('online-name');
    const linkInput = $('online-link');
    const status = (message) => { $('online-status').textContent = message; };
    const copy = $('online-link-copy');
    const reconnect = $('online-link-reconnect');
    let invite = new URLSearchParams(location.hash.slice(1)).get('room');
    if (!validRoom.test(invite || '')) invite = null;
    let room = null;
    let broker = null;
    let deciding = false;
    let joinTimer = 0;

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
      $('online-mode-field').hidden = !host || room.started;
      $('online-invite').hidden = true;
      $('online-start').hidden = !host || room.started;
      $('online-start').disabled = !host || !room.seats.length || !room.seats.every((seat) => seat.peer.ready);
      $('online-link-panel').hidden = !host;
      $('online-leave').hidden = !room;
      $('online-leave').textContent = host ? 'Close Room' : 'Leave Room';
      reconnect.hidden = room?.role !== 'guest' || room.peer.ready || deciding;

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
      linkInput.value = url.href;
      for (const seat of [{ name: room.name, local: true }, ...room.seats]) {
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = `${seat.name} · ${seat.local ? 'You' : seat.peer.ready ? 'Connected' : 'Disconnected'}`;
        li.append(label);
        if (!seat.local && !seat.peer.ready && !room.started) {
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.className = 'btn btn-small';
          remove.textContent = 'Remove';
          remove.addEventListener('click', () => {
            room.seats = room.seats.filter((entry) => entry !== seat);
            seat.peer.close();
            render();
          });
          li.append(remove);
        }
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
      host.unverified.add(peer);
      const timer = setTimeout(() => {
        host.unverified.delete(peer);
        peer.close();
      }, 15000);
      function closed() {
        clearTimeout(timer);
        host.unverified.delete(peer);
        if (room === host && seat?.peer === peer) render();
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
        else if (!previous && host.seats.length >= 5) refusal = 'This room is full.';
        else if (!previous && [host, ...host.seats].some((entry) => entry.name.toLowerCase() === name.toLowerCase())) refusal = 'Someone in the room already has that name.';
        clearTimeout(timer);
        host.unverified.delete(peer);
        if (refusal) {
          peer.send({ kind: 'refused', message: refusal });
          setTimeout(() => peer.close(), 500);
          return;
        }
        if (previous) {
          previous.peer.close();
          previous.peer = peer;
          seat = previous;
        } else {
          seat = { name, ticket: message.ticket, peer };
          host.seats.push(seat);
        }
        peer.send({ kind: 'welcome', name });
        status(`${name} joined.`);
        render();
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
          if (room?.role !== 'host') room = { role: 'host', name, id, started: false, seats: [], unverified: new Set() };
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
            room = { role: 'guest', name: cleanName(message.name) || name, peer: channel, started: !!room?.started };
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
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(linkInput.value);
        status('Room link copied. Send it to your friends.');
      } catch (e) {
        linkInput.focus();
        linkInput.select();
        status('Copy the selected room link.');
      }
    });
    reconnect.addEventListener('click', () => { if (!deciding && invite && room?.name) connect(room.name, invite); });
    $('online-start').addEventListener('click', () => {
      if (room?.role !== 'host' || room.started || !room.seats.length || !room.seats.every((seat) => seat.peer.ready)) return;
      room.started = true;
      room.seats.forEach((seat, i) => { seat.pid = i + 1; });
      dialog.close();
      callbacks.onStart([room.name, ...room.seats.map((seat) => seat.name)], $('online-mode').value);
    });
    $('online-leave').addEventListener('click', () => {
      if (!callbacks.canLeave()) { status('Wait for the current move to finish.'); return; }
      if (room?.started && !window.confirm(room.role === 'host' ? 'Close the room and end this match for everyone?' : 'Leave this match?')) return;
      dialog.close();
      callbacks.onLeave();
    });

    function open() {
      if (!window.Peer || !window.RTCPeerConnection) { callbacks.onUnavailable(); return; }
      render();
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
        status('');
        render();
      },
      guestPeer: () => room?.role === 'guest' ? room.peer : null,
      seats: () => room?.role === 'host' ? room.seats : [],
    };
  }

  window.CoogLinkRoom = { createRoom };
})();
