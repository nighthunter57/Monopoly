/* Coog Estates — peer-to-peer room. The room creator runs the rules engine. */
(function () {
  'use strict';

  const PREFIX = 'COOG1-';
  const ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }];
  const CHANNEL_NAME = 'coog-estates-v1';
  const MAX_PLAYERS = 6;

  function encodeCode(id, description) {
    return PREFIX + btoa(JSON.stringify({ id, type: description.type, sdp: description.sdp }));
  }

  function decodeCode(text, type) {
    const code = text.replace(/\s/g, '');
    try {
      if (!code.startsWith(PREFIX) || code.length > 20000) throw new Error();
      const data = JSON.parse(atob(code.slice(PREFIX.length)));
      if (data.type !== type || !/^[a-f0-9]{32}$/.test(data.id) || typeof data.sdp !== 'string') throw new Error();
      return data;
    } catch (e) {
      throw new Error(type === 'offer' ? 'Paste the full invite code from your friend.' : 'Paste the full reply code from your friend.');
    }
  }

  function gather(connection) {
    return new Promise((resolve) => {
      function finish() {
        clearTimeout(timer);
        connection.removeEventListener('icegatheringstatechange', check);
        resolve();
      }
      function check() {
        if (connection.iceGatheringState === 'complete') finish();
      }
      const timer = setTimeout(finish, 5000);
      connection.addEventListener('icegatheringstatechange', check);
      check();
    });
  }

  function openPeer(onMessage, onStatus) {
    const connection = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    let channel;
    let closed = false;

    function listen(dataChannel) {
      if (dataChannel.label !== CHANNEL_NAME || channel) { dataChannel.close(); return; }
      channel = dataChannel;
      channel.onopen = () => onStatus();
      channel.onclose = () => onStatus();
      channel.onmessage = (event) => {
        if (closed || typeof event.data !== 'string' || event.data.length > 65536) return;
        let message;
        try { message = JSON.parse(event.data); } catch (e) { return; }
        if (message && typeof message === 'object') onMessage(message);
      };
    }

    connection.ondatachannel = (event) => listen(event.channel);
    connection.onconnectionstatechange = () => { if (!closed) onStatus(); };

    return {
      connection,
      get ready() { return channel?.readyState === 'open' && connection.connectionState === 'connected'; },
      get failed() { return channel?.readyState === 'closed' || ['failed', 'closed'].includes(connection.connectionState); },
      makeChannel() { listen(connection.createDataChannel(CHANNEL_NAME)); },
      send(message) {
        if (channel?.readyState !== 'open') return false;
        try { channel.send(JSON.stringify(message)); return true; } catch (e) { return false; }
      },
      close() {
        closed = true;
        if (channel) channel.onopen = channel.onclose = null;
        connection.close();
      },
    };
  }

  function createRoom(callbacks) {
    const $ = (id) => document.getElementById(id);
    const dialog = $('dlg-online');
    const nameInput = $('online-name');
    const input = $('online-input');
    const output = $('online-code');
    const status = $('online-status');
    let room = null;
    let pairing = null;

    const ready = (seat) => !!(seat.peer?.ready && seat.verified);
    const nameKey = (name) => name.toLowerCase();
    const showStatus = (message) => { status.textContent = message; };

    function render() {
      const host = room?.role === 'host';
      const waiting = host && !room.started;
      const connected = host ? room.seats.filter(ready).length : 0;
      $('online-welcome').hidden = !!room || !!pairing;
      $('online-pair').hidden = !pairing;
      $('online-lobby').hidden = !room;
      $('online-leave').hidden = !room;
      $('online-leave').textContent = host ? 'Close Room' : 'Leave Room';
      $('online-invite').hidden = !waiting || room.seats.length >= MAX_PLAYERS - 1;
      $('online-invite').disabled = !!pairing;
      $('online-start').hidden = !waiting;
      $('online-start').disabled = !connected || connected !== room?.seats.length || !!pairing;
      $('online-mode-field').hidden = !waiting;
      $('online-title').textContent = room ? 'Online Room' : 'Play Online';
      const list = $('online-players');
      list.replaceChildren();
      if (!room) return;
      if (!host) {
        const li = document.createElement('li');
        li.textContent = `Playing as ${room.name}`;
        list.append(li);
        return;
      }

      for (const seat of [{ name: room.name, local: true }, ...room.seats]) {
        if (!seat.name) continue;
        const li = document.createElement('li');
        const label = document.createElement('span');
        label.textContent = `${seat.name} · ${seat.local ? 'You' : ready(seat) ? 'Connected' : 'Disconnected'}`;
        li.append(label);
        if (!seat.local && !ready(seat) && !pairing) {
          const reconnect = document.createElement('button');
          reconnect.type = 'button';
          reconnect.className = 'btn btn-small';
          reconnect.textContent = 'Reconnect';
          reconnect.addEventListener('click', () => makeInvite(seat));
          li.append(reconnect);
          if (waiting) {
            const remove = document.createElement('button');
            remove.type = 'button';
            remove.className = 'btn btn-small';
            remove.textContent = 'Remove';
            remove.addEventListener('click', () => {
              seat.peer?.close();
              room.seats = room.seats.filter((entry) => entry !== seat);
              render();
            });
            li.append(remove);
          }
        }
        list.append(li);
      }
    }

    function setPairing(next) {
      pairing = next;
      input.value = '';
      output.value = '';
      $('online-input-field').hidden = !next || next.role === 'host';
      $('online-code-field').hidden = true;
      $('online-copy').hidden = true;
      $('online-connect').hidden = !next || next.role === 'host';
      $('online-connect').disabled = false;
      $('online-input-label').textContent = next?.role === 'host' ? 'Friend’s reply code' : 'Invite code';
      $('online-connect').textContent = next?.role === 'host' ? 'Connect Friend' : 'Create Reply';
      render();
    }

    function outputCode(label, code) {
      $('online-code-label').textContent = label;
      output.value = code;
      $('online-code-field').hidden = false;
      $('online-copy').hidden = false;
    }

    function cancelPairing(message) {
      if (pairing) {
        clearTimeout(pairing.timer);
        pairing.peer?.close();
        setPairing(null);
      }
      showStatus(message || '');
    }

    function startTimeout(attempt, ms = 30000) {
      attempt.timer = setTimeout(() => {
        if (pairing === attempt) cancelPairing('The browsers could not connect. Try a new invite or switch networks.');
      }, ms);
    }

    function finishPairing() {
      clearTimeout(pairing.timer);
      setPairing(null);
    }

    function stateChanged() {
      render();
      callbacks.onStatus();
    }

    async function makeInvite(seat = { name: '', pid: null }) {
      if (!room || pairing) return;
      const attempt = { role: 'host', seat };
      setPairing(attempt);
      showStatus('Creating an invite…');
      try {
        const peer = openPeer(onMessage, onStatus);
        attempt.peer = peer;
        peer.makeChannel();
        const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
        attempt.id = id;
        const pc = peer.connection;
        await pc.setLocalDescription(await pc.createOffer());
        await gather(pc);
        if (pairing !== attempt) return;
        outputCode('Invite code to send', encodeCode(id, pc.localDescription));
        $('online-input-field').hidden = false;
        $('online-connect').hidden = false;
        showStatus('Send the invite code to one friend. Paste the reply code they send back.');
      } catch (e) {
        if (pairing === attempt) cancelPairing('Could not create an invite in this browser.');
      }

      function onMessage(message) {
        if (pairing === attempt && message.kind === 'hello' && peerName(message.name)) {
          const name = peerName(message.name);
          const sameName = seat.name && name !== seat.name;
          const used = [room, ...room.seats].some((entry) => entry !== seat && nameKey(entry.name) === nameKey(name));
          if (sameName || used) {
            attempt.peer.send({ kind: 'refused', message: sameName ? `Rejoin using the name ${seat.name}.` : 'That name is already in the room. Join with a different name.' });
            cancelPairing('Your friend needs to try again with a different name.');
            return;
          }
          seat.peer?.close();
          seat.name = name;
          seat.peer = attempt.peer;
          seat.verified = true;
          seat.wasReady = ready(seat);
          if (!room.seats.includes(seat)) room.seats.push(seat);
          seat.peer.send({ kind: 'welcome', name });
          finishPairing();
          showStatus(`${name} connected.`);
          stateChanged();
          if (room.started) callbacks.onPeerReady(seat);
        } else if (seat.peer === attempt.peer && ready(seat) && room.started && message.kind === 'action') {
          callbacks.onAction(seat, message);
        }
      }

      function onStatus() {
        if (pairing === attempt && attempt.peer.failed) cancelPairing('The browsers could not connect. Try a new invite or switch networks.');
        if (seat.peer === attempt.peer) {
          const connected = ready(seat);
          if (connected && !seat.wasReady && room.started) callbacks.onPeerReady(seat);
          seat.wasReady = connected;
          stateChanged();
        }
      }
    }

    function peerName(value) {
      return typeof value === 'string' ? value.trim().slice(0, 18) : '';
    }

    async function makeReply(attempt) {
      const offer = decodeCode(input.value, 'offer');
      showStatus('Creating a reply…');
      let welcomed = false;
      let introduced = false;
      const peer = openPeer(onMessage, onStatus);
      attempt.peer = peer;
      const pc = peer.connection;
      await pc.setRemoteDescription({ type: offer.type, sdp: offer.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await gather(pc);
      if (pairing !== attempt) return;
      outputCode('Reply code to send', encodeCode(offer.id, pc.localDescription));
      $('online-input-field').hidden = true;
      $('online-connect').hidden = true;
      showStatus('Send the reply code to the room creator and keep this tab open.');
      startTimeout(attempt, 120000);

      function onMessage(message) {
        if (pairing === attempt && message.kind === 'refused') {
          cancelPairing(typeof message.message === 'string' ? message.message : 'The room could not be joined.');
        } else if (pairing === attempt && message.kind === 'welcome') {
          welcomed = true;
          attempt.justJoined = true;
          room?.peer?.close();
          room = { role: 'guest', name: attempt.name, peer, started: !!room?.started };
          finishPairing();
          showStatus(room.started ? 'Reconnected to the room.' : 'Connected. Waiting for the room creator to start the game.');
          stateChanged();
        } else if (welcomed && room?.peer === peer) {
          if (message.kind === 'state') {
            room.started = true;
            if (attempt.justJoined && dialog.open && !pairing) dialog.close();
            attempt.justJoined = false;
            callbacks.onSnapshot(message, peer);
          } else if (message.kind === 'error') callbacks.onError(message);
        }
      }

      function onStatus() {
        if (pairing === attempt && peer.failed) cancelPairing('The connection failed. Ask for a new invite or switch networks.');
        if (peer.ready && !introduced) introduced = peer.send({ kind: 'hello', name: attempt.name });
        if (room?.peer === peer) {
          if (!pairing && !peer.ready) showStatus('Disconnected. Ask the room creator for a new invite.');
          if (!pairing && peer.ready) showStatus(room.started ? 'Connected to the room.' : 'Connected. Waiting for the room creator to start the game.');
          stateChanged();
        }
      }
    }

    async function acceptReply(attempt) {
      const reply = decodeCode(input.value, 'answer');
      if (reply.id !== attempt.id) throw new Error('This reply is for a different invite.');
      await attempt.peer.connection.setRemoteDescription({ type: reply.type, sdp: reply.sdp });
      if (pairing !== attempt) return;
      $('online-input-field').hidden = true;
      $('online-connect').hidden = true;
      showStatus('Connecting your browsers…');
      startTimeout(attempt);
    }

    $('online-pair').addEventListener('submit', async (event) => {
      event.preventDefault();
      const attempt = pairing;
      if (!attempt) return;
      $('online-connect').disabled = true;
      try {
        if (attempt.role === 'host') await acceptReply(attempt);
        else await makeReply(attempt);
      } catch (e) {
        if (pairing !== attempt) return;
        if (attempt.role === 'guest') { attempt.peer?.close(); attempt.peer = null; }
        showStatus(e.name === 'Error' ? e.message : 'That code could not be used. Check that you copied the whole code.');
        $('online-connect').disabled = false;
      }
    });

    function localName() {
      const name = peerName(nameInput.value);
      if (!name) { showStatus('Enter your name first.'); nameInput.focus(); }
      return name;
    }

    $('online-create').addEventListener('click', () => {
      const name = localName();
      if (!name) return;
      room = { role: 'host', name, seats: [], started: false };
      showStatus('Invite up to five friends. Keep this tab open while you play.');
      render();
    });
    function join(name) {
      if (!name) return;
      setPairing({ role: 'guest', name });
      showStatus('Paste the invite code the room creator sent you.');
      input.focus();
    }
    $('online-join').addEventListener('click', () => join(localName()));
    $('online-invite').addEventListener('click', () => makeInvite());
    $('online-cancel').addEventListener('click', () => cancelPairing());
    $('online-copy').addEventListener('click', async () => {
      output.focus();
      output.select();
      try {
        await navigator.clipboard.writeText(output.value);
        showStatus('Code copied. Send it in your chat.');
      } catch (e) {
        showStatus('The code is selected. Copy it and send it in your chat.');
      }
    });
    $('online-start').addEventListener('click', () => {
      if (!room || room.started || !room.seats.length || pairing || !room.seats.every(ready)) return;
      const names = [room.name, ...room.seats.map((seat, i) => { seat.pid = i + 1; return seat.name; })];
      room.started = true;
      dialog.close();
      callbacks.onStart(names, $('online-mode').value);
    });
    $('online-leave').addEventListener('click', () => {
      if (!callbacks.canLeave()) { showStatus('Wait for the current move to finish.'); return; }
      if (room?.started && !window.confirm(room.role === 'host' ? 'Close the room and end this online match for everyone?' : 'Leave the match? You can ask for a new invite to rejoin.')) return;
      dialog.close();
      callbacks.onLeave();
    });

    function leave() {
      cancelPairing();
      room?.seats?.forEach((seat) => seat.peer?.close());
      room?.peer?.close();
      room = null;
      render();
    }

    return {
      open() {
        if (!window.RTCPeerConnection) { callbacks.onUnavailable(); return; }
        render();
        if (!pairing && room?.role === 'guest' && !room.peer.ready) join(room.name);
        if (!dialog.open) dialog.showModal();
      },
      leave,
      guestPeer: () => room?.role === 'guest' ? room.peer : null,
      seats: () => room?.role === 'host' ? room.seats : [],
    };
  }

  window.CoogOnline = { createRoom };
})();
