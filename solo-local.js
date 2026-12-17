(() => {
  const app = document.querySelector("#app");
  const modalRoot = document.querySelector("#modal-root");
  const toastRoot = document.querySelector("#toast");
  const colors = ["red", "yellow", "green", "blue"];
  const colorNames = { red: "紅色", yellow: "黃色", green: "綠色", blue: "藍色" };
  const emojis = { red: "🔴", yellow: "🟡", green: "🟢", blue: "🔵" };
  const valueLabels = { skip: "🚫", reverse: "↺", draw2: "+2", draw4: "+4", wild: "變色" };
  const botNames = ["小紅", "綠綠", "藍隊長"];
  let players = [];
  let deck = [];
  let discard = [];
  let activeColor = "red";
  let direction = 1;
  let current = 0;
  let drawnCardId = null;
  let phase = "home";
  let notice = "輸入暱稱，開始單人練習！";
  let winnerName = "";
  let aiTimer = null;
  let name = "";

  function esc(value) {
    return String(value || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
  function initials(value) { return [...String(value || "玩家")][0] || "玩"; }
  function shuffle(items) {
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    return items;
  }
  function makeDeck() {
    const cards = [];
    let serial = 0;
    const add = (color, value) => cards.push({ id: "card-" + serial++, color, value });
    colors.forEach(color => {
      add(color, "0");
      for (let n = 1; n <= 9; n++) { add(color, String(n)); add(color, String(n)); }
      for (let n = 0; n < 2; n++) { add(color, "skip"); add(color, "reverse"); add(color, "draw2"); }
    });
    for (let n = 0; n < 4; n++) { add("wild", "wild"); add("wild", "draw4"); }
    return shuffle(cards);
  }
  function drawCards(player, count) {
    for (let i = 0; i < count; i++) {
      if (!deck.length && discard.length > 1) {
        const top = discard.pop();
        deck = shuffle(discard);
        discard = [top];
      }
      if (deck.length) player.hand.push(deck.pop());
    }
  }
  function playable(card, player) {
    if (!card) return false;
    if (card.value === "draw4" && player.hand.some(c => c.id !== card.id && c.color === activeColor)) return false;
    return card.color === "wild" || card.color === activeColor || card.value === discard[discard.length - 1]?.value;
  }
  function startGame(playerName) {
    clearTimeout(aiTimer);
    name = playerName;
    players = [{ id: "you", name: playerName, isBot: false, hand: [], saidUno: false, unoPending: false },
      ...botNames.map((bot, i) => ({ id: "bot-" + i, name: bot, isBot: true, hand: [], saidUno: false, unoPending: false }))];
    deck = makeDeck();
    discard = [];
    players.forEach(p => { p.hand = []; p.saidUno = false; p.unoPending = false; });
    for (let i = 0; i < 7; i++) players.forEach(p => p.hand.push(deck.pop()));
    let first = deck.pop();
    while (first && !/^\d+$/.test(first.value)) { deck.unshift(first); first = deck.pop(); }
    discard = [first];
    activeColor = first.color;
    direction = 1;
    current = 0;
    drawnCardId = null;
    phase = "playing";
    winnerName = "";
    notice = "單人練習開始！你將和三位電腦玩家對戰。";
    render();
  }
  function header(inGame) {
    return "<header class='topbar'><a class='brand' href='#' data-home><span class='brand-mark'><span>U</span><b>N</b><i>O</i></span><span class='brand-name'>好友牌局<span>PLAY TOGETHER</span></span></a><div class='topbar-right'><span class='online-pill'><i></i><span>本機遊玩</span></span>" +
      (inGame ? "<button class='text-button' data-leave>回到首頁</button>" : "<span class='tiny-label'>單人模式 · 免安裝</span>") + "</div></header>";
  }
  function renderHome() {
    phase = "home";
    app.innerHTML = header(false) + "<main class='home-shell'><section class='hero-copy'><div class='eyebrow'><span class='sparkle'>✳</span> PLAY UNO ON YOUR DEVICE</div><h1>打開網頁，<br /><span>馬上開玩</span>。</h1><p class='hero-intro'>不需要登入，也不用啟動伺服器。<br />和三位電腦玩家來一場 UNO。</p><div class='feature-list'><span><b>✦</b> 完全離線可玩</span><span><b>✦</b> 支援電腦與手機瀏覽器</span></div><div class='hero-orbit orbit-one'></div><div class='hero-orbit orbit-two'></div><div class='hero-cards' aria-hidden='true'><div class='floating-card red'>7</div><div class='floating-card blue'>↺</div><div class='floating-card yellow'>+2</div><div class='floating-card green'>3</div><div class='floating-card wild'>UNO</div></div><div class='stamp'>GOOD<br />TIMES<br /><b>✳</b></div></section><section class='entry-panel'><div class='panel-top'><span class='panel-index'>01 / YOUR NAME</span><span class='panel-decoration'>✳</span></div><label class='field-label' for='player-name'>怎麼稱呼你？</label><input id='player-name' class='name-input' maxlength='16' placeholder='輸入暱稱' autocomplete='nickname' value='" + esc(name) + "' /><div class='entry-divider'><span>準備好了嗎？</span></div><button class='primary-cta' data-start><span class='cta-icon'>♟</span><span>開始單人練習</span><span class='cta-arrow'>→</span></button><p class='privacy-note'><span>♡</span> 你將和三位電腦玩家對戰</p></section></main><footer class='home-footer'><span>好牌運，從好朋友開始。</span><span>SHUFFLE UP SOME FUN <b>✳</b></span></footer>";
    const input = app.querySelector("#player-name");
    input.addEventListener("input", e => { name = e.target.value; });
    input.addEventListener("keydown", e => { if (e.key === "Enter") begin(); });
    app.querySelector("[data-start]").addEventListener("click", begin);
  }
  function begin() {
    const input = app.querySelector("#player-name");
    const picked = (input?.value || name).trim().slice(0, 16);
    if (!picked) {
      toast("先取個暱稱，再開始玩吧。", true);
      input?.focus();
      return;
    }
    startGame(picked);
  }
  function toast(message, error) {
    toastRoot.textContent = message;
    toastRoot.className = "toast visible" + (error ? " error" : "");
    setTimeout(() => { toastRoot.className = "toast"; }, 2600);
  }
  function cardMarkup(card, options) {
    options = options || {};
    if (!card) return "<div class='empty-card'>牌堆</div>";
    const label = valueLabels[card.value] || card.value;
    return "<button class='playing-card " + card.color + (options.playable ? " playable" : "") + (options.disabled ? " disabled" : "") + "'" +
      (options.id ? " data-card='" + esc(card.id) + "'" : "") + " type='button' aria-label='出牌 " + esc(label) + "'>" +
      "<span class='card-corner top'>" + esc(label) + "</span><span class='card-center'>" + esc(label) + "</span><span class='card-corner bottom'>" + esc(label) + "</span></button>";
  }
  function seatMarkup(player, index) {
    const isTurn = index === current && phase === "playing";
    return "<div class='seat " + (isTurn ? "turn " : "") + (player.isBot ? "bot-seat" : "") + "' style='--seat:" + index + "'><div class='seat-avatar avatar-" + (index % 5) + "'>" +
      (player.isBot ? "♟" : esc(initials(player.name))) + "</div><div class='seat-name'>" + esc(player.name) + (player.isBot ? "<span class='bot-tag'>電腦</span>" : "<span class='you-tag'>你</span>") +
      "</div><div class='seat-meta'>" + (isTurn ? "<span class='turn-tag'>出牌中</span>" : player.hand.length + " 張牌") + "</div></div>";
  }
  function render() {
    if (phase === "home") return renderHome();
    const me = players[0];
    const isMyTurn = current === 0 && phase === "playing";
    const finished = phase === "finished";
    const top = discard[discard.length - 1];
    const canUno = me.hand.length === 1 && !me.saidUno && !finished;
    const hand = me.hand.map(card => {
      const allowed = isMyTurn && (!drawnCardId || drawnCardId === card.id) && playable(card, me);
      return cardMarkup(card, { id: true, playable: allowed, disabled: !allowed });
    }).join("");
    const otherSeats = players.slice(1).map((p, i) => seatMarkup(p, i + 1)).join("");
    const turnLabel = finished ? "<span class='winner-spark'>✳</span> " + esc(winnerName) + " 獲勝！" :
      isMyTurn ? "<span class='turn-dot'></span> 輪到你出牌了" :
      "<span class='turn-dot'></span> 輪到 " + esc(players[current].name) + " 出牌";
    const actions = (isMyTurn && drawnCardId ? "<button class='pass-button' data-pass>結束回合</button>" :
      isMyTurn ? "<button class='draw-button' data-draw>抽一張 <span>＋</span></button>" : "") +
      (canUno ? "<button class='uno-button' data-uno>喊 UNO！</button>" : "") +
      (finished ? "<button class='start-button replay-button' data-again>再玩一局 <b>→</b></button>" : "");
    app.innerHTML = header(true) + "<main class='game-shell'><div class='game-topline'><div class='table-room'><span class='solo-mode-label'>單人練習</span><span>你 vs 三位電腦玩家</span></div><div class='turn-message " + (isMyTurn ? "your-turn" : "") + "'>" + turnLabel + "</div><div class='direction-chip'><span>" + (direction === 1 ? "↻" : "↺") + "</span> " + (direction === 1 ? "順時針" : "逆時針") + "</div></div><section class='table-stage'><div class='table-decoration deco-spark'>✳</div><div class='table-decoration deco-dot'>✦</div><div class='opponent-seats'>" + otherSeats + "</div><div class='table-center'><div class='center-label'><span>牌桌中央</span><span class='deck-left'>牌庫還有 " + deck.length + " 張</span></div><div class='cards-on-table'><button class='deck-stack " + (isMyTurn && !drawnCardId && !finished ? "clickable" : "") + "' data-draw " + (!isMyTurn || drawnCardId || finished ? "disabled" : "") + " aria-label='抽一張牌'><span class='deck-stamp'>UNO</span><span class='deck-count'>" + deck.length + "</span></button><div class='discard-wrap'>" + cardMarkup(top) + "<span class='active-color color-" + activeColor + "'></span></div></div><div class='active-color-label'>接續顏色 <b class='text-" + activeColor + "'>" + emojis[activeColor] + " " + colorNames[activeColor] + "</b></div></div><div class='table-badge'><span>✳</span> PLAY<br />WITH<br />COMPUTERS</div></section><section class='player-area'><div class='player-bar'><div class='my-profile'><div class='my-avatar'>" + esc(initials(me.name)) + "</div><div><b>" + esc(me.name) + " <span>（你）</span></b><small>" + (finished ? "本局已結束" : isMyTurn ? "換你出牌" : "電腦正在思考…") + "</small></div></div><div class='action-buttons'>" + actions + "</div></div><div class='hand-row " + (isMyTurn ? "active-hand" : "") + "'>" + hand + "</div><div class='hand-hint'>" + (finished ? "好玩，再來一局！" : isMyTurn ? (drawnCardId ? "可以打出剛抽到的牌，或結束回合" : "點選一張牌出牌，或抽一張牌") : "等一下，很快就輪到你出牌") + "</div></section><div class='game-notice'><span>✦</span>" + esc(notice) + "</div><div class='room-watermark'>UNO <span>✳</span> PARTY</div></main>";
    app.querySelectorAll("[data-card]").forEach(button => button.addEventListener("click", () => onCard(button.dataset.card)));
    app.querySelectorAll("[data-draw]").forEach(button => button.addEventListener("click", drawForHuman));
    app.querySelector("[data-pass]")?.addEventListener("click", passHuman);
    app.querySelector("[data-uno]")?.addEventListener("click", sayUno);
    app.querySelector("[data-again]")?.addEventListener("click", () => startGame(name));
    app.querySelector("[data-leave]")?.addEventListener("click", () => { clearTimeout(aiTimer); renderHome(); });
    app.querySelector("[data-home]")?.addEventListener("click", event => { event.preventDefault(); clearTimeout(aiTimer); renderHome(); });
  }
  function onCard(cardId) {
    if (current !== 0 || phase !== "playing") return;
    const card = players[0].hand.find(c => c.id === cardId);
    if (!card || (drawnCardId && drawnCardId !== card.id) || !playable(card, players[0])) return;
    if (card.color === "wild") return chooseColor(card);
    playCard(players[0], card, card.color);
  }
  function chooseColor(card) {
    modalRoot.innerHTML = "<div class='modal-backdrop'><section class='color-modal'><button class='modal-close' aria-label='關閉'>×</button><span class='eyebrow'><span class='sparkle'>✳</span> YOUR MOVE</span><h2>接下來要什麼顏色？</h2><p>選一個顏色，讓牌局繼續。</p><div class='color-options'>" +
      colors.map(color => "<button class='color-option " + color + "' data-color='" + color + "'><span>" + emojis[color] + "</span>" + colorNames[color] + "</button>").join("") +
      "</div></section></div>";
    modalRoot.querySelectorAll("[data-color]").forEach(button => button.addEventListener("click", () => {
      modalRoot.innerHTML = "";
      playCard(players[0], card, button.dataset.color);
    }));
    modalRoot.querySelector(".modal-close").addEventListener("click", () => { modalRoot.innerHTML = ""; });
    modalRoot.querySelector(".modal-backdrop").addEventListener("click", e => { if (e.target.classList.contains("modal-backdrop")) modalRoot.innerHTML = ""; });
  }
  function drawForHuman() {
    if (phase !== "playing" || current !== 0 || drawnCardId) return;
    drawCards(players[0], 1);
    const card = players[0].hand[players[0].hand.length - 1];
    notice = "你抽了一張牌" + (playable(card, players[0]) ? "，可以出這張或結束回合" : "");
    if (playable(card, players[0])) drawnCardId = card.id;
    else advance(1);
    render();
    scheduleBot();
  }
  function passHuman() {
    if (phase !== "playing" || current !== 0 || !drawnCardId) return;
    drawnCardId = null;
    notice = name + " 結束了回合";
    advance(1);
    render();
    scheduleBot();
  }
  function sayUno() {
    const me = players[0];
    if (me.hand.length !== 1 || me.saidUno) return;
    me.saidUno = true;
    me.unoPending = false;
    notice = name + " 大聲喊了 UNO！";
    render();
  }
  function playCard(player, card, color) {
    if (phase !== "playing" || !playable(card, player)) return;
    if (player === players[0] && drawnCardId && drawnCardId !== card.id) return;
    const index = player.hand.findIndex(c => c.id === card.id);
    if (index < 0) return;
    player.hand.splice(index, 1);
    if (player === players[0]) drawnCardId = null;
    player.saidUno = player.isBot && player.hand.length === 1;
    discard.push(card);
    activeColor = card.color === "wild" ? color : card.color;
    let moveBy = 1;
    let message = player.name + " 出了「" + (valueLabels[card.value] || card.value) + "」";
    if (card.value === "skip") { moveBy = 2; message += "，下一位被跳過"; }
    if (card.value === "reverse") { direction *= -1; message += "，出牌方向反轉"; }
    if (card.value === "draw2" || card.value === "draw4") {
      moveBy = 2;
      const target = players[(players.indexOf(player) + direction + players.length) % players.length];
      const count = card.value === "draw2" ? 2 : 4;
      drawCards(target, count);
      message += "，" + target.name + " 抽了 " + count + " 張";
    }
    if (card.color === "wild") message += "，選了" + colorNames[color];
    if (player.hand.length === 0) {
      phase = "finished";
      winnerName = player.name;
      notice = player.name + " 出完所有牌，贏得本局！";
      render();
      return;
    }
    if (player.hand.length === 1) {
      if (player.isBot) { player.saidUno = true; message += "，喊了 UNO！"; }
      else { player.saidUno = false; player.unoPending = true; message += "，記得喊 UNO！"; }
    } else {
      player.unoPending = false;
    }
    notice = message;
    advance(moveBy);
    render();
    scheduleBot();
  }
  function advance(steps) {
    for (let i = 0; i < steps; i++) current = (current + direction + players.length) % players.length;
    drawnCardId = null;
  }
  function scheduleBot() {
    clearTimeout(aiTimer);
    if (phase !== "playing" || current === 0) return;
    aiTimer = setTimeout(botTurn, 850);
  }
  function botTurn() {
    if (phase !== "playing" || current === 0) return;
    const player = players[current];
    const options = player.hand.filter(card => playable(card, player));
    let card;
    if (options.length) {
      options.sort((a, b) => score(b) - score(a));
      card = options[0];
    } else {
      drawCards(player, 1);
      const drawn = player.hand[player.hand.length - 1];
      if (playable(drawn, player)) card = drawn;
      else {
        notice = player.name + " 抽了一張牌，結束回合";
        advance(1);
        render();
        scheduleBot();
        return;
      }
    }
    let color = card.color;
    if (card.color === "wild") {
      const counts = { red: 0, yellow: 0, green: 0, blue: 0 };
      player.hand.filter(c => c.id !== card.id && c.color !== "wild").forEach(c => counts[c.color]++);
      color = colors.reduce((best, c) => counts[c] > counts[best] ? c : best, colors[0]);
    }
    playCard(player, card, color);
  }
  function score(card) { return ({ draw4: 5, draw2: 4, skip: 3, reverse: 3, wild: 2 }[card.value] || 0); }

  renderHome();
})();
