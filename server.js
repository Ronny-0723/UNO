const crypto = require('node:crypto');
const path = require('node:path');
const http = require('node:http');
const express = require('express');
const { Server } = require('socket.io');

const PORT = Number(process.env.PORT || 3000);
const MAX_PLAYERS = 10;
const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: process.env.ALLOWED_ORIGIN || '*' } });
const rooms = new Map();

app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/index.html', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));
app.get('/app.js', (_req, res) => res.sendFile(path.join(__dirname, 'app.js')));
app.get('/style.css', (_req, res) => res.sendFile(path.join(__dirname, 'style.css')));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

function makeDeck() {
  const deck = [];
  const colors = ['red', 'yellow', 'green', 'blue'];
  let serial = 0;
  const add = (color, value) => deck.push({ id: `c${serial++}`, color, value });
  for (const color of colors) {
    add(color, '0');
    for (let n = 1; n <= 9; n++) { add(color, String(n)); add(color, String(n)); }
    for (let n = 0; n < 2; n++) {
      add(color, 'skip'); add(color, 'reverse'); add(color, 'draw2');
    }
  }
  for (let n = 0; n < 4; n++) { add('wild', 'wild'); add('wild', 'draw4'); }
  return deck;
}

function shuffle(deck) {
  for (let i = deck.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function cleanName(value) {
  return String(value || '').trim().replace(/[<>\u0000-\u001f]/g, '').slice(0, 16);
}

function makeCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do { code = Array.from({ length: 5 }, () => chars[crypto.randomInt(chars.length)]).join(''); }
  while (rooms.has(code));
  return code;
}

function playerBySocket(room, socketId) {
  return room?.players.find(p => p.socketId === socketId && p.online);
}

function nextOnlineIndex(room, from, direction = room.direction) {
  const total = room.players.length;
  if (!total) return -1;
  for (let step = 1; step <= total; step++) {
    const index = (from + direction * step + total * 2) % total;
    if (room.players[index].online) return index;
  }
  return -1;
}

function drawCards(room, player, count) {
  for (let i = 0; i < count; i++) {
    if (!room.deck.length) {
      const top = room.discard.pop();
      room.deck = shuffle(room.discard);
      room.discard = [top];
    }
    if (!room.deck.length) break;
    player.hand.push(room.deck.pop());
  }
}

function isCardPlayable(room, player, card) {
  if (!card) return false;
  if (card.value === 'draw4' && player.hand.some(c => c.id !== card.id && c.color === room.activeColor)) return false;
  return card.color === 'wild' || card.color === room.activeColor || card.value === room.discard.at(-1)?.value;
}

function chooseBotColor(hand) {
  const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
  for (const card of hand) if (card.color !== 'wild') counts[card.color]++;
  const highest = Math.max(...Object.values(counts));
  const choices = Object.keys(counts).filter(color => counts[color] === highest);
  return choices[crypto.randomInt(choices.length)];
}

function startGame(room, openingNotice = '牌局開始，祝你好運！') {
  room.deck = shuffle(makeDeck());
  room.players.forEach(p => { p.hand = []; p.saidUno = false; p.drawnCardId = null; });
  for (let n = 0; n < 7; n++) for (const p of room.players) if (p.online) p.hand.push(room.deck.pop());
  let first = room.deck.pop();
  while (first && !/^\d+$/.test(first.value)) { room.deck.unshift(first); first = room.deck.pop(); }
  room.discard = [first];
  room.activeColor = first.color;
  room.direction = 1;
  room.current = crypto.randomInt(room.players.length);
  while (!room.players[room.current].online) room.current = (room.current + 1) % room.players.length;
  room.phase = 'playing';
  room.winnerId = null;
  room.winnerName = null;
  room.unoPending = null;
  room.notice = { text: openingNotice, at: Date.now() };
  emitRoom(room);
}

function applyPlay(room, player, card, color) {
  const cardIndex = player.hand.findIndex(c => c.id === card.id);
  if (cardIndex < 0 || !isCardPlayable(room, player, card)) return;
  clearUnoIfWindowPassed(room);
  player.hand.splice(cardIndex, 1);
  player.drawnCardId = null;
  player.saidUno = player.hand.length === 1 ? Boolean(player.isBot) : player.saidUno;
  room.discard.push(card);
  room.activeColor = card.color === 'wild' ? color : card.color;
  const playerIndex = room.players.indexOf(player);
  let moveBy = 1;
  let actionNotice = `${player.name} 出了${card.value === 'draw2' ? '「+2」' : card.value === 'draw4' ? '「+4」' : card.value === 'reverse' ? '「反轉」' : card.value === 'skip' ? '「跳過」' : card.value === 'wild' ? '「變色」' : `「${card.value}」`}`;
  if (card.value === 'skip') { moveBy = 2; actionNotice += '，下一位被跳過'; }
  if (card.value === 'reverse') {
    room.direction *= -1;
    moveBy = room.players.filter(p => p.online).length === 2 ? 2 : 1;
    actionNotice += '，出牌方向反轉';
  }
  if (card.value === 'draw2' || card.value === 'draw4') {
    moveBy = 2;
    const targetIndex = nextOnlineIndex(room, playerIndex);
    if (targetIndex >= 0) {
      drawCards(room, room.players[targetIndex], card.value === 'draw2' ? 2 : 4);
      actionNotice += `，${room.players[targetIndex].name} 抽了 ${card.value === 'draw2' ? '2' : '4'} 張`;
    }
  }
  if (card.value === 'wild' || card.value === 'draw4') actionNotice += `，選了${{ red: '紅色', yellow: '黃色', green: '綠色', blue: '藍色' }[color]}`;

  if (player.hand.length === 1) {
    if (player.isBot) actionNotice += '，喊了 UNO！';
    else {
      room.unoPending = { index: playerIndex, until: Date.now() + 7000 };
      actionNotice += '，記得喊 UNO！';
    }
  } else if (player.hand.length === 0) {
    room.phase = 'finished';
    room.winnerId = player.id;
    room.winnerName = player.name;
    actionNotice = `${player.name} 出完所有牌，贏得本局！`;
  }
  room.notice = { text: actionNotice, at: Date.now() };
  if (room.phase === 'playing') advance(room, moveBy);
  emitUpdated(room);
}

function playBotTurn(code) {
  const room = rooms.get(code);
  if (!room || room.phase !== 'playing') return;
  const player = room.players[room.current];
  if (!player?.isBot) return;
  room.aiTimer = null;

  let options = player.drawnCardId
    ? player.hand.filter(card => card.id === player.drawnCardId)
    : player.hand.filter(card => isCardPlayable(room, player, card));
  if (!options.length && !player.drawnCardId) {
    clearUnoIfWindowPassed(room);
    drawCards(room, player, 1);
    const drawn = player.hand.at(-1);
    if (isCardPlayable(room, player, drawn)) {
      player.drawnCardId = drawn.id;
      options = [drawn];
    } else {
      room.notice = { text: `${player.name} 抽了一張牌，結束回合`, at: Date.now() };
      advance(room, 1);
      return emitUpdated(room);
    }
  }

  if (!options.length) {
    player.drawnCardId = null;
    room.notice = { text: `${player.name} 結束了回合`, at: Date.now() };
    advance(room, 1);
    return emitUpdated(room);
  }

  options.sort((a, b) => {
    const score = card => ({ draw4: 5, draw2: 4, skip: 3, reverse: 3, wild: 2 }[card.value] || 0);
    return score(b) - score(a);
  });
  const card = options[0];
  applyPlay(room, player, card, card.color === 'wild' ? chooseBotColor(player.hand.filter(c => c.id !== card.id)) : undefined);
}

function scheduleBotTurn(room) {
  const current = room.players[room.current];
  const hasHumanOnline = room.players.some(player => !player.isBot && player.online);
  if (room.phase !== 'playing' || !current?.isBot || (room.isSolo && !hasHumanOnline)) {
    clearTimeout(room.aiTimer);
    room.aiTimer = null;
    return;
  }
  if (room.aiTimer) return;
  room.aiTimer = setTimeout(() => playBotTurn(room.code), 850);
  room.aiTimer.unref();
}

function roomView(room, viewer) {
  const current = room.players[room.current];
  const unoCaller = room.unoPending && room.players[room.unoPending.index];
  return {
    code: room.code,
    isSolo: Boolean(room.isSolo),
    phase: room.phase,
    hostId: room.hostId,
    players: room.players.map((p, index) => ({
      id: p.id,
      name: p.name,
      online: p.online,
      isBot: Boolean(p.isBot),
      isHost: p.id === room.hostId,
      handCount: p.hand.length,
      isCurrent: room.phase === 'playing' && index === room.current,
      saidUno: p.saidUno,
      isYou: p.id === viewer?.id,
    })),
    hand: viewer ? viewer.hand : [],
    discard: room.discard.at(-1) || null,
    activeColor: room.activeColor,
    direction: room.direction,
    deckCount: room.deck.length,
    currentPlayerId: current?.id || null,
    youAreCurrent: Boolean(viewer && room.phase === 'playing' && current?.id === viewer.id),
    drawnCardId: viewer?.drawnCardId || null,
    winnerId: room.winnerId || null,
    winnerName: room.players.find(p => p.id === room.winnerId)?.name || room.winnerName || null,
    unoPending: unoCaller ? { playerId: unoCaller.id, playerName: unoCaller.name, until: room.unoPending.until } : null,
    notice: room.notice || null,
  };
}

function emitRoom(room) {
  for (const p of room.players) {
    if (p.socketId) io.to(p.socketId).emit('room:update', roomView(room, p));
  }
  io.to(room.code).emit('room:public', roomView(room, null));
  scheduleBotTurn(room);
}

function notice(room, text) {
  room.notice = { text, at: Date.now() };
  emitRoom(room);
}

function advance(room, steps = 1) {
  let idx = room.current;
  for (let step = 0; step < steps; step++) {
    idx = nextOnlineIndex(room, idx);
    if (idx < 0) break;
  }
  room.current = idx < 0 ? room.current : idx;
  if (room.players[room.current]) room.players[room.current].drawnCardId = null;
}

function clearUnoIfWindowPassed(room) {
  if (room.unoPending) room.unoPending = null;
}

function emitUpdated(room) {
  if (room.unoPending && Date.now() > room.unoPending.until) room.unoPending = null;
  emitRoom(room);
}

function roomError(socket, text) {
  socket.emit('action:error', text);
}

io.on('connection', socket => {
  socket.on('room:create', ({ name } = {}) => {
    const playerName = cleanName(name);
    if (!playerName) return roomError(socket, '請先輸入暱稱。');
    const code = makeCode();
    const player = { id: crypto.randomUUID(), token: crypto.randomBytes(24).toString('hex'), name: playerName, socketId: socket.id, online: true, hand: [], saidUno: false, drawnCardId: null };
    const room = { code, isSolo: false, phase: 'lobby', hostId: player.id, players: [player], deck: [], discard: [], activeColor: null, direction: 1, current: 0, winnerId: null, winnerName: null, unoPending: null, notice: null, aiTimer: null };
    rooms.set(code, room);
    socket.join(code);
    socket.emit('room:joined', { code, token: player.token, playerId: player.id });
    emitRoom(room, player);
  });

  socket.on('room:createSolo', ({ name } = {}) => {
    const playerName = cleanName(name);
    if (!playerName) return roomError(socket, '請先輸入暱稱。');
    const code = makeCode();
    const player = { id: crypto.randomUUID(), token: crypto.randomBytes(24).toString('hex'), name: playerName, socketId: socket.id, online: true, hand: [], saidUno: false, drawnCardId: null };
    const bots = ['小紅', '綠綠', '藍隊長'].map(name => ({ id: crypto.randomUUID(), token: null, name, socketId: null, isBot: true, online: true, hand: [], saidUno: false, drawnCardId: null }));
    const room = { code, isSolo: true, phase: 'lobby', hostId: player.id, players: [player, ...bots], deck: [], discard: [], activeColor: null, direction: 1, current: 0, winnerId: null, winnerName: null, unoPending: null, notice: null, aiTimer: null };
    rooms.set(code, room);
    socket.join(code);
    socket.emit('room:joined', { code, token: player.token, playerId: player.id });
    startGame(room, '單人練習開始！你將和三位電腦玩家對戰。');
  });

  socket.on('room:join', ({ code, name } = {}) => {
    const roomCode = String(code || '').trim().toUpperCase();
    const playerName = cleanName(name);
    const room = rooms.get(roomCode);
    if (!playerName) return roomError(socket, '請先輸入暱稱。');
    if (!room) return roomError(socket, '找不到這個房間，請檢查代碼。');
    if (room.phase !== 'lobby') return roomError(socket, '這場遊戲已經開始，現在無法加入。');
    if (room.players.length >= MAX_PLAYERS) return roomError(socket, '房間已滿，最多可有 10 位玩家。');
    const player = { id: crypto.randomUUID(), token: crypto.randomBytes(24).toString('hex'), name: playerName, socketId: socket.id, online: true, hand: [], saidUno: false, drawnCardId: null };
    room.players.push(player);
    socket.join(roomCode);
    socket.emit('room:joined', { code: roomCode, token: player.token, playerId: player.id });
    emitRoom(room);
  });

  socket.on('room:resume', ({ code, token } = {}) => {
    const room = rooms.get(String(code || '').toUpperCase());
    const player = room?.players.find(p => p.token === token);
    if (!room || !player) return roomError(socket, '無法恢復座位，請重新加入房間。');
    const previousSocketId = player.socketId;
    player.socketId = socket.id;
    player.online = true;
    if (!room.players.some(p => p.id === room.hostId && p.online)) room.hostId = player.id;
    if (previousSocketId && previousSocketId !== socket.id) io.sockets.sockets.get(previousSocketId)?.disconnect(true);
    socket.join(room.code);
    socket.emit('room:joined', { code: room.code, token: player.token, playerId: player.id });
    notice(room, `${player.name} 回到牌桌了`);
  });

  socket.on('game:start', () => {
    const room = [...rooms.values()].find(r => playerBySocket(r, socket.id));
    const player = room && playerBySocket(room, socket.id);
    if (!room || !player || player.id !== room.hostId) return roomError(socket, '只有房主可以開始遊戲。');
    if (room.phase !== 'lobby') return;
    if (room.players.filter(p => p.online).length < 2) return roomError(socket, '至少需要兩位玩家才能開始。');
    startGame(room);
  });

  socket.on('game:play', ({ cardId, color } = {}) => {
    const room = [...rooms.values()].find(r => playerBySocket(r, socket.id));
    const player = room && playerBySocket(room, socket.id);
    if (!room || !player || room.phase !== 'playing') return;
    if (room.players[room.current]?.id !== player.id) return roomError(socket, '還沒輪到你喔。');
    const cardIndex = player.hand.findIndex(c => c.id === cardId);
    if (cardIndex < 0) return roomError(socket, '找不到這張牌，請重新選擇。');
    const card = player.hand[cardIndex];
    if (player.drawnCardId && player.drawnCardId !== card.id) return roomError(socket, '抽牌後只能出剛抽到的那張牌。');
    const isWild = card.color === 'wild';
    if (isWild && !['red', 'yellow', 'green', 'blue'].includes(color)) return roomError(socket, '請選擇要接續的顏色。');
    if (!isWild && card.color !== room.activeColor && card.value !== room.discard.at(-1)?.value) return roomError(socket, '這張牌目前不能出。');
    if (card.value === 'draw4' && player.hand.some(c => c.id !== card.id && c.color === room.activeColor)) return roomError(socket, '手上還有接續顏色的牌，不能出「+4」。');
    applyPlay(room, player, card, color);
  });

  socket.on('game:draw', () => {
    const room = [...rooms.values()].find(r => playerBySocket(r, socket.id));
    const player = room && playerBySocket(room, socket.id);
    if (!room || !player || room.phase !== 'playing') return;
    if (room.players[room.current]?.id !== player.id) return roomError(socket, '還沒輪到你喔。');
    if (player.drawnCardId) return roomError(socket, '你已經抽過牌了，請出牌或結束回合。');
    clearUnoIfWindowPassed(room);
    drawCards(room, player, 1);
    const drawn = player.hand.at(-1);
    const playable = isCardPlayable(room, player, drawn);
    room.notice = { text: `${player.name} 抽了一張牌${playable ? '，可以出這張或結束回合' : ''}`, at: Date.now() };
    if (playable) player.drawnCardId = drawn.id;
    else advance(room, 1);
    emitUpdated(room);
  });

  socket.on('game:pass', () => {
    const room = [...rooms.values()].find(r => playerBySocket(r, socket.id));
    const player = room && playerBySocket(room, socket.id);
    if (!room || !player || room.phase !== 'playing') return;
    if (room.players[room.current]?.id !== player.id || !player.drawnCardId) return roomError(socket, '目前不能結束回合。');
    clearUnoIfWindowPassed(room);
    player.drawnCardId = null;
    room.notice = { text: `${player.name} 結束了回合`, at: Date.now() };
    advance(room, 1);
    emitUpdated(room);
  });

  socket.on('game:uno', () => {
    const room = [...rooms.values()].find(r => playerBySocket(r, socket.id));
    const player = room && playerBySocket(room, socket.id);
    if (!room || !player || room.phase !== 'playing' || player.hand.length !== 1) return;
    player.saidUno = true;
    room.unoPending = null;
    room.notice = { text: `${player.name} 大聲喊了 UNO！`, at: Date.now() };
    emitRoom(room);
  });

  socket.on('game:catch', () => {
    const room = [...rooms.values()].find(r => playerBySocket(r, socket.id));
    const player = room && playerBySocket(room, socket.id);
    if (!room || !player || !room.unoPending || Date.now() > room.unoPending.until) return;
    const target = room.players[room.unoPending.index];
    if (!target || target.id === player.id || target.hand.length !== 1 || target.saidUno) return;
    drawCards(room, target, 2);
    room.unoPending = null;
    room.notice = { text: `${player.name} 抓到 ${target.name} 忘了喊 UNO！罰抽 2 張`, at: Date.now() };
    emitRoom(room);
  });

  socket.on('game:again', () => {
    const room = [...rooms.values()].find(r => playerBySocket(r, socket.id));
    const player = room && playerBySocket(room, socket.id);
    if (!room || !player || room.phase !== 'finished' || player.id !== room.hostId) return;
    if (room.isSolo) return startGame(room, '新一局單人練習開始！');
    room.phase = 'lobby';
    room.players.forEach(p => { p.hand = []; p.saidUno = false; p.drawnCardId = null; });
    room.deck = []; room.discard = []; room.activeColor = null; room.winnerId = null; room.winnerName = null; room.unoPending = null;
    room.notice = { text: '新一局準備開始', at: Date.now() };
    emitRoom(room);
  });

  socket.on('room:leave', () => {
    const room = [...rooms.values()].find(r => playerBySocket(r, socket.id));
    const player = room && playerBySocket(room, socket.id);
    if (!room || !player) return;
    if (room.isSolo) {
      clearTimeout(room.aiTimer);
      socket.leave(room.code);
      rooms.delete(room.code);
      return;
    }
    const leavingIndex = room.players.indexOf(player);
    const wasCurrent = room.phase === 'playing' && room.current === leavingIndex;
    room.players.splice(leavingIndex, 1);
    socket.leave(room.code);
    if (!room.players.length) return rooms.delete(room.code);
    if (room.hostId === player.id) room.hostId = room.players.find(p => p.online)?.id || room.players[0].id;
    if (room.phase === 'playing') {
      if (wasCurrent) room.current = room.direction === 1 ? leavingIndex % room.players.length : (leavingIndex - 1 + room.players.length) % room.players.length;
      else if (leavingIndex < room.current) room.current--;
      if (room.players.filter(p => p.online).length < 2) {
        room.phase = 'finished';
        room.winnerId = room.players.find(p => p.online)?.id || null;
        room.winnerName = room.players.find(p => p.id === room.winnerId)?.name || '本局已結束';
      } else if (wasCurrent && !room.players[room.current]?.online) room.current = nextOnlineIndex(room, room.current - room.direction);
    }
    room.notice = { text: `${player.name} 離開了牌桌`, at: Date.now() };
    emitRoom(room);
  });

  socket.on('disconnect', () => {
    for (const room of rooms.values()) {
      const player = room.players.find(p => p.socketId === socket.id);
      if (!player) continue;
      player.online = false;
      if (room.isSolo) {
        clearTimeout(room.aiTimer);
        room.aiTimer = null;
        room.notice = { text: '連線中斷，牌局暫停。重新連線即可繼續。', at: Date.now() };
        emitRoom(room);
        const playerId = player.id;
        setTimeout(() => {
          const latest = rooms.get(room.code);
          if (!latest || latest.players.find(p => p.id === playerId)?.online) return;
          clearTimeout(latest.aiTimer);
          rooms.delete(latest.code);
        }, 60000).unref();
        break;
      }
      if (player.id === room.hostId) room.hostId = room.players.find(p => p.online)?.id || room.hostId;
      if (room.phase === 'playing' && room.players[room.current]?.id === player.id) {
        room.current = nextOnlineIndex(room, room.current);
      }
      room.notice = { text: `${player.name} 暫時離開了`, at: Date.now() };
      emitRoom(room);
      const playerId = player.id;
      setTimeout(() => {
        const latest = rooms.get(room.code);
        if (!latest) return;
        const disconnected = latest.players.find(p => p.id === playerId && !p.online);
        if (!disconnected) return;
        const activePlayerId = latest.players[latest.current]?.id;
        const removedIndex = latest.players.indexOf(disconnected);
        latest.players = latest.players.filter(p => p.id !== playerId);
        if (!latest.players.length) return rooms.delete(latest.code);
        if (activePlayerId && activePlayerId !== playerId) latest.current = latest.players.findIndex(p => p.id === activePlayerId);
        else latest.current = latest.direction === 1 ? removedIndex % latest.players.length : (removedIndex - 1 + latest.players.length) % latest.players.length;
        latest.hostId = latest.players.some(p => p.id === latest.hostId && p.online) ? latest.hostId : latest.players.find(p => p.online)?.id;
        if (latest.phase === 'playing') {
          if (latest.players.filter(p => p.online).length < 2) { latest.phase = 'finished'; latest.winnerName = '對手離開了'; }
          else if (!latest.players[latest.current]?.online) latest.current = nextOnlineIndex(latest, latest.current - latest.direction);
        }
        latest.notice = { text: `${disconnected.name} 已離開房間`, at: Date.now() };
        emitRoom(latest);
      }, 60000).unref();
      break;
    }
  });
});

server.listen(PORT, '0.0.0.0', () => console.log(`UNO Party is running on port ${PORT}`));
