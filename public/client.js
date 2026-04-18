const socket = io();
let state = null;
let lastNoticeId = null;
let oracleModalOpen = false;
let interactionModalOpen = false;

const q = s => document.querySelector(s);
const suitLabel = {
  sword:'Schwert', map:'Karte', key:'Schlüssel', chest:'Truhe', cannon:'Kanone',
  anchor:'Anker', hook:'Haken', oracle:'Orakel', kraken:'Kraken', mermaid:'Meerjungfrau', special:'Spezial'
};
const artPath = suit => '/assets/cards/' + suit + '.png';
const BANK_GRID = [
  ['sword', 'cannon', 'oracle', 'key', 'mermaid'],
  ['hook', 'kraken', 'map', 'chest', 'anchor']
];
const BANK_ORDER = BANK_GRID.flat();
let previousState = null;
let deckDrawQueued = false;
let revealPendingIds = new Set();
let playAreaRectCache = new Map();

function miniCard(card, options = {}) {
  const { large = false, hoverLoss = null } = options;
  const classes = ['mini', large ? 'largeMini' : ''].filter(Boolean).join(' ');
  const title = `${suitLabel[card.suit]} ${card.value}${hoverLoss !== null ? ` • Gegner verliert ${hoverLoss} Punkt${hoverLoss === 1 ? '' : 'e'}` : ''}`;
  return `<div class="${classes}" title="${title}" style="background-image:url(${artPath(card.suit)})"><span class="miniValue">${card.value}</span></div>`;
}

function cardHTML(card, extra = '') {
  const pendingAttr = revealPendingIds.has(card.id) ? 'data-reveal-pending="1"' : '';
  return `
    <div class="card" data-cardid="${card.id}" ${pendingAttr} ${extra}>
      <img class="cardBgImg" src="${artPath(card.suit)}" alt="${suitLabel[card.suit]}">
      <div class="cardOverlay">
        <div class="cardTop compactTop"><span class="cardValue">${card.value}</span></div>
        <div class="cardBottom">${suitLabel[card.suit]}</div>
      </div>
    </div>`;
}

function traitCardHTML(trait, action = '') {
  if (!trait) return '';
  return `
    <div class="traitCard" ${action}>
      <div class="traitMetaWrap">
        <img class="traitImg" src="${trait.image}" alt="${trait.name}">
        <div class="traitMeta">
          <div class="traitName">${trait.name}</div>
          <div class="traitSuit">${trait.suit ? (suitLabel[trait.suit] || trait.suit) : 'Spezial'}</div>
          <div class="traitDesc">${trait.description}</div>
        </div>
      </div>
    </div>`;
}

function setInvite(id) {
  const url = window.location.origin + '/?room=' + id;
  q('#inviteBox').innerHTML = `Einladungslink: <a href="${url}" target="_blank">${url}</a>`;
}

function showToast(text) {
  if (!text) return;
  const el = q('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 4200);
}

function renderDiscard() {
  q('#discardCount').textContent = state.discardCount;
}


function calculatePlayerScore(player, bankOverride = null) {
  const bank = bankOverride || player.bank || {};
  let total = 0;
  for (const suit of Object.keys(suitLabel)) {
    const pile = bank[suit] || [];
    if (!pile.length) continue;
    const top = pile[pile.length - 1];
    let val = top.value;
    if (player.trait?.id === 'golden_scales' && suit === 'mermaid') val += 5;
    total += val;
  }
  return total;
}

function getOpponentLoss(player, suit) {
  const pile = (player.bank && player.bank[suit]) || [];
  if (!pile.length) return 0;
  const bankCopy = {};
  for (const key of Object.keys(player.bank || {})) bankCopy[key] = [...(player.bank[key] || [])];
  bankCopy[suit] = bankCopy[suit].slice(0, -1);
  return Math.max(0, calculatePlayerScore(player, player.bank) - calculatePlayerScore(player, bankCopy));
}

function getLossByOwnerAndSuit(ownerId, suit) {
  const player = state?.players?.find(p => p.id === ownerId);
  return player ? getOpponentLoss(player, suit) : 0;
}

function popupOwnerLabel(ownerName, loss) {
  const lossHtml = loss > 0 ? `<span class="lossPill">-${loss}</span>` : '';
  return `<div class="popupChoiceOwner"><span>${ownerName}</span>${lossHtml}</div>`;
}

function renderOpponentTacticalPreview() {
  const others = (state?.players || []).filter(p => p.id !== state.you);
  if (!others.length) return '';
  const blocks = others.map(p => {
    const topCards = BANK_ORDER
      .map(suit => (p.bankTop || {})[suit])
      .filter(Boolean)
      .map(card => miniCard(card, { hoverLoss: getOpponentLoss(p, card.suit) }))
      .join('');
    return `
      <div class="tacticalOpponentCard">
        <div class="tacticalOpponentTop">
          <img class="avatar smallAvatar" src="${p.avatar}" alt="${p.name}">
          <div>
            <div class="name">${p.name}</div>
            <div class="small">${p.score} Punkte</div>
          </div>
        </div>
        <div class="bankPreview opponentBankPreview tacticalPreviewBank">${topCards || '<div class="small muted">Noch keine Karten</div>'}</div>
      </div>`;
  }).join('');
  return `
    <div class="modalTacticalSection">
      <div class="modalPlayAreaTitle">Gegnerische sichtbare Karten</div>
      <div class="tacticalOpponentGrid">${blocks}</div>
    </div>`;
}

function renderPlundererChoices(options = [], bonusCount = 0) {
  const opponents = options
    .map(option => (state?.players || []).find(player => player.id === option.id) || option)
    .filter(Boolean);

  if (!opponents.length) return '';

  const cardsHtml = opponents.map(player => {
    const topCards = BANK_ORDER
      .map(suit => (player.bankTop || {})[suit])
      .filter(Boolean)
      .map(card => miniCard(card, { hoverLoss: getOpponentLoss(player, card.suit) }))
      .join('');

    return `
      <button class="choiceBtn plundererChoiceBtn" data-action="plunderer" data-player="${player.id}">
        <div class="plundererChoiceHeader">
          <div class="plundererChoiceIdentity">
            <img class="avatar smallAvatar" src="${player.avatar}" alt="${player.name}">
            <div>
              <div class="name">${player.name}</div>
              <div class="small">${player.score || 0} Punkte • ${player.bankTotalCards || 0} Karten</div>
            </div>
          </div>
          <div class="plundererChoiceBadge">-${bonusCount}</div>
        </div>
        <div class="bankPreview opponentBankPreview tacticalPreviewBank">${topCards || '<div class="small muted">Noch keine Karten</div>'}</div>
      </button>`;
  }).join('');

  return `
    <div class="modalTacticalSection">
      <div class="modalPlayAreaTitle">Wähle, wen du plünderst</div>
      <div class="simpleChoiceList plundererChoiceList">${cardsHtml}</div>
    </div>`;
}

function renderOwnBankGrid(player) {
  return BANK_GRID.map(row => row.map(suit => {
    const cards = player.bank?.[suit] || [];
    const cardHtml = cards.length
      ? cards.map(card => miniCard(card, { large: true })).join('')
      : '<div class="emptyDash">—</div>';
    const label = suitLabel[suit];
    return `<div class="bankStack ${cards.length ? '' : 'empty'}" data-suit="${suit}"><h4 title="${label}">${label}</h4><div class="stackCards ownBankCards">${cardHtml}</div></div>`;
  }).join('')).join('');
}

function renderPlayerSidebarCard(player, { own = false, compact = false } = {}) {
  if (!player) return '';
  const topCards = BANK_ORDER.map(suit => (player.bankTop || {})[suit]).filter(Boolean).map(card => miniCard(card, { hoverLoss: !own ? getOpponentLoss(player, card.suit) : null })).join('');
  const traitHtml = own && player.trait ? `<div class="sidebarTrait"><span>Trait</span><b>${player.trait.name}</b></div>` : '';
  return `
    <div class="sidebarPlayerCard ${compact ? 'compact' : ''}">
      <div class="sidebarPlayerHead">
        <img class="avatar ${compact ? 'smallAvatar' : ''}" src="${player.avatar}" alt="${player.name}">
        <div>
          <div class="name">${player.name}</div>
          <div class="small">${player.score || 0} Punkte • ${player.bankTotalCards || 0} Karten</div>
        </div>
      </div>
      <div class="sidebarBankTitle">Sichtbare Karten</div>
      <div class="bankPreview opponentBankPreview tacticalPreviewBank">${topCards || '<div class="small muted">Noch keine Karten</div>'}</div>
      ${traitHtml}
    </div>`;
}

function renderOwnOverlaySidebar() {
  const me = state?.players?.find(p => p.id === state.you);
  if (!me) return '';
  return `
    <div class="overlaySideSection">
      ${renderPlayerSidebarCard(me, { own: true })}
      <div class="overlaySidePanel">
        <div class="sidebarSectionTitle">Deine Bank</div>
        <div class="overlayOwnBankGrid">${renderOwnBankGrid(me)}</div>
      </div>
    </div>`;
}

function renderOpponentSidebar() {
  const others = (state?.players || []).filter(p => p.id !== state.you);
  return `
    <div class="overlaySideSection">
      <div class="overlaySidePanel">
        <div class="sidebarSectionTitle">Spielerübersicht</div>
        <div class="overlayOpponentList">${others.map(p => renderPlayerSidebarCard(p, { compact: true })).join('') || '<div class="small muted">Keine Gegner</div>'}</div>
      </div>
    </div>`;
}

function renderGroupedTargetChoices(options, action, title = 'Zielauswahl') {
  const grouped = new Map();
  (options || []).forEach(o => {
    if (!grouped.has(o.ownerId)) grouped.set(o.ownerId, { ownerId: o.ownerId, ownerName: o.ownerName, cards: [], owner: (state.players || []).find(p => p.id === o.ownerId) });
    grouped.get(o.ownerId).cards.push(o);
  });
  return `
    ${title ? `<div class="sidebarSectionTitle">${title}</div>` : ''}
    <div class="targetByOwnerGrid compactGroupedTargets">
      ${[...grouped.values()].map(group => `
        <div class="targetOwnerCard">
          <div class="targetOwnerHead">
            <div>
              <div class="name">${group.ownerName}</div>
              <div class="small">${group.owner?.score || 0} Punkte • ${group.cards.length} Ziele</div>
            </div>
          </div>
          <div class="targetOwnerCards">
            ${group.cards.map(o => `<div class="targetChoiceCard">${popupOwnerLabel(o.ownerName, getLossByOwnerAndSuit(o.ownerId, o.suit))}${cardHTML(o.card, `data-action="${action}" data-owner="${o.ownerId}" data-suit="${o.suit}"`)}</div>`).join('')}
          </div>
        </div>`).join('')}
    </div>`;
}

function buildMegaOverlay(centerHtml, opts = {}) {
  const { hideOpponents = false } = opts;
  return `<div class="megaOverlayLayout ${hideOpponents ? 'singleFocus' : ''}">${renderOwnOverlaySidebar()}${centerHtml}${hideOpponents ? '' : renderOpponentSidebar()}</div>`;
}

function renderActionCenterPanel(topTitle, topCardsHtml, sectionTitle, contentHtml, extraClass = '') {
  return `
    <div class="overlayMainPanel actionFocusPanel ${extraClass}">
      <div class="sidebarSectionTitle">${topTitle}</div>
      <div class="overlayMiniCardRow overlayTopPlayArea">${topCardsHtml || '<div class="small muted">Keine Karten im Feld</div>'}</div>
      <div class="sidebarSectionTitle subSectionTitle">${sectionTitle}</div>
      <div class="actionCardStage">${contentHtml}</div>
    </div>`;
}


function renderArenaDeck() {
  const deckCountEl = q('#arenaDeckCount');
  const deckBtn = q('#arenaDeckBtn');
  if (!deckCountEl || !deckBtn || !state) return;
  deckCountEl.textContent = state.deckCount;
  const current = state.players?.[state.turn];
  const isMyTurn = current && current.id === state.you;
  const canDraw = !!(isMyTurn && state.state === 'live' && (!state.pending || state.pending.type === 'kraken') && !oracleModalOpen && !interactionModalOpen && state.deckCount > 0);
  deckBtn.disabled = !canDraw;
  deckBtn.classList.toggle('clickable', canDraw);
  if (deckDrawQueued) {
    deckBtn.classList.remove('drawing');
    void deckBtn.offsetWidth;
    deckBtn.classList.add('drawing');
    setTimeout(() => deckBtn.classList.remove('drawing'), 520);
    deckDrawQueued = false;
  }
}

function createFxGhost(card, className = '') {
  const ghost = document.createElement('div');
  ghost.className = `fxCard ${className}`.trim();
  ghost.innerHTML = cardHTML(card);
  const innerCard = ghost.querySelector('.card');
  if (innerCard) innerCard.removeAttribute('data-reveal-pending');
  q('#fxLayer').appendChild(ghost);
  return ghost;
}

function spawnImpactBurst(x, y, kind = 'draw') {
  const layer = q('#fxLayer');
  if (!layer) return;
  const burst = document.createElement('div');
  burst.className = `fxBurst ${kind}`;
  burst.style.left = `${x}px`;
  burst.style.top = `${y}px`;
  layer.appendChild(burst);
  setTimeout(() => burst.remove(), 900);
}

function playGhostAnimation(ghost, keyframes, options, cleanupMs = 1600) {
  if (!ghost) return;
  const anim = ghost.animate(keyframes, options);
  anim.onfinish = () => ghost.remove();
  setTimeout(() => ghost.remove(), cleanupMs);
}

function rectCenter(el) {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: r.width, height: r.height, left: r.left, top: r.top };
}

function playAreaTargetForCard(card) {
  const exact = card?.id ? document.querySelector(`#playArea [data-cardid="${card.id}"]`) : null;
  if (exact) return exact.getBoundingClientRect();
  const cards = [...document.querySelectorAll('#playArea .card')];
  if (cards.length) return cards[cards.length - 1].getBoundingClientRect();
  return null;
}


function cacheCurrentPlayAreaRects() {
  playAreaRectCache = new Map();
  document.querySelectorAll('#playArea .card[data-cardid]').forEach(el => {
    playAreaRectCache.set(el.dataset.cardid, el.getBoundingClientRect());
  });
}

function revealRenderedCard(cardId, delay = 0) {
  if (!cardId) return;
  setTimeout(() => {
    revealPendingIds.delete(cardId);
    const el = document.querySelector(`#playArea .card[data-cardid="${cardId}"]`);
    if (!el) return;
    el.removeAttribute('data-reveal-pending');
    el.classList.add('reveal-live-card');
    setTimeout(() => el.classList.remove('reveal-live-card'), 600);
  }, delay);
}

function animateDrawToPlayArea(card) {
  const deck = q('#arenaDeckBtn');
  const playArea = q('#playArea');
  if (!deck || !playArea || !card) return;
  const deckRect = deck.getBoundingClientRect();
  const targetRect = playAreaTargetForCard(card);
  const areaRect = playArea.getBoundingClientRect();
  const ghost = createFxGhost(card, 'drawGhost');
  const startX = deckRect.left + deckRect.width / 2 - 54;
  const startY = deckRect.top + deckRect.height / 2 - 72;
  const revealRect = targetRect || {
    left: areaRect.left + areaRect.width / 2 - 52,
    top: areaRect.top + Math.max(4, areaRect.height * 0.1),
    width: 104,
    height: 148
  };
  const revealX = revealRect.left;
  const revealY = revealRect.top;
  const dx = revealX - startX;
  const dy = revealY - startY;
  const arcLift = Math.max(130, Math.min(240, Math.abs(dx) * 0.18 + Math.abs(dy) * 0.8 + 110));
  ghost.style.left = `${startX}px`;
  ghost.style.top = `${startY}px`;
  ghost.style.opacity = '0';
  ghost.style.transform = 'translate3d(0,0,0) scale(.22) rotate(-16deg) rotateY(180deg)';
  spawnImpactBurst(deckRect.left + deckRect.width / 2, deckRect.top + deckRect.height / 2, 'deck');
  playGhostAnimation(ghost, [
    { opacity: 0, transform: 'translate3d(0,0,0) scale(.16) rotate(-22deg) rotateY(180deg)', filter: 'brightness(.78) saturate(.88)' },
    { opacity: 1, transform: 'translate3d(6px,-42px,0) scale(.28) rotate(-15deg) rotateY(180deg)', offset: .12, filter: 'brightness(1.9) saturate(1.4)' },
    { opacity: 1, transform: `translate3d(${dx * .18}px, ${-arcLift}px, 0) scale(.52) rotate(-10deg) rotateY(180deg)`, offset: .36, filter: 'brightness(1.3)' },
    { opacity: 1, transform: `translate3d(${dx * .72}px, ${dy - arcLift * .22}px, 0) scale(.98) rotate(6deg) rotateY(116deg)`, offset: .72, filter: 'brightness(1.45)' },
    { opacity: 1, transform: `translate3d(${dx}px, ${dy}px, 0) scale(1.12) rotate(0deg) rotateY(0deg)`, offset: .93, filter: 'brightness(1.72)' },
    { opacity: 0, transform: `translate3d(${dx}px, ${dy}px, 0) scale(1.04) rotate(0deg) rotateY(0deg)`, filter: 'brightness(1.05)' }
  ], { duration: 1820, easing: 'cubic-bezier(.08,.96,.04,1)', fill: 'forwards' }, 2100);
  setTimeout(() => {
    spawnImpactBurst(revealRect.left + (revealRect.width || 104) / 2, revealRect.top + (revealRect.height || 148) / 2, 'draw');
    revealRenderedCard(card.id, 0);
  }, 1580);
}

function animateCardsToDiscard(cards, startRects = new Map()) {
  const discardTarget = document.querySelector('.discardStackIcon');
  const playArea = q('#playArea');
  if (!discardTarget || !playArea || !cards?.length) return;
  const targetRect = discardTarget.getBoundingClientRect();
  const targetXBase = targetRect.left + targetRect.width / 2 - 46;
  const targetYBase = targetRect.top + targetRect.height / 2 - 62;
  const areaRect = playArea.getBoundingClientRect();
  const clusterX = areaRect.left + areaRect.width / 2 - 52;
  const clusterY = areaRect.top + Math.max(12, areaRect.height * 0.18);
  cards.forEach((card, idx) => {
    const ghost = createFxGhost(card, 'discardGhost');
    const startRect = startRects.get(card.id);
    const startX = startRect ? startRect.left : areaRect.left + areaRect.width / 2 - 58 + (idx - (cards.length - 1) / 2) * 26;
    const startY = startRect ? startRect.top : areaRect.top + 24 + (idx % 2) * 14;
    ghost.style.left = `${startX}px`;
    ghost.style.top = `${startY}px`;
    const clusterOffsetX = clusterX - startX + (idx - (cards.length - 1) / 2) * 12;
    const clusterOffsetY = clusterY - startY + idx * 5;
    const targetX = targetXBase - startX + (idx - (cards.length - 1) / 2) * 4;
    const targetY = targetYBase - startY + idx * 3;
    playGhostAnimation(ghost, [
      { opacity: 1, transform: 'translate3d(0,0,0) scale(1) rotate(0deg)' },
      { opacity: 1, transform: `translate3d(${clusterOffsetX * .5}px, ${clusterOffsetY - 10}px, 0) scale(.98) rotate(${idx % 2 ? 6 : -6}deg)`, offset: .14 },
      { opacity: 1, transform: `translate3d(${clusterOffsetX}px, ${clusterOffsetY}px, 0) scale(1.05) rotate(${idx % 2 ? 12 : -12}deg)`, offset: .3 },
      { opacity: 1, transform: `translate3d(${targetX * .55}px, ${targetY * .52 - 44}px, 0) scale(.92) rotate(${idx % 2 ? 28 : -28}deg)`, offset: .64 },
      { opacity: 1, transform: `translate3d(${targetX}px, ${targetY}px, 0) scale(.3) rotate(${idx % 2 ? 54 : -54}deg)`, offset: .9 },
      { opacity: 0, transform: `translate3d(${targetX}px, ${targetY}px, 0) scale(.14) rotate(${idx % 2 ? 64 : -64}deg)` }
    ], { duration: 1220 + idx * 40, easing: 'cubic-bezier(.12,.92,.08,1)', fill: 'forwards' }, 1550);
  });
  setTimeout(() => spawnImpactBurst(targetRect.left + targetRect.width / 2, targetRect.top + targetRect.height / 2, 'discard'), 980);
}

function animateCardsToBank(cards, startRects = new Map()) {
  const playArea = q('#playArea');
  if (!playArea || !cards?.length) return;
  const areaRect = playArea.getBoundingClientRect();
  const clusterX = areaRect.left + areaRect.width / 2 - 52;
  const clusterY = areaRect.top + Math.max(8, areaRect.height * 0.16);
  cards.forEach((card, idx) => {
    const targetEl = document.querySelector(`.bankStack[data-suit="${card.suit}"]`) || document.querySelector('.mePanel');
    const target = rectCenter(targetEl);
    if (!target) return;
    const ghost = createFxGhost(card, 'bankGhost');
    const startRect = startRects.get(card.id);
    const startX = startRect ? startRect.left : areaRect.left + areaRect.width / 2 - 58 + (idx - (cards.length - 1) / 2) * 22;
    const startY = startRect ? startRect.top : areaRect.top + 18 + (idx % 2) * 10;
    ghost.style.left = `${startX}px`;
    ghost.style.top = `${startY}px`;
    const clusterOffsetX = clusterX - startX + (idx - (cards.length - 1) / 2) * 6;
    const clusterOffsetY = clusterY - startY + idx * 4;
    const targetX = target.x - startX - 46;
    const targetY = target.y - startY - 62;
    playGhostAnimation(ghost, [
      { opacity: 1, transform: 'translate3d(0,0,0) scale(1) rotate(0deg)' },
      { opacity: 1, transform: `translate3d(${clusterOffsetX * .55}px, ${clusterOffsetY - 8}px, 0) scale(.98) rotate(${idx % 2 ? 4 : -4}deg)`, offset: .16 },
      { opacity: 1, transform: `translate3d(${clusterOffsetX}px, ${clusterOffsetY}px, 0) scale(.92) rotate(${idx % 2 ? 9 : -9}deg)`, offset: .32 },
      { opacity: 1, transform: `translate3d(${clusterOffsetX}px, ${clusterOffsetY + 26}px, 0) scale(.95) rotate(${idx % 2 ? 14 : -14}deg)`, offset: .48 },
      { opacity: 1, transform: `translate3d(${targetX}px, ${targetY}px, 0) scale(.34) rotate(${idx % 2 ? 34 : -34}deg)`, offset: .9 },
      { opacity: 0, transform: `translate3d(${targetX}px, ${targetY + 10}px, 0) scale(.16) rotate(${idx % 2 ? 42 : -42}deg)` }
    ], { duration: 1240 + idx * 45, easing: 'cubic-bezier(.12,.9,.08,1)', fill: 'forwards' }, 1650);
  });
  const primaryTarget = cards[0] ? (document.querySelector(`.bankStack[data-suit="${cards[0].suit}"]`) || document.querySelector('.mePanel')) : null;
  const center = rectCenter(primaryTarget);
  if (center) setTimeout(() => spawnImpactBurst(center.x, center.y, 'bank'), 860);
}

function animateStateTransition(prev, next) {
  if (!prev || !next) return;
  const startRects = new Map(playAreaRectCache);
  const prevIds = new Set((prev.playArea || []).map(c => c.id));
  const added = (next.playArea || []).filter(c => !prevIds.has(c.id));
  added.forEach((card, idx) => setTimeout(() => animateDrawToPlayArea(card), idx * 180));

  if (prev.playArea?.length && !next.playArea?.length) {
    const prevMe = prev.players?.find(p => p.id === prev.you);
    const nextMe = next.players?.find(p => p.id === next.you);
    const bankedCards = [];
    if (prevMe && nextMe) {
      for (const suit of BANK_ORDER) {
        const before = (prevMe.bank?.[suit] || []).length;
        const after = (nextMe.bank?.[suit] || []).length;
        const diff = Math.max(0, after - before);
        if (!diff) continue;
        const matching = (prev.playArea || []).filter(c => c.suit === suit).slice(0, diff);
        bankedCards.push(...matching);
      }
    }
    const bankedIds = new Set(bankedCards.map(c => c.id));
    const discardedCards = (prev.playArea || []).filter(c => !bankedIds.has(c.id));
    if (bankedCards.length) animateCardsToBank(bankedCards, startRects);
    if (discardedCards.length && next.discardCount > prev.discardCount) animateCardsToDiscard(discardedCards, startRects);
  }
}

function renderPlayers() {
  const me = state.players.find(p => p.id === state.you);
  const others = state.players.filter(p => p.id !== state.you);

  q('#opponents').innerHTML = others.map(p => {
    const topCards = BANK_ORDER
      .map(suit => (p.bankTop || {})[suit])
      .filter(Boolean)
      .map(c => miniCard(c, { hoverLoss: getOpponentLoss(p, c.suit) }))
      .join('');
    return `
      <div class="playerCard ${p.index === state.turn && state.state === 'live' ? 'active' : ''}">
        <div class="playerTop">
          <img class="avatar" src="${p.avatar}">
          <div>
            <div class="name">${p.index === state.turn && state.state === 'live' ? '👉 ' : ''}${p.name}</div>
            <div class="small">${p.connected ? 'Verbunden' : 'Offline'}</div>
          </div>
          <div class="score">${p.score}</div>
        </div>
        <div class="bankPreview opponentBankPreview">${topCards || '<div class="small muted">Noch keine Karten</div>'}</div>
      </div>`;
  }).join('');

  if (!me) {
    q('#mePanel').innerHTML = '<div class="small">Du bist noch keinem Raum beigetreten.</div>';
    return;
  }

  q('#mePanel').innerHTML = `
    <div class="meHeader">
      <img class="avatar" src="${me.avatar}">
      <div>
        <div class="meName">${me.index === state.turn && state.state === 'live' ? '👉 ' : ''}${me.name}</div>
        <div class="small">Deine Bank • ${me.bankTotalCards} Karten</div>
      </div>
      <button class="tinyBtn" id="openAvatarBtnInline">Avatar</button>
      <div class="meScore">${me.score} Punkte</div>
    </div>
    ${me.trait ? `<div class="trait meTrait inlineTrait"><img src="${me.trait.image}" class="traitThumb" alt="${me.trait.name}"><div><b>${me.trait.name}</b><br>${me.trait.description}</div></div>` : `<div class="trait meTrait noTraitState"><div><b>Kein Trait</b><br>Noch kein Trait gewählt.</div></div>`}
    <div class="myBanks fixedBankGrid">${renderOwnBankGrid(me)}</div>`;
}

function openInteractionModal(title, hint, innerHtml, buttonHtml = '', closable = false) {
  interactionModalOpen = true;
  q('#interactionTitle').textContent = title;
  q('#interactionHint').textContent = hint || '';
  q('#interactionChoices').innerHTML = innerHtml || '';
  q('#interactionButtons').innerHTML = buttonHtml || '';
  q('#interactionCloseBtn').style.display = closable ? 'inline-flex' : 'none';
  q('#interactionOverlay').classList.add('show');
}

function closeInteractionModal() {
  interactionModalOpen = false;
  q('#interactionOverlay').classList.remove('show');
  q('#interactionChoices').innerHTML = '';
  q('#interactionButtons').innerHTML = '';
}

function currentPlayAreaPreviewHTML() {
  if (!state?.playArea?.length) return '';
  return `
    <div class="modalPlayArea">
      <div class="modalPlayAreaTitle">Deine aktuelle Auslage</div>
      <div class="choiceGrid popupChoiceGrid modalPlayAreaCards">
        ${state.playArea.map(c => cardHTML(c)).join('')}
      </div>
    </div>`;
}

function renderChoices() {
  let pendingText = 'Ziehe Karten, aber buste nicht.';
  const p = state.pending;

  if (!p) {
    closeInteractionModal();
    if (state.forcedAddsRemaining > 0) pendingText = `Kraken aktiv: noch ${state.forcedAddsRemaining} zusätzliche Karte(n).`;
    q('#pendingInfo').innerHTML = pendingText;
    return;
  }

  if (p.type === 'oracleDecision') {
    pendingText = 'Orakel aktiv: Triff deine Entscheidung im Popup.';
    closeInteractionModal();
  }
  if (p.type === 'kraken') {
    pendingText = `Kraken aktiv: noch ${p.remaining} zusätzliche Karte(n) in die Auslage bringen.`;
    closeInteractionModal();
  }
  if (p.type === 'mapChoice') {
    pendingText = 'Karte: Wähle 1 Karte aus dem Ablagestapel.';
    const center = renderActionCenterPanel('Deine Auslage', (state.playArea || []).map(c => miniCard(c, { large: true })).join(''), 'Ablagestapel', `<div class="choiceGrid popupChoiceGrid centeredChoiceGrid">${(p.options || []).map(c => cardHTML(c, `data-action="map" data-card="${c.id}"`)).join('')}</div>`, 'mapActionPanel');
    openInteractionModal('Ablagestapel', pendingText, buildMegaOverlay(center));
  }
  if (p.type === 'hookChoice') {
    pendingText = `Haken: Wähle ${p.picksLeft} oberste Karte(n) aus deiner Bank.`;
    const center = `<div class="overlayMainPanel"><div class="sidebarSectionTitle">Wähle aus deiner Bank</div><div class="choiceGrid popupChoiceGrid centeredChoiceGrid">${(p.options || []).map(c => cardHTML(c, `data-action="hook" data-suit="${c.suit}"`)).join('')}</div></div>`;
    openInteractionModal('Haken', pendingText, buildMegaOverlay(center));
  }
  if (p.type === 'cannonChoice') {
    pendingText = p.selfOnly ? 'Fehlzündung: Wähle 1 oberste Karte aus deiner eigenen Bank.' : 'Kanone: Wähle 1 gegnerische oberste Karte.';
    const grouped = renderGroupedTargetChoices(p.options || [], 'cannon', '');
    const center = renderActionCenterPanel('Deine Auslage', (state.playArea || []).map(c => miniCard(c, { large: true })).join(''), p.selfOnly ? 'Eigene Bank' : 'Zielauswahl nach Gegner', grouped, 'compactActionPanel cannonCompactPanel');
    openInteractionModal('Kanone', pendingText, buildMegaOverlay(center, { hideOpponents: true }));
  }
  if (p.type === 'swordChoice') {
    pendingText = 'Schwert: Wähle 1 gegnerische oberste Karte zum Stehlen.';
    const grouped = renderGroupedTargetChoices(p.options || [], 'sword', '');
    const center = renderActionCenterPanel('Deine Auslage', (state.playArea || []).map(c => miniCard(c, { large: true })).join(''), 'Zielauswahl nach Gegner', grouped, 'compactActionPanel cannonCompactPanel');
    openInteractionModal('Schwert', pendingText, buildMegaOverlay(center, { hideOpponents: true }));
  }
  if (p.type === 'mermaidChoice') {
    pendingText = 'Meerjungfrau: Wähle 1 Karte in der Auslage zum erneuten Aktivieren.';
    const center = `<div class="overlayMainPanel"><div class="sidebarSectionTitle">Wählbare Karten</div><div class="choiceGrid popupChoiceGrid mermaidChoiceGrid centeredChoiceGrid">${(p.options || []).map(c => cardHTML(c, `data-action="mermaid" data-card="${c.id}"`)).join('')}</div></div>`;
    openInteractionModal('Meerjungfrau', pendingText, buildMegaOverlay(center));
  }
  if (p.type === 'plundererChoice') {
    pendingText = `Plünderer: Wähle einen Gegner für ${p.bonusCount} Bonuskarte(n).`;
    const center = `<div class="overlayMainPanel">${renderPlundererChoices(p.options || [], p.bonusCount || 0)}</div>`;
    openInteractionModal('Plünderer', pendingText, buildMegaOverlay(center));
  }

  q('#pendingInfo').innerHTML = pendingText;
}

function renderTraitOverlay() {
  q('#traitGrid').innerHTML = state.players.map(p => `
    <div class="traitPlayerPanel">
      <div class="playerTop"><img class="avatar" src="${p.avatar}"><div><div class="name">${p.name}</div><div class="small">${p.score} Punkte</div></div></div>
      ${p.trait ? traitCardHTML(p.trait) : '<div class="notice">Noch kein Trait gewählt.</div>'}
    </div>`).join('');
}

function renderTraitPick() {
  const choices = state.traitChoices || [];
  q('#pickTraitOverlay').classList.toggle('show', state.state === 'trait_select' && choices.length > 0);
  q('#traitPickGrid').innerHTML = choices.map(t => traitCardHTML(t, `data-action="choose-trait" data-trait="${t.id}"`)).join('');
}

function renderDavyPick() {
  const davyOpen = state.pending?.type === 'davyTargetChoice';
  const misfireOpen = state.pending?.type === 'misfireTargetChoice';
  q('#davyOverlay').classList.toggle('show', !!(davyOpen || misfireOpen));
  q('#davyTitle').textContent = davyOpen ? "Davy Jones' Locker" : 'Misfire';
  q('#davyHint').textContent = davyOpen
    ? 'Wähle den einen Gegner, dessen Bust-Karten du im ganzen Spiel bankst.'
    : 'Wähle den einen Gegner, bei dem Kanone als Fehlzündung auf die eigene Bank zurückgeht.';
  q('#davyList').innerHTML = (davyOpen || misfireOpen) ? state.pending.options.map(p => `<button class="choiceBtn" data-action="${davyOpen ? 'davy' : 'misfire-target'}" data-player="${p.id}"><img class="avatar smallAvatar" src="${p.avatar}"> ${p.name}</button>`).join('') : '';
}

function render() {
  if (!state) return;
  q('#roomId').textContent = state.id || '-';
  q('#status').textContent = state.state === 'lobby' ? 'Lobby' : state.state === 'trait_select' ? 'Traits wählen' : state.state === 'live' ? 'Läuft' : 'Beendet';
  const prev = previousState;
  cacheCurrentPlayAreaRects();
  const addedIds = new Set(prev ? (state.playArea || []).filter(c => !(prev.playArea || []).some(pc => pc.id === c.id)).map(c => c.id) : []);
  revealPendingIds = addedIds;
  q('#deckCount') && (q('#deckCount').textContent = state.deckCount);
  q('#rulesetLabel').textContent = state.settings?.ruleset === 'mermaid' ? 'Meerjungfrau' : 'Original';
  q('#traitPoolLabel').textContent = 'Offiziell';
  renderDiscard();
  if (state.id) setInvite(state.id);

  q('#rulesetSelect').value = state.settings?.ruleset || 'classic';
  q('#endRulesetSelect') && (q('#endRulesetSelect').value = state.settings?.ruleset || 'classic');
  q('#traitPoolSelect').value = 'official';

  renderPlayers();
  q('#playArea').innerHTML = state.playArea.map(c => cardHTML(c)).join('');
  renderArenaDeck();
  q('#chat').innerHTML = state.chat.map(m => `<p class="chatMsg"><b>${m.name}:</b> ${m.text}</p>`).join('');
  q('#log').innerHTML = state.log.map(m => `<p class="logMsg">${m}</p>`).join('');
  q('#chat').scrollTop = q('#chat').scrollHeight;
  q('#log').scrollTop = q('#log').scrollHeight;
  renderChoices();
  renderTraitOverlay();
  renderTraitPick();
  renderDavyPick();

  const me = state.players.find(p => p.id === state.you);
  if (me) q('#name').value = me.name;

  const isHost = state.hostSocketId === state.you;
  const current = state.players[state.turn];
  const isMyTurn = current && current.id === state.you;
  q('#startBtn').disabled = !(isHost && (state.state === 'lobby' || state.state === 'ended') && state.players.length >= 2);
  q('#newGameBtn').style.display = state.state === 'ended' && isHost ? 'inline-flex' : 'none';
  const mustResolveNonKraken = !!(state.pending && state.pending.type !== 'kraken');
  q('#drawBtn').disabled = !(isMyTurn && state.state === 'live' && !mustResolveNonKraken && !oracleModalOpen && !interactionModalOpen);
  q('#bankBtn').disabled = !(isMyTurn && state.state === 'live' && state.playArea.length > 0 && (!state.pending || !state.pending.required) && (state.forcedAddsRemaining || 0) === 0 && !oracleModalOpen && !interactionModalOpen);
  q('#rulesetSelect').disabled = !(isHost && state.state === 'lobby');
  q('#traitPoolSelect').disabled = true;
  renderArenaDeck();
  document.body.classList.toggle('setupOnly', !state.id || state.state === 'lobby');
  document.body.classList.toggle('ingameView', !!state.id && state.state !== 'lobby');
  const avatarBtn = q('#openAvatarBtnInline');
  if (avatarBtn) avatarBtn.onclick = () => q('#avatarOverlay').classList.add('show');
  renderAvatarPicker();

  const latestNotice = state.notifications?.[state.notifications.length - 1];
  if (latestNotice && latestNotice.id !== lastNoticeId) {
    lastNoticeId = latestNotice.id;
    showToast(latestNotice.text);
  }

  q('#winScreen').classList.toggle('show', state.state === 'ended' && !!state.winner);
  if (state.state === 'ended' && state.winner) {
    q('#winnerName').textContent = state.winner.name;
    q('#winnerScore').textContent = state.winner.score;
    q('#rank').innerHTML = state.winnerTable.map((r, i) => `<div class="rankRow"><span>#${i + 1} ${r.name}</span><b>${r.score} Punkte</b></div>`).join('');
    const endRuleset = q('#endRulesetSelect');
    if (endRuleset) {
      endRuleset.value = state.settings?.ruleset || 'classic';
      endRuleset.disabled = !isHost;
      q('#endGameControls').style.display = isHost ? 'grid' : 'none';
      const newGameBtn = q('#newGameBtn');
      if (newGameBtn) newGameBtn.style.display = isHost ? 'inline-flex' : 'none';
    }
  }
  animateStateTransition(prev, state);
  previousState = JSON.parse(JSON.stringify(state));
}

function renderAvatarPicker() {
  const options = state?.avatarOptions || [];
  const me = state?.players?.find(p => p.id === state.you);
  q('#avatarGrid').innerHTML = options.map(o => `
    <button class="avatarChoice ${me?.avatar === o.avatar ? 'active' : ''}" data-action="avatar" data-avatar="${o.key}">
      <img src="${o.avatar}" alt="${o.key}">
      <span>${o.key}</span>
    </button>`).join('');
}

function showOraclePopup(cards) {
  oracleModalOpen = true;
  const topCards = (state.playArea || []).map(c => miniCard(c, { large: true })).join('');
  const center = renderActionCenterPanel('Deine Auslage', topCards, 'Nächste Karten', `<div class="oracleCards oracleBigCards">${cards.map(cardHTML).join('')}</div>`, 'oracleMainPanel compactActionPanel');
  q('#oracleCards').innerHTML = buildMegaOverlay(center);
  q('#oracleOverlay').classList.add('show');
  render();
}

function closeOraclePopup() {
  oracleModalOpen = false;
  q('#oracleOverlay').classList.remove('show');
  q('#oracleCards').innerHTML = '';
  render();
}

function getName() { return q('#name').value.trim() || 'Pirate'; }

q('#createBtn').onclick = () => socket.emit('createRoom', { name: getName() });
q('#joinBtn').onclick = () => socket.emit('joinRoom', { roomId: q('#roomCode').value.trim().toUpperCase(), name: getName() });
q('#renameBtn').onclick = () => socket.emit('renamePlayer', { name: getName() });
q('#startBtn').onclick = () => socket.emit(state?.state === 'ended' ? 'restartGame' : 'startGame');
q('#newGameBtn').onclick = () => socket.emit('restartGame');
q('#drawBtn').onclick = () => { deckDrawQueued = true; q('#sDraw').play().catch(() => {}); socket.emit('drawCard'); };
q('#arenaDeckBtn').onclick = () => { if (q('#arenaDeckBtn').disabled) return; deckDrawQueued = true; q('#sDraw').play().catch(() => {}); socket.emit('drawCard'); };
q('#bankBtn').onclick = () => { q('#sBank').play().catch(() => {}); socket.emit('bankCards'); };
q('#sendChatBtn').onclick = () => {
  const text = q('#chatInput').value.trim();
  if (!text) return;
  socket.emit('chat', { text });
  q('#chatInput').value = '';
};
q('#showTraitsBtn').onclick = () => q('#traitOverlay').classList.add('show');
q('#closeTraitOverlay').onclick = () => q('#traitOverlay').classList.remove('show');
q('#closeTraitOverlayBottom').onclick = () => q('#traitOverlay').classList.remove('show');
q('#interactionCloseBtn').onclick = () => closeInteractionModal();
q('#openAvatarBtn').onclick = () => q('#avatarOverlay').classList.add('show');
q('#closeAvatarOverlay').onclick = () => q('#avatarOverlay').classList.remove('show');
q('#rulesetSelect').onchange = () => socket.emit('updateSettings', { ruleset: q('#rulesetSelect').value, traitPool: 'official' });
q('#endRulesetSelect').onchange = () => socket.emit('updateSettings', { ruleset: q('#endRulesetSelect').value, traitPool: 'official' });
q('#traitPoolSelect').onchange = () => socket.emit('updateSettings', { ruleset: q('#rulesetSelect').value, traitPool: 'official' });
q('#oracleContinueBtn').onclick = () => { closeOraclePopup(); socket.emit('oracleContinue'); };
q('#oracleBankBtn').onclick = () => { closeOraclePopup(); socket.emit('oracleBank'); };
q('#chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') q('#sendChatBtn').click(); });
q('#name').addEventListener('keydown', e => { if (e.key === 'Enter') q('#renameBtn').click(); });

document.addEventListener('click', e => {
  const node = e.target.closest('[data-action]');
  if (!node) return;
  const action = node.dataset.action;
  if (action === 'map') { closeInteractionModal(); socket.emit('chooseMap', { cardId: node.dataset.card }); }
  if (action === 'hook') { closeInteractionModal(); socket.emit('chooseHook', { suit: node.dataset.suit }); }
  if (action === 'cannon') { closeInteractionModal(); socket.emit('chooseCannon', { ownerId: node.dataset.owner, suit: node.dataset.suit }); }
  if (action === 'sword') { closeInteractionModal(); socket.emit('chooseSword', { ownerId: node.dataset.owner, suit: node.dataset.suit }); }
  if (action === 'mermaid') { closeInteractionModal(); socket.emit('chooseMermaid', { cardId: node.dataset.card }); }
  if (action === 'plunderer') { closeInteractionModal(); socket.emit('choosePlunderer', { playerId: node.dataset.player }); }
  if (action === 'choose-trait') socket.emit('chooseTrait', { traitId: node.dataset.trait });
  if (action === 'davy') socket.emit('chooseDavyTarget', { playerId: node.dataset.player });
  if (action === 'misfire-target') socket.emit('chooseMisfireTarget', { playerId: node.dataset.player });
  if (action === 'avatar') { socket.emit('setAvatar', { avatarKey: node.dataset.avatar }); q('#avatarOverlay').classList.remove('show'); }
});

socket.on('state', s => { state = s; render(); });
socket.on('oraclePopup', payload => showOraclePopup(payload.cards || []));
socket.on('errorMessage', msg => alert(msg));

const params = new URLSearchParams(location.search);
const roomFromUrl = params.get('room');
if (roomFromUrl) q('#roomCode').value = roomFromUrl.toUpperCase();