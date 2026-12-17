const socket = io({ autoConnect: true, reconnection: true, reconnectionAttempts: Infinity });
const app = document.querySelector('#app');
const modalRoot = document.querySelector('#modal-root');
const toastRoot = document.querySelector('#toast');
const SESSION_KEY = 'uno-party-session';
let room = null;
let session = readSession();
let pendingName = '';
let toastTimer;

const labels = { red: '紅', yellow: '黃', green: '綠', blue: '藍' };
const names = { red: '紅色', yellow: '黃色', green: '綠色', blue: '藍色' };
const colorEmojis = { red: '🔴', yellow: '🟡', green: '🟢', blue: '🔵' };
const valueLabels = { skip: '🚫', reverse: '↺', draw2: '+2', draw4: '+4', wild: '變色' };

function readSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; }
}

function saveSession(value) {
  session = value;
  localStorage.setItem(SESSION_KEY, JSON.stringify(value));
}

function clearSession() {
  session = null;
  localStorage.removeItem(SESSION_KEY);
}

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

function initials(name) { return [...String(name || '玩家')].slice(0, 1).join(''); }

function showToast(message, type = '') {
  toastRoot.textContent = message;
  toastRoot.className = `toast visible ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastRoot.className = 'toast', 3000);
}

function cardMarkup(card, options = {}) {
  if (!card) return '<div class="empty-card"><span>牌堆</span></div>';
  const color = card.color;
  const value = valueLabels[card.value] || card.value;
  const playable = options.playable ? ' playable' : '';
  const disabled = options.disabled ? ' disabled' : '';
  const attrs = options.interactive ? `data-card="${escapeHtml(card.id)}"` : '';
  return `<button class="playing-card ${color}${playable}${disabled}" ${attrs} ${options.interactive ? 'type="button" aria-label="出牌 ' + escapeHtml(value) + '"' : 'type="button" tabindex="-1" aria-hidden="true"'}><span class="card-corner top">${escapeHtml(value)}</span><span class="card-center">${escapeHtml(value)}</span><span class="card-corner bottom">${escapeHtml(value)}</span></button>`;
}

function isPlayable(card) {
  if (!card || !room) return false;
  if (card.value === 'draw4' && room.hand.some(other => other.id !== card.id && other.color === room.activeColor)) return false;
  return card.color === 'wild' || card.color === room.activeColor || card.value === room.discard?.value;
}

function headerMarkup(inRoom = false) {
  return `<header class="topbar"><a class="brand" href="#" data-home><span class="brand-mark"><span>U</span><b>N</b><i>O</i></span><span class="brand-name">好友牌局<span>PLAY TOGETHER</span></span></a><div class="topbar-right"><span class="online-pill"><i></i><span>${socket.connected ? '連線正常' : '重新連線中'}</span></span>${inRoom ? `<button class="text-button" data-leave>離開牌桌</button>` : '<span class="tiny-label">2–10 位玩家 · 免費開玩</span>'}</div></header>`;
}

function renderHome() {
  app.innerHTML = `${headerMarkup()}<main class="home-shell"><section class="hero-copy"><div class="eyebrow"><span class="sparkle">✳</span> FRIENDS MAKE THE GAME</div><h1>今晚，<br /><span>來一局</span>吧。</h1><p class="hero-intro">一副牌、幾個朋友，歡樂剛剛好。<br />開個房間，隨時隨地一起玩。</p><div class="feature-list"><span><b>✦</b> 2–10 人即時對戰</span><span><b>✦</b> 免註冊，分享房號就能玩</span></div><div class="hero-orbit orbit-one"></div><div class="hero-orbit orbit-two"></div><div class="hero-cards" aria-hidden="true"><div class="floating-card red">7</div><div class="floating-card blue">↺</div><div class="floating-card yellow">+2</div><div class="floating-card green">3</div><div class="floating-card wild">UNO</div></div><div class="stamp">GOOD<br />TIMES<br /><b>✳</b></div></section><section class="entry-panel"><div class="panel-top"><span class="panel-index">01 / YOUR NAME</span><span class="panel-decoration">✳</span></div><label class="field-label" for="player-name">怎麼稱呼你？</label><input id="player-name" class="name-input" maxlength="16" placeholder="輸入暱稱" autocomplete="nickname" value="${escapeHtml(pendingName)}" /><div class="entry-divider"><span>選一個開始</span></div><button class="primary-cta" data-create><span class="cta-icon">＋</span><span>建立新房間</span><span class="cta-arrow">↗</span></button><button class="solo-cta" data-solo><span class="solo-icon">♟</span><span><b>單人練習</b><small>和三位電腦玩家對戰</small></span><span class="solo-arrow">→</span></button><div class="join-form"><label class="field-label" for="room-code">朋友有給你房號嗎？</label><div class="join-row"><input id="room-code" maxlength="5" placeholder="輸入 5 碼房號" autocomplete="off" /><button class="join-button" data-join aria-label="加入房間">加入 <span>→</span></button></div></div><p class="privacy-note"><span>♡</span> 你的暱稱只會顯示在這場遊戲裡</p></section></main><footer class="home-footer"><span>好牌運，從好朋友開始。</span><span>SHUFFLE UP SOME FUN <b>✳</b></span></footer>`;
  app.querySelector('#player-name').addEventListener('input', e => pendingName = e.target.value);
  app.querySelector('[data-create]').addEventListener('click', createRoom);
  app.querySelector('[data-solo]').addEventListener('click', createSolo);
  app.querySelector('[data-join]').addEventListener('click', joinRoom);
  app.querySelector('#room-code').addEventListener('input', e => e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
  app.querySelector('#room-code').addEventListener('keydown', e => { if (e.key === 'Enter') joinRoom(); });
  app.querySelector('#player-name').addEventListener('keydown', e => { if (e.key === 'Enter') createRoom(); });
}

function currentName() {
  const input = app.querySelector('#player-name');
  pendingName = (input?.value || pendingName).trim();
  if (!pendingName) {
    showToast('先取個暱稱，再開始玩吧。', 'error');
    input?.focus();
    return '';
  }
  return pendingName;
}

function createRoom() {
  const name = currentName();
  if (!name) return;
  socket.emit('room:create', { name });
}

function createSolo() {
  const name = currentName();
  if (!name) return;
  socket.emit('room:createSolo', { name });
}

function joinRoom() {
  const name = currentName();
  if (!name) return;
  const code = app.querySelector('#room-code').value.trim();
  if (!code) return showToast('輸入朋友分享的房間代碼。', 'error');
  socket.emit('room:join', { name, code });
}

function playerCard(player, index) {
  const isCurrent = player.isCurrent;
  return `<div class="seat ${isCurrent ? 'turn' : ''} ${player.online ? '' : 'offline'} ${player.isBot ? 'bot-seat' : ''}" style="--seat:${index}"><div class="seat-avatar avatar-${index % 5}">${player.isBot ? '♟' : escapeHtml(initials(player.name))}${player.isHost ? '<span class="host-crown">✦</span>' : ''}</div><div class="seat-name">${escapeHtml(player.name)}${player.isYou ? '<span class="you-tag">你</span>' : ''}${player.isBot ? '<span class="bot-tag">電腦</span>' : ''}</div><div class="seat-meta">${isCurrent ? '<span class="turn-tag">出牌中</span>' : player.online ? `${player.handCount} 張牌` : '<span class="offline-tag">離線</span>'}</div>${player.handCount === 1 && player.saidUno ? `<span class="uno-mini">UNO!</span>` : ''}</div>`;
}

function renderLobby() {
  const online = room.players.filter(p => p.online).length;
  const isHost = room.players.some(p => p.isYou && p.isHost);
  app.innerHTML = `${headerMarkup(true)}<main class="room-shell"><div class="room-heading"><div><span class="eyebrow"><span class="sparkle">✳</span> WAITING ROOM</span><h1>牌桌準備好了。</h1><p>朋友進來後，就可以開始玩。</p></div><div class="room-code-card"><span>你的房間代碼</span><button class="room-code" data-copy>${escapeHtml(room.code)} <span>▣</span></button><small>點一下複製邀請連結</small></div></div><section class="lobby-card"><div class="lobby-card-head"><div><span class="section-kicker">THE TABLE</span><h2>玩家席位 <span>${online}<i> / 10</i></span></h2></div><div class="lobby-live"><i></i> 等朋友加入</div></div><div class="player-grid">${Array.from({ length: 10 }, (_, index) => room.players[index] ? playerCard({ ...room.players[index], isYou: room.players[index].isYou }, index) : `<div class="empty-seat"><span>＋</span><small>等朋友</small></div>`).join('')}</div><div class="lobby-bottom"><div class="lobby-tip"><span>✦</span><div><b>怎麼邀請朋友？</b><small>分享房號或網址，最多 10 位好友一起玩。</small></div></div>${isHost ? `<button class="start-button ${online < 2 ? 'waiting' : ''}" data-start ${online < 2 ? 'disabled' : ''}><span>${online < 2 ? '等一位朋友加入' : '開始遊戲'}</span><b>→</b></button>` : `<div class="host-waiting"><span class="pulse-dot"></span> 等房主開始遊戲…</div>`}</div></section><div class="rules-strip"><div><span>01</span><b>配顏色或數字</b><small>跟上桌牌的顏色或數字</small></div><div><span>02</span><b>功能牌改變節奏</b><small>跳過、反轉、讓對手抽牌</small></div><div><span>03</span><b>剩一張記得喊 UNO</b><small>忘記喊會被抓到喔</small></div></div></main><footer class="home-footer"><span>好牌運，從好朋友開始。</span><span>ROOM ${escapeHtml(room.code)} <b>✳</b></span></footer>`;
  app.querySelector('[data-copy]')?.addEventListener('click', copyInvite);
  app.querySelector('[data-start]')?.addEventListener('click', () => socket.emit('game:start'));
  app.querySelector('[data-leave]')?.addEventListener('click', leaveRoom);
}

function renderGame() {
  const me = room.players.find(p => p.isYou);
  const canPlay = room.youAreCurrent;
  const myHand = room.hand || [];
  const drawn = room.drawnCardId;
  const canCatch = room.unoPending && room.unoPending.playerId !== me?.id && room.unoPending.until > Date.now();
  const canSayUno = room.unoPending?.playerId === me?.id && room.unoPending.until > Date.now();
  const otherPlayers = room.players.filter(p => !p.isYou);
  const winner = room.phase === 'finished';
  app.innerHTML = `${headerMarkup(true)}<main class="game-shell"><div class="game-topline"><div class="table-room"><span>房間</span><b>${escapeHtml(room.code)}</b><button data-copy title="複製邀請連結">▣</button><span class="table-separator">·</span><span>${room.players.length} 位玩家</span></div><div class="turn-message ${canPlay ? 'your-turn' : ''}">${winner ? `<span class="winner-spark">✳</span> ${escapeHtml(room.winnerName || '本局結束')}` : canPlay ? '<span class="turn-dot"></span> 輪到你出牌了' : `<span class="turn-dot"></span> 輪到 ${escapeHtml(room.players.find(p => p.isCurrent)?.name || '玩家')} 出牌`}</div><div class="direction-chip"><span>${room.direction === 1 ? '↻' : '↺'}</span> ${room.direction === 1 ? '順時針' : '逆時針'}</div></div><section class="table-stage"><div class="table-decoration deco-spark">✳</div><div class="table-decoration deco-dot">✦</div><div class="opponent-seats">${otherPlayers.map((p, i) => playerCard(p, i + 1)).join('')}</div><div class="table-center"><div class="center-label"><span>牌桌中央</span><span class="deck-left">牌庫還有 ${room.deckCount} 張</span></div><div class="cards-on-table"><button class="deck-stack ${canPlay ? 'clickable' : ''}" data-draw ${!canPlay || drawn || winner ? 'disabled' : ''} aria-label="抽一張牌"><span class="deck-stamp">UNO</span><span class="deck-count">${room.deckCount}</span></button><div class="discard-wrap">${cardMarkup(room.discard)}<span class="active-color color-${room.activeColor}"></span></div></div><div class="active-color-label">接續顏色 <b class="text-${room.activeColor}">${colorEmojis[room.activeColor]} ${names[room.activeColor] || ''}</b></div></div><div class="table-badge"><span>✳</span> FRIENDS<br />AROUND<br />THE TABLE</div></section><section class="player-area"><div class="player-bar"><div class="my-profile"><div class="my-avatar">${escapeHtml(initials(me?.name))}</div><div><b>${escapeHtml(me?.name || '你')} <span>（你）</span></b><small>${canPlay ? '換你出牌' : winner ? '本局已結束' : '等一下，很快就輪到你'}</small></div></div><div class="action-buttons">${canCatch ? `<button class="catch-button" data-catch>抓 UNO！<span>⚡</span></button>` : ''}${canPlay && drawn ? `<button class="pass-button" data-pass>結束回合</button>` : ''}${canPlay && !drawn ? `<button class="draw-button" data-draw>抽一張 <span>＋</span></button>` : ''}${canSayUno ? `<button class="uno-button" data-uno>喊 UNO！</button>` : ''}${winner ? (me?.isHost ? '<button class="start-button replay-button" data-again>再玩一局 <b>→</b></button>' : '<span class="host-waiting">等房主開新局…</span>') : ''}</div></div><div class="hand-row ${canPlay ? 'active-hand' : ''}">${myHand.map(card => { const allowed = (!drawn || card.id === drawn) && isPlayable(card); return cardMarkup(card, { interactive: canPlay && !winner, playable: canPlay && allowed, disabled: !canPlay || winner || !allowed }); }).join('')}</div><div class="hand-hint">${winner ? '好玩，再來一局！' : canPlay ? drawn ? '可以打出剛抽到的牌，或結束回合' : '點選一張牌出牌，或抽一張牌' : '你的牌會先替你收好，等輪到你再出牌'}</div></section>${room.notice ? `<div class="game-notice" key="${room.notice.at}"><span>✦</span>${escapeHtml(room.notice.text)}</div>` : ''}<div class="room-watermark">UNO <span>✳</span> PARTY</div></main>`;
  if (room.isSolo) app.querySelector('.table-room').innerHTML = '<span class="solo-mode-label">單人練習</span><span>你 vs 三位電腦玩家</span>';
  app.querySelector('[data-copy]')?.addEventListener('click', copyInvite);
  app.querySelectorAll('[data-draw]').forEach(button => button.addEventListener('click', () => socket.emit('game:draw')));
  app.querySelector('[data-pass]')?.addEventListener('click', () => socket.emit('game:pass'));
  app.querySelector('[data-uno]')?.addEventListener('click', () => socket.emit('game:uno'));
  app.querySelector('[data-catch]')?.addEventListener('click', () => socket.emit('game:catch'));
  app.querySelector('[data-again]')?.addEventListener('click', () => socket.emit('game:again'));
  app.querySelectorAll('[data-card]').forEach(button => button.addEventListener('click', () => playCard(button.dataset.card)));
  app.querySelector('[data-leave]')?.addEventListener('click', leaveRoom);
}

function render() {
  if (!room) return renderHome();
  if (room.phase === 'lobby') return renderLobby();
  return renderGame();
}

function playCard(cardId) {
  const card = room.hand.find(item => item.id === cardId);
  if (!card) return;
  if (card.color === 'wild') return openColorPicker(cardId);
  socket.emit('game:play', { cardId });
}

function openColorPicker(cardId) {
  modalRoot.innerHTML = `<div class="modal-backdrop"><section class="color-modal"><button class="modal-close" aria-label="關閉">×</button><span class="eyebrow"><span class="sparkle">✳</span> YOUR MOVE</span><h2>接下來要什麼顏色？</h2><p>選一個顏色，讓牌局繼續。</p><div class="color-options">${Object.keys(labels).map(color => `<button class="color-option ${color}" data-color="${color}"><span>${colorEmojis[color]}</span>${names[color]}</button>`).join('')}</div></section></div>`;
  modalRoot.querySelectorAll('[data-color]').forEach(button => button.addEventListener('click', () => {
    socket.emit('game:play', { cardId, color: button.dataset.color });
    modalRoot.innerHTML = '';
  }));
  modalRoot.querySelector('.modal-close').addEventListener('click', () => modalRoot.innerHTML = '');
  modalRoot.querySelector('.modal-backdrop').addEventListener('click', e => { if (e.target.classList.contains('modal-backdrop')) modalRoot.innerHTML = ''; });
}

async function copyInvite() {
  const invite = `${location.origin}/?room=${room.code}`;
  try {
    await navigator.clipboard.writeText(invite);
    showToast(`邀請連結已複製，房號 ${room.code}`);
  } catch {
    await navigator.clipboard.writeText(room.code).catch(() => {});
    showToast(`房間代碼：${room.code}`);
  }
}

function leaveRoom() {
  socket.emit('room:leave');
  room = null;
  clearSession();
  socket.disconnect();
  socket.connect();
  renderHome();
}

socket.on('connect', () => {
  const pill = document.querySelector('.online-pill span');
  if (pill) pill.textContent = '連線正常';
  if (session?.code && session?.token) socket.emit('room:resume', session);
  else render();
});

socket.on('room:joined', value => saveSession(value));
socket.on('room:resumeFailed', () => {
  clearSession();
  room = null;
  renderHome();
  const inviteCode = new URLSearchParams(location.search).get('room');
  if (inviteCode) app.querySelector('#room-code').value = inviteCode.toUpperCase();
  showToast('上次的牌局已結束，請重新建立或加入房間。');
});
socket.on('room:update', value => {
  const fresh = !room || room.code !== value.code;
  room = value;
  if (fresh) {
    const params = new URLSearchParams(location.search);
    if (params.has('room')) history.replaceState({}, '', '/');
  }
  render();
});

socket.on('action:error', message => showToast(message, 'error'));
socket.on('connect_error', () => showToast('連線遇到一點問題，正在重試…', 'error'));
socket.on('disconnect', () => {
  const pill = document.querySelector('.online-pill span');
  if (pill) pill.textContent = '重新連線中';
});

app.addEventListener('click', event => {
  if (event.target.closest('[data-home]') && room) event.preventDefault();
});

const inviteCode = new URLSearchParams(location.search).get('room');
if (inviteCode) {
  socket.once('connect', () => {
    renderHome();
    app.querySelector('#room-code').value = inviteCode.toUpperCase();
    app.querySelector('#player-name').focus();
  });
} else render();
