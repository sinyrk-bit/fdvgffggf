const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

app.use(express.static('public'));

const SUITS = ['sword', 'map', 'key', 'chest', 'cannon', 'anchor', 'hook', 'oracle', 'kraken', 'mermaid'];
const MAX_PLAYERS = 4;
const AVATAR_OPTIONS = Array.from({ length: 12 }, (_, i) => ({
  key: `avatar_${i + 1}`,
  avatar: `/assets/avatars/avatar_${i + 1}.png`
}));

const OFFICIAL_TRAITS = [
  { id: 'golden_scales', name: 'Golden Scales', suit: 'mermaid', description: 'Meerjungfrauen sind am Spielende 5 zusätzliche Punkte wert.', official: true },
  { id: 'casanova', name: 'Casanova', suit: 'mermaid', description: 'Klassisch: Wenn du eine Meerjungfrau vom Nachziehstapel ziehst, bankst du sie sofort.', official: true },
  { id: 'plunderer', name: 'Plunderer', suit: 'key', description: 'Schlüssel + Truhe: Die Bonuskarten kommen zufällig aus der Bank eines Gegners statt aus dem Ablagestapel.', official: true },
  { id: 'treasure_hunter', name: 'Treasure Hunter', suit: 'key', description: 'Schlüssel + Truhe: Verdopple die Anzahl der Bonuskarten aus dem Ablagestapel.', official: true },
  { id: 'navigator', name: 'Navigator', suit: 'map', description: 'Karte: Du darfst 1 beliebige Karte aus dem gesamten Ablagestapel wählen.', official: true },
  { id: 'master_gunner', name: 'Master Gunner', suit: 'cannon', description: 'Kanone: Statt nur der obersten Karte wird der gesamte gewählte Stapel abgeworfen.', official: true },
  { id: 'scavenger', name: 'Scavenger', suit: 'cannon', description: 'Kanone: Die abgeworfene Karte kommt in deine Bank statt in den Ablagestapel.', official: true },
  { id: 'mystic', name: 'Mystic', suit: 'oracle', description: 'Orakel: Du siehst 3 Karten statt 1. Ihre Reihenfolge darfst du nicht verändern.', official: true },
  { id: 'swordsman', name: 'Swordsman', suit: 'sword', description: 'Schwert: Du darfst auch dann stehlen, wenn du diese Kartenart bereits in deiner Bank hast.', official: true },
  { id: 'miser', name: 'Miser', suit: 'hook', description: 'Haken und die dadurch hinzugefügte Karte sind vom Versenken geschützt.', official: true },
  { id: 'captains_hook', name: "Captain's Hook", suit: 'hook', description: 'Haken: Du musst 2 Karten aus deiner Bank ausspielen statt 1.', official: true },
  { id: 'safe_harbor', name: 'Safe Harbor', suit: 'anchor', description: 'Anker sowie die nächsten 2 Karten nach ihm sind vom Versenken geschützt.', official: true },
  { id: 'fisherman', name: 'Fisherman', suit: 'kraken', description: 'Kraken: Wenn du ihn vom Nachziehstapel ziehst, wird er sofort gebankt.', official: true },
  { id: 'beastmaster', name: 'Beastmaster', suit: 'kraken', description: 'Gegner müssen nach einem Kraken 4 statt 2 zusätzliche Karten in die Auslage bringen.', official: true },
  { id: 'misfire', name: 'Misfire', suit: 'cannon', description: 'Gegner, die eine Kanone ziehen, müssen stattdessen eine oberste Karte aus ihrer eigenen Bank abwerfen.', official: true },
  { id: 'parry', name: 'Parry', suit: 'sword', description: 'Gegnerische Schwerter müssen einen Kraken stehlen. Gibt es keinen, wird das Schwert ohne Effekt abgeworfen.', official: true },
  { id: 'davy_jones_locker', name: "Davy Jones' Locker", suit: 'special', description: 'Wähle 1 Gegner. Wenn dieser versenkt, bankst du dessen versenkten Karten.', official: true }
];

const SIREN_TRAIT = { id: 'siren', name: 'Siren', suit: 'mermaid', description: 'Wenn ein Gegner eine Meerjungfrau zieht, bankst du die von der Meerjungfrau gewählte Karte sofort, bevor ihr Effekt ausgelöst wird.', official: true, mermaidOnly: true };

const CUSTOM_TRAITS = [];

const rooms = {};

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function avatarUrlForSeed(seed) {
  return AVATAR_OPTIONS.find(option => option.key === seed)?.avatar || AVATAR_OPTIONS[0].avatar;
}

function getAvatarOptions() {
  return AVATAR_OPTIONS.map(option => ({ ...option }));
}

function makePirateAvatar(name) {
  const seed = encodeURIComponent((name || 'Pirate').slice(0, 16));
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
    <defs><linearGradient id="bg" x1="0" x2="1" y1="0" y2="1"><stop offset="0%" stop-color="#16324f"/><stop offset="100%" stop-color="#0b1220"/></linearGradient></defs>
    <rect width="96" height="96" rx="48" fill="url(#bg)"/>
    <circle cx="48" cy="52" r="22" fill="#f0c7a4"/>
    <path d="M20 42 C28 18, 68 18, 76 42 L76 48 L20 48 Z" fill="#111827"/>
    <path d="M24 39 C30 24, 66 24, 72 39" fill="none" stroke="#fbbf24" stroke-width="3"/>
    <circle cx="40" cy="54" r="3" fill="#111827"/><circle cx="56" cy="54" r="3" fill="#111827"/>
    <path d="M43 66 Q48 70 53 66" fill="none" stroke="#7c2d12" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="16" cy="45" r="5" fill="none" stroke="#cbd5e1" stroke-width="2"/>
    <text x="48" y="88" text-anchor="middle" font-size="10" fill="#cbd5e1">${seed}</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

const OFFICIAL_TRAIT_IMAGES = {
  golden_scales: '/assets/traits/golden_scales.png',
  casanova: '/assets/traits/casanova.png',
  plunderer: '/assets/traits/plunderer.png',
  treasure_hunter: '/assets/traits/treasure_hunter.png',
  navigator: '/assets/traits/navigator.png',
  master_gunner: '/assets/traits/master_gunner.png',
  scavenger: '/assets/traits/scavenger.png',
  mystic: '/assets/traits/mystic.png',
  swordsman: '/assets/traits/swordsman.png',
  miser: '/assets/traits/miser.png',
  safe_harbor: '/assets/traits/safe_harbor.png',
  fisherman: '/assets/traits/fisherman.png',
  beastmaster: '/assets/traits/beastmaster.png',
  misfire: '/assets/traits/misfire.png',
  parry: '/assets/traits/parry.png',
  davy_jones_locker: '/assets/traits/davy_jones_locker.png'
};

function traitImage(trait) {
  if (trait.image) return trait.image;
  if (trait?.id && OFFICIAL_TRAIT_IMAGES[trait.id]) return OFFICIAL_TRAIT_IMAGES[trait.id];
  const title = (trait.name || 'Trait').slice(0, 24);
  const suit = (trait.suit || 'special').toUpperCase();
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="256" height="360" viewBox="0 0 256 360">
    <defs>
      <linearGradient id="g" x1="0" x2="1" y1="0" y2="1"><stop offset="0%" stop-color="#12253f"/><stop offset="100%" stop-color="#09111f"/></linearGradient>
    </defs>
    <rect width="256" height="360" rx="26" fill="url(#g)" stroke="#7dd3fc" stroke-opacity="0.35"/>
    <rect x="18" y="18" width="220" height="324" rx="20" fill="none" stroke="#ffffff" stroke-opacity="0.08"/>
    <text x="128" y="72" text-anchor="middle" fill="#fbbf24" font-size="20" font-family="Arial" font-weight="700">TRAIT</text>
    <text x="128" y="146" text-anchor="middle" fill="#ffffff" font-size="28" font-family="Arial" font-weight="700">${escapeXml(title)}</text>
    <text x="128" y="198" text-anchor="middle" fill="#93c5fd" font-size="20" font-family="Arial">${escapeXml(suit)}</text>
    <text x="128" y="280" text-anchor="middle" fill="#cbd5e1" font-size="16" font-family="Arial">Official</text>
  </svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildTraitPool(settings) {
  const mermaidMode = settings.ruleset === 'mermaid';
  const official = OFFICIAL_TRAITS.map(t => ({ ...t, image: traitImage(t) }));
  if (mermaidMode) official.push({ ...SIREN_TRAIT, image: traitImage(SIREN_TRAIT) });
  return official;
}

function createDeck(ruleset) {
  const deck = [];
  for (const suit of SUITS) {
    let start = 2;
    let end = 7;
    if (suit === 'mermaid') {
      if (ruleset === 'mermaid') {
        start = 2;
        end = 7;
      } else {
        start = 4;
        end = 9;
      }
    }
    for (let value = start; value <= end; value++) deck.push({ id: uuidv4(), suit, value });
  }
  return shuffle(deck);
}

function drawInitialDiscard(deck, ruleset) {
  const discard = [];
  for (const suit of SUITS) {
    const neededValue = suit === 'mermaid'
      ? (ruleset === 'mermaid' ? 2 : 4)
      : 2;
    const idx = deck.findIndex(c => c.suit === suit && c.value === neededValue);
    if (idx >= 0) discard.push(deck.splice(idx, 1)[0]);
  }
  return shuffle(discard);
}

function createRoom() {
  const id = uuidv4().slice(0, 6).toUpperCase();
  const room = {
    id,
    state: 'lobby',
    players: [],
    hostSocketId: null,
    turn: 0,
    deck: [],
    discard: [],
    playArea: [],
    pending: null,
    log: [],
    chat: [],
    notifications: [],
    winner: null,
    winnerTable: [],
    settings: { ruleset: 'classic', traitPool: 'official' },
    traitPool: [],
    forcedAddsRemaining: 0,
    resolvedCardsAfterKraken: 0,
    lastDrawSource: null
  };
  rooms[id] = room;
  return id;
}

function makePlayer(socketId, name) {
  return {
    id: socketId,
    name: (name || 'Pirate').slice(0, 20),
    avatarKey: AVATAR_OPTIONS[0].key,
    avatar: AVATAR_OPTIONS[0].avatar,
    connected: true,
    bank: Object.fromEntries(SUITS.map(s => [s, []])),
    trait: null,
    offeredTraits: [],
    davyTargetId: null,
    misfireTargetId: null
  };
}

function roomBySocket(socketId) {
  return Object.values(rooms).find(r => r.players.some(p => p.id === socketId));
}
function currentPlayer(room) { return room.players[room.turn]; }
function addLog(room, text) { room.log.push(text); room.log = room.log.slice(-100); }
function pushNotice(room, playerId, text) {
  room.notifications.push({ id: uuidv4(), playerId, text, ts: Date.now() });
  room.notifications = room.notifications.slice(-120);
}
function setName(room, socketId, newName) {
  const player = room.players.find(p => p.id === socketId);
  if (!player) return;
  player.name = (newName || 'Pirate').slice(0, 20);
  player.avatar = avatarUrlForSeed(player.avatarKey || AVATAR_OPTIONS[0].key);
  addLog(room, `✏️ ${player.name} hat den Namen aktualisiert.`);
}

function scorePlayer(player, room) {
  let total = 0;
  for (const suit of SUITS) {
    const pile = player.bank[suit];
    if (!pile || !pile.length) continue;
    let val = pile[pile.length - 1].value;
    if (player.trait?.id === 'golden_scales' && suit === 'mermaid') val += 5;
    total += val;
  }
  return total;
}

function ensureSortedBank(player) {
  for (const suit of SUITS) {
    player.bank[suit].sort((a, b) => a.value - b.value);
  }
}

function bankCard(player, card) {
  player.bank[card.suit].push(card);
  ensureSortedBank(player);
}

function topBankCard(player, suit) {
  const pile = player.bank[suit];
  return pile && pile.length ? pile[pile.length - 1] : null;
}

function removeTopBankCard(player, suit) {
  if (!player.bank[suit]?.length) return null;
  return player.bank[suit].pop();
}

function getProtectedIdsOnBust(room, player) {
  const protectedIds = new Set();
  const anchorIndex = room.playArea.findIndex(c => c.suit === 'anchor');
  if (anchorIndex >= 0) {
    for (let i = 0; i < anchorIndex; i++) protectedIds.add(room.playArea[i].id);
    if (player.trait?.id === 'safe_harbor') {
      protectedIds.add(room.playArea[anchorIndex].id);
      for (let i = anchorIndex + 1; i <= anchorIndex + 2 && i < room.playArea.length; i++) protectedIds.add(room.playArea[i].id);
    }
  }
  const hookIndex = room.playArea.findIndex(c => c.suit === 'hook');
  if (player.trait?.id === 'miser' && hookIndex >= 0) {
    protectedIds.add(room.playArea[hookIndex].id);
    if (hookIndex + 1 < room.playArea.length) protectedIds.add(room.playArea[hookIndex + 1].id);
  }
  return protectedIds;
}

function resolveBust(room, player, bustCard, sourceText = 'gezogen') {
  const protectedIds = getProtectedIdsOnBust(room, player);
  const protectedCards = room.playArea.filter(c => protectedIds.has(c.id));
  const discarded = room.playArea.filter(c => !protectedIds.has(c.id));
  if (bustCard) discarded.push(bustCard);

  protectedCards.forEach(c => bankCard(player, c));

  const davyReceivers = room.players.filter(p => p.trait?.id === 'davy_jones_locker' && p.davyTargetId === player.id);
  if (davyReceivers.length) {
    const receiver = davyReceivers[0];
    discarded.forEach(c => bankCard(receiver, c));
    addLog(room, `💀 ${receiver.name} plündert dank Davy Jones' Locker die versenkten Bust-Karten von ${player.name}.`);
  } else {
    room.discard.push(...discarded);
    room.discard = shuffle(room.discard);
  }

  addLog(room, `💥 ${player.name} bustet nach ${sourceText}.`);
  room.playArea = [];
  room.pending = null;
  room.forcedAddsRemaining = 0;
  room.resolvedCardsAfterKraken = 0;
  room.turn = (room.turn + 1) % room.players.length;
  return true;
}

function endGameIfNeeded(room) {
  if (room.deck.length > 0) return false;
  room.state = 'ended';
  room.winnerTable = room.players
    .map(p => ({ name: p.name, avatar: p.avatar, score: scorePlayer(p, room), cards: Object.values(p.bank).reduce((n, cards) => n + cards.length, 0) }))
    .sort((a, b) => b.score - a.score || b.cards - a.cards);
  room.winner = room.winnerTable[0] || null;
  addLog(room, `🏆 ${room.winner?.name || 'Niemand'} gewinnt mit ${room.winner?.score || 0} Punkten.`);
  return true;
}

function maybeCompleteKraken(room) {
  if (room.forcedAddsRemaining <= 0) return;
  room.pending = room.pending?.type === 'kraken' ? null : room.pending;
}

function noteAddedToPlayArea(room, count = 1) {
  if (room.forcedAddsRemaining > 0) {
    room.forcedAddsRemaining = Math.max(0, room.forcedAddsRemaining - count);
    if (room.forcedAddsRemaining === 0 && room.pending?.type === 'kraken') room.pending = null;
  }
}

function visibleTrait(player) {
  if (!player.trait) return null;
  return { ...player.trait, image: player.trait.image || traitImage(player.trait) };
}

function emitRoom(roomId) {
  const room = rooms[roomId];
  if (!room) return;
  room.players.forEach(player => {
    io.to(player.id).emit('state', {
      id: room.id,
      state: room.state,
      hostSocketId: room.hostSocketId,
      turn: room.turn,
      deckCount: room.deck.length,
      discardCount: room.discard.length,
      discardPreview: [],
      playArea: room.playArea,
      oraclePeek: [],
      pending: room.pending && room.pending.ownerId && room.pending.ownerId !== player.id ? null : sanitizePending(room.pending),
      log: room.log.slice(-50),
      chat: room.chat.slice(-60),
      winner: room.winner,
      winnerTable: room.winnerTable,
      you: player.id,
      settings: room.settings,
      avatarOptions: getAvatarOptions(),
      notifications: room.notifications.filter(n => n.playerId === player.id).slice(-6),
      forcedAddsRemaining: room.forcedAddsRemaining,
      traitChoices: player.offeredTraits.map(t => ({ ...t, image: t.image || traitImage(t) })),
      players: room.players.map((p, idx) => ({
        id: p.id,
        index: idx,
        name: p.name,
        avatar: p.avatar,
        connected: p.connected,
        trait: visibleTrait(p),
        davyTargetId: p.davyTargetId,
        misfireTargetId: p.misfireTargetId,
        score: scorePlayer(p, room),
        bankTop: Object.fromEntries(Object.entries(p.bank).map(([suit, cards]) => [suit, cards[cards.length - 1] || null])),
        bank: Object.fromEntries(Object.entries(p.bank).map(([suit, cards]) => [suit, cards.map(card => ({ ...card }))])),
        bankTotalCards: Object.values(p.bank).reduce((n, cards) => n + cards.length, 0)
      }))
    });
  });
}

function sanitizePending(pending) {
  if (!pending) return null;
  const copy = { ...pending };
  if (copy.type === 'traitChoice') return null;
  return copy;
}

function startTraitSelection(room) {
  room.state = 'trait_select';
  room.winner = null;
  room.winnerTable = [];
  room.playArea = [];
  room.pending = null;
  room.forcedAddsRemaining = 0;
  room.resolvedCardsAfterKraken = 0;
  room.deck = [];
  room.discard = [];
  room.traitPool = shuffle(buildTraitPool(room.settings));
  room.players.forEach(player => {
    player.bank = Object.fromEntries(SUITS.map(s => [s, []]));
    player.trait = null;
    player.offeredTraits = room.traitPool.splice(0, 2).map(t => ({ ...t }));
    player.davyTargetId = null;
    player.misfireTargetId = null;
    pushNotice(room, player.id, 'Wähle 1 von 2 Traits.');
  });
  addLog(room, `🎴 Trait-Auswahl gestartet (${room.settings.traitPool}, ${room.settings.ruleset}).`);
}

function maybeStartLive(room) {
  if (room.players.some(p => !p.trait)) return;
  const needsDavyTarget = room.players.some(p => p.trait?.id === 'davy_jones_locker' && !p.davyTargetId && room.players.filter(x => x.id !== p.id).length > 1);
  const needsMisfireTarget = room.players.some(p => p.trait?.id === 'misfire' && !p.misfireTargetId && room.players.filter(x => x.id !== p.id).length > 1);
  if (needsDavyTarget || needsMisfireTarget) return;

  room.state = 'live';
  room.turn = 0;
  room.playArea = [];
  room.pending = null;
  room.forcedAddsRemaining = 0;
  room.resolvedCardsAfterKraken = 0;
  const deck = createDeck(room.settings.ruleset);
  room.discard = drawInitialDiscard(deck, room.settings.ruleset);
  room.deck = deck;
  addLog(room, '🎮 Das Spiel hat begonnen.');
}

function krakenRequirementFor(room, player) {
  
  const hasOpponentBeastmaster = room.players.some(p => p.id !== player.id && p.trait?.id === 'beastmaster');
  return hasOpponentBeastmaster ? 4 : 2;
}

function canBank(room) {
  return room.playArea.length > 0 && room.forcedAddsRemaining <= 0 && (!room.pending || !room.pending.required);
}

function getOraclePeekCards(room, player) {
  const peekCount = player.trait?.id === 'mystic' ? 3 : 1;
  return room.deck.slice(-peekCount).reverse();
}

function activateCard(room, player, card, source = 'effect') {
  room.pending = null;

  if (card.suit === 'oracle') {
    if (!room.deck.length) return;
    const peek = getOraclePeekCards(room, player);
    room.pending = { type: 'oracleDecision', ownerId: player.id, required: true };
    io.to(player.id).emit('oraclePopup', { cards: peek });
    addLog(room, `🔮 ${player.name} sieht ${peek.length} Karte(n).`);
    return;
  }

  if (card.suit === 'kraken') {
    room.forcedAddsRemaining = krakenRequirementFor(room, player);
    room.pending = { type: 'kraken', ownerId: player.id, remaining: room.forcedAddsRemaining, required: true };
    addLog(room, `🐙 ${player.name} muss noch ${room.forcedAddsRemaining} zusätzliche Karte(n) in die Play Area bringen.`);
    return;
  }

  if (card.suit === 'map') {
    if (!room.discard.length) return;
    room.discard = shuffle(room.discard);
    const options = player.trait?.id === 'navigator' ? [...room.discard] : room.discard.slice(0, Math.min(3, room.discard.length));
    room.pending = { type: 'mapChoice', ownerId: player.id, options, required: true };
    addLog(room, `🗺️ ${player.name} wählt 1 Karte aus dem Ablagestapel.`);
    return;
  }

  if (card.suit === 'hook') {
    const options = SUITS.map(s => topBankCard(player, s)).filter(Boolean);
    const count = player.trait?.id === 'captains_hook' ? 2 : 1;
    if (!options.length) return;
    room.pending = { type: 'hookChoice', ownerId: player.id, options, required: true, picksLeft: Math.min(count, options.length) };
    addLog(room, `🪝 ${player.name} muss ${Math.min(count, options.length)} Karte(n) aus der eigenen Bank spielen.`);
    return;
  }

  if (card.suit === 'cannon') {
    const misfireHolder = room.players.find(p => p.id !== player.id && p.trait?.id === 'misfire' && p.misfireTargetId === player.id);
    let options = [];
    if (misfireHolder) {
      options = SUITS.map(s => topBankCard(player, s)).filter(Boolean).map(c => ({ ownerId: player.id, ownerName: player.name, suit: c.suit, card: c }));
      addLog(room, `💥 Misfire von ${misfireHolder.name} trifft ${player.name}: Cannon zielt auf die eigene Bank.`);
    } else {
      room.players.filter(p => p.id !== player.id).forEach(opp => {
        for (const suit of SUITS) {
          const cardTop = topBankCard(opp, suit);
          if (cardTop) options.push({ ownerId: opp.id, ownerName: opp.name, suit, card: cardTop });
        }
      });
    }
    if (!options.length) {
      room.pending = null;
      addLog(room, `💣 ${player.name} kann mit Cannon kein Ziel wählen.`);
      return;
    }
    room.pending = { type: 'cannonChoice', ownerId: player.id, options, required: true, selfOnly: !!misfireHolder, misfireOwnerId: misfireHolder?.id || null };
    addLog(room, `💣 ${player.name} wählt ein Cannon-Ziel.`);
    return;
  }

  if (card.suit === 'sword') {
    const parryHolder = room.players.find(p => p.id !== player.id && p.trait?.id === 'parry');
    let options = [];
    room.players.filter(p => p.id !== player.id).forEach(opp => {
      for (const suit of SUITS) {
        const top = topBankCard(opp, suit);
        if (!top) continue;
        const sameSuitBlocked = player.trait?.id !== 'swordsman' && player.trait?.id !== 'raider' && !!topBankCard(player, suit);
        if (parryHolder && suit !== 'kraken') continue;
        if (sameSuitBlocked) continue;
        options.push({ ownerId: opp.id, ownerName: opp.name, suit, card: top });
      }
    });
    if (!options.length) {
      if (parryHolder) {
        const idx = room.playArea.findIndex(c => c.id === card.id);
        if (idx >= 0) room.playArea.splice(idx, 1);
        room.discard.push(card);
        addLog(room, `🛡️ Parry von ${parryHolder.name}: Sword wird ohne Effekt abgeworfen.`);
      }
      return;
    }
    room.pending = { type: 'swordChoice', ownerId: player.id, options, required: true };
    addLog(room, `⚔️ ${player.name} muss eine gegnerische Karte stehlen.`);
    return;
  }

  if (card.suit === 'mermaid' && room.settings.ruleset === 'mermaid') {
    if (room.playArea.length <= 1) return;
    const options = room.playArea.filter(c => c.id !== card.id);
    room.pending = { type: 'mermaidChoice', ownerId: player.id, options, required: true };
    addLog(room, `🧜 ${player.name} wählt eine Karte aus der Play Area zum erneuten Aktivieren.`);
  }
}

function placeCardInPlayArea(room, player, card, sourceText = 'Effekt') {
  const duplicate = room.playArea.some(c => c.suit === card.suit);
  if (duplicate) {
    return resolveBust(room, player, card, sourceText);
  }
  room.playArea.push(card);
  noteAddedToPlayArea(room, 1);
  activateCard(room, player, card, sourceText);
  if (room.pending?.type === 'kraken') room.pending.remaining = room.forcedAddsRemaining;
  return false;
}

function collectBonuses(room, player, bankedCards) {
  const hasKey = bankedCards.some(c => c.suit === 'key');
  const hasChest = bankedCards.some(c => c.suit === 'chest');
  if (!(hasKey && hasChest)) return true;

  let bonusCount = bankedCards.length;
  if (player.trait?.id === 'treasure_hunter' || player.trait?.id === 'key_master') bonusCount *= 2;

  if (player.trait?.id === 'plunderer') {
    const options = room.players.filter(p => p.id !== player.id && Object.values(p.bank).some(cards => cards.length));
    if (!options.length) return true;
    if (options.length === 1) {
      plunderFromOpponent(room, player, options[0].id, bonusCount);
      return true;
    }
    room.pending = { type: 'plundererChoice', ownerId: player.id, options: options.map(o => ({ id: o.id, name: o.name, avatar: o.avatar })), required: true, bonusCount };
    return false;
  }

  room.discard = shuffle(room.discard);
  const bonus = [];
  for (let i = 0; i < bonusCount && room.discard.length; i++) bonus.push(room.discard.pop());
  bonus.forEach(card => bankCard(player, card));
  addLog(room, `🗝️📦 ${player.name} erhält ${bonus.length} Bonuskarte(n) aus dem Ablagestapel.`);
  return true;
}

function plunderFromOpponent(room, player, ownerId, bonusCount) {
  const victim = room.players.find(p => p.id === ownerId);
  if (!victim) return;
  const all = shuffle(Object.values(victim.bank).flat());
  const taken = all.slice(0, bonusCount);
  const takenIds = new Set(taken.map(c => c.id));
  for (const suit of SUITS) victim.bank[suit] = victim.bank[suit].filter(c => !takenIds.has(c.id));
  taken.forEach(card => bankCard(player, card));
  addLog(room, `🏴‍☠️ ${player.name} plündert ${taken.length} Bonuskarte(n) aus ${victim.name}s Bank.`);
}

function bankTurn(room, player) {
  const banked = [...room.playArea];
  banked.forEach(c => bankCard(player, c));
  room.playArea = [];
  room.forcedAddsRemaining = 0;
  room.pending = null;
  const finished = collectBonuses(room, player, banked);
  if (!finished) return;
  addLog(room, `✅ ${player.name} bankt ${banked.length} Karte(n).`);
  if (!endGameIfNeeded(room)) room.turn = (room.turn + 1) % room.players.length;
}

io.on('connection', socket => {
  socket.on('createRoom', ({ name }) => {
    const roomId = createRoom();
    const room = rooms[roomId];
    room.hostSocketId = socket.id;
    room.players.push(makePlayer(socket.id, name));
    socket.join(roomId);
    addLog(room, `🏴‍☠️ ${room.players[0].name} erstellt den Raum.`);
    emitRoom(roomId);
  });

  socket.on('joinRoom', ({ roomId, name }) => {
    const room = rooms[(roomId || '').toUpperCase()];
    if (!room) return socket.emit('errorMessage', 'Raum nicht gefunden.');
    if (room.players.length >= MAX_PLAYERS) return socket.emit('errorMessage', 'Raum ist voll.');
    if (room.state !== 'lobby') return socket.emit('errorMessage', 'Spiel läuft bereits.');
    room.players.push(makePlayer(socket.id, name));
    socket.join(room.id);
    addLog(room, `⚓ ${room.players[room.players.length - 1].name} ist beigetreten.`);
    emitRoom(room.id);
  });

  socket.on('renamePlayer', ({ name }) => {
    const room = roomBySocket(socket.id);
    if (!room) return;
    setName(room, socket.id, name);
    emitRoom(room.id);
  });


  socket.on('setAvatar', ({ avatarKey }) => {
    const room = roomBySocket(socket.id);
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player) return;
    if (!AVATAR_OPTIONS.some(option => option.key === avatarKey)) return;
    player.avatarKey = avatarKey;
    player.avatar = avatarUrlForSeed(avatarKey);
    emitRoom(room.id);
  });

  socket.on('updateSettings', payload => {
    const room = roomBySocket(socket.id);
    if (!room) return;
    if (room.hostSocketId !== socket.id) return;
    if (!['lobby', 'ended'].includes(room.state)) return;
    room.settings.ruleset = payload?.ruleset === 'mermaid' ? 'mermaid' : 'classic';
    room.settings.traitPool = 'official';
    addLog(room, `⚙️ Regeln: ${room.settings.ruleset}, Traits: offiziell.`);
    emitRoom(room.id);
  });

  socket.on('startGame', () => {
    const room = roomBySocket(socket.id);
    if (!room) return;
    if (room.hostSocketId !== socket.id) return socket.emit('errorMessage', 'Nur der Host kann das Spiel starten.');
    if (room.players.filter(p => p.connected !== false).length < 2) return socket.emit('errorMessage', 'Mindestens 2 Spieler nötig.');
    startTraitSelection(room);
    emitRoom(room.id);
  });

  socket.on('chooseTrait', ({ traitId }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.state !== 'trait_select') return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.trait) return;
    const picked = player.offeredTraits.find(t => t.id === traitId);
    if (!picked) return;
    player.trait = { ...picked, image: picked.image || traitImage(picked) };
    player.offeredTraits = [];
    addLog(room, `🎴 ${player.name} wählt ${player.trait.name}.`);

    if (player.trait.id === 'davy_jones_locker') {
      const options = room.players.filter(p => p.id !== player.id).map(p => ({ id: p.id, name: p.name, avatar: p.avatar }));
      if (options.length === 1) {
        player.davyTargetId = options[0].id;
      } else {
        room.pending = { type: 'davyTargetChoice', ownerId: player.id, options, required: true };
      }
    }
    if (player.trait.id === 'misfire') {
      const options = room.players.filter(p => p.id !== player.id).map(p => ({ id: p.id, name: p.name, avatar: p.avatar }));
      if (options.length === 1) {
        player.misfireTargetId = options[0].id;
      } else {
        room.pending = { type: 'misfireTargetChoice', ownerId: player.id, options, required: true };
      }
    }
    maybeStartLive(room);
    emitRoom(room.id);
  });

  socket.on('chooseDavyTarget', ({ playerId }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.state !== 'trait_select') return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.trait?.id !== 'davy_jones_locker') return;
    if (!room.players.some(p => p.id === playerId && p.id !== player.id)) return;
    player.davyTargetId = playerId;
    if (room.pending?.type === 'davyTargetChoice' && room.pending.ownerId === player.id) room.pending = null;
    maybeStartLive(room);
    emitRoom(room.id);
  });

  socket.on('chooseMisfireTarget', ({ playerId }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.state !== 'trait_select') return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player || player.trait?.id !== 'misfire') return;
    if (!room.players.some(p => p.id === playerId && p.id !== player.id)) return;
    player.misfireTargetId = playerId;
    if (room.pending?.type === 'misfireTargetChoice' && room.pending.ownerId === player.id) room.pending = null;
    maybeStartLive(room);
    emitRoom(room.id);
  });

  socket.on('drawCard', () => {
    const room = roomBySocket(socket.id);
    if (!room || room.state !== 'live') return;
    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    if (room.pending?.required && room.pending.type !== 'kraken') return;
    if (!room.deck.length) return;

    const card = room.deck.pop();
    addLog(room, `🃏 ${player.name} zieht ${card.value} ${card.suit}.`);

    if (card.suit === 'mermaid' && room.settings.ruleset === 'classic' && player.trait?.id === 'casanova') {
      bankCard(player, card);
      addLog(room, `💘 Casanova: ${player.name} bankt die Mermaid sofort.`);
      if (!room.deck.length) endGameIfNeeded(room);
      emitRoom(room.id);
      return;
    }

    if (card.suit === 'kraken' && player.trait?.id === 'fisherman') {
      bankCard(player, card);
      addLog(room, `🎣 Fisherman: ${player.name} bankt den Kraken sofort.`);
      if (!room.deck.length) endGameIfNeeded(room);
      emitRoom(room.id);
      return;
    }

    const duplicate = room.playArea.some(c => c.suit === card.suit);
    if (duplicate) {
      resolveBust(room, player, card, 'einem Zug');
      emitRoom(room.id);
      return;
    }

    room.playArea.push(card);
    noteAddedToPlayArea(room, 1);
    activateCard(room, player, card, 'Zug');
    if (room.pending?.type === 'kraken') room.pending.remaining = room.forcedAddsRemaining;
    if (!room.pending) endGameIfNeeded(room);
    emitRoom(room.id);
  });

  socket.on('bankCards', () => {
    const room = roomBySocket(socket.id);
    if (!room || room.state !== 'live') return;
    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    if (!canBank(room)) return socket.emit('errorMessage', 'Du musst erst alle Pflicht-Effekte beenden.');
    bankTurn(room, player);
    emitRoom(room.id);
  });

  socket.on('oracleContinue', () => {
    const room = roomBySocket(socket.id);
    if (!room || room.state !== 'live') return;
    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    if (room.pending?.type !== 'oracleDecision' || room.pending.ownerId !== socket.id) return;
    room.pending = null;
    emitRoom(room.id);
  });

  socket.on('oracleBank', () => {
    const room = roomBySocket(socket.id);
    if (!room || room.state !== 'live') return;
    const player = currentPlayer(room);
    if (!player || player.id !== socket.id) return;
    if (room.pending?.type !== 'oracleDecision' || room.pending.ownerId !== socket.id) return;
    room.pending = null;
    bankTurn(room, player);
    emitRoom(room.id);
  });

  socket.on('restartGame', () => {
    const room = roomBySocket(socket.id);
    if (!room) return;
    if (room.hostSocketId !== socket.id) return socket.emit('errorMessage', 'Nur der Host kann ein neues Spiel starten.');
    if (room.players.filter(p => p.connected !== false).length < 2) return socket.emit('errorMessage', 'Mindestens 2 Spieler nötig.');
    startTraitSelection(room);
    addLog(room, '🔁 Neues Spiel gestartet.');
    emitRoom(room.id);
  });

  socket.on('chooseMap', ({ cardId }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.pending?.type !== 'mapChoice' || room.pending.ownerId !== socket.id) return;
    const player = currentPlayer(room);
    const idx = room.discard.findIndex(c => c.id === cardId);
    if (idx === -1) return;
    const [card] = room.discard.splice(idx, 1);
    room.pending = null;
    addLog(room, `🗺️ ${player.name} nimmt ${card.value} ${card.suit} aus dem Ablagestapel.`);
    placeCardInPlayArea(room, player, card, 'Map');
    emitRoom(room.id);
  });

  socket.on('chooseHook', ({ suit }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.pending?.type !== 'hookChoice' || room.pending.ownerId !== socket.id) return;
    const player = currentPlayer(room);
    const chosen = removeTopBankCard(player, suit);
    if (!chosen) return;
    room.pending.picksLeft -= 1;
    addLog(room, `🪝 ${player.name} spielt ${chosen.value} ${chosen.suit} aus der Bank.`);
    const busted = placeCardInPlayArea(room, player, chosen, 'Hook');
    if (!busted) {
      if (room.pending && room.pending.type !== 'hookChoice') {
        // chained effect took over
      } else if (room.pending?.picksLeft > 0) {
        room.pending.options = SUITS.map(s => topBankCard(player, s)).filter(Boolean);
        room.pending.required = room.pending.options.length > 0;
        if (!room.pending.required) room.pending = null;
      } else {
        room.pending = null;
      }
    }
    emitRoom(room.id);
  });

  socket.on('chooseCannon', ({ ownerId, suit }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.pending?.type !== 'cannonChoice' || room.pending.ownerId !== socket.id) return;
    const player = currentPlayer(room);
    const victim = room.players.find(p => p.id === ownerId);
    if (!victim) return;
    room.pending = null;
    const whole = ['master_gunner', 'demolition_expert'].includes(player.trait?.id);
    const toBank = player.trait?.id === 'scavenger';
    const removed = [];
    if (whole) {
      removed.push(...(victim.bank[suit] || []));
      victim.bank[suit] = [];
    } else {
      const one = removeTopBankCard(victim, suit);
      if (one) removed.push(one);
    }
    if (!removed.length) {
      addLog(room, `💣 ${player.name} hat mit Cannon kein gültiges Ziel mehr.`);
      emitRoom(room.id);
      return;
    }
    if (toBank) removed.forEach(card => bankCard(player, card));
    else room.discard.push(...removed);
    room.discard = shuffle(room.discard);
    addLog(room, `💣 ${player.name} trifft ${victim.name} mit Cannon (${removed.length} Karte(n)).`);
    emitRoom(room.id);
  });

  socket.on('chooseSword', ({ ownerId, suit }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.pending?.type !== 'swordChoice' || room.pending.ownerId !== socket.id) return;
    const player = currentPlayer(room);
    const victim = room.players.find(p => p.id === ownerId);
    if (!victim) return;
    const stolen = removeTopBankCard(victim, suit);
    if (!stolen) return;
    room.pending = null;
    addLog(room, `⚔️ ${player.name} stiehlt ${stolen.value} ${stolen.suit} von ${victim.name}.`);
    placeCardInPlayArea(room, player, stolen, 'Sword');
    emitRoom(room.id);
  });

  socket.on('chooseMermaid', ({ cardId }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.pending?.type !== 'mermaidChoice' || room.pending.ownerId !== socket.id) return;
    const player = currentPlayer(room);
    const idx = room.playArea.findIndex(c => c.id === cardId);
    const mermaidIndex = room.playArea.findIndex(c => c.id === room.pending.options.find(o => o.id === cardId)?.id || false);
    if (idx === -1) return;
    const chosen = room.playArea[idx];
    room.pending = null;

    const sirenHolder = room.players.find(p => p.id !== player.id && p.trait?.id === 'siren');
    if (player.trait?.id === 'casanova') {
      const [card] = room.playArea.splice(idx, 1);
      bankCard(player, card);
      addLog(room, `💘 Casanova-Variante: ${player.name} bankt ${card.suit} statt den Mermaid-Effekt auszuführen.`);
      emitRoom(room.id);
      return;
    }
    if (sirenHolder) {
      const [card] = room.playArea.splice(idx, 1);
      bankCard(sirenHolder, card);
      addLog(room, `🎶 Siren: ${sirenHolder.name} bankt ${card.suit}, bevor der Mermaid-Effekt auslöst.`);
      emitRoom(room.id);
      return;
    }

    const [replayed] = room.playArea.splice(idx, 1);
    room.playArea.push(replayed);
    addLog(room, `🧜 ${player.name} spielt ${replayed.suit} durch Mermaid erneut.`);
    activateCard(room, player, replayed, 'Mermaid');
    emitRoom(room.id);
  });

  socket.on('choosePlunderer', ({ playerId }) => {
    const room = roomBySocket(socket.id);
    if (!room || room.pending?.type !== 'plundererChoice' || room.pending.ownerId !== socket.id) return;
    const player = currentPlayer(room);
    const bonusCount = room.pending.bonusCount;
    room.pending = null;
    plunderFromOpponent(room, player, playerId, bonusCount);
    addLog(room, `✅ ${player.name} bankt seine Play Area.`);
    if (!endGameIfNeeded(room)) room.turn = (room.turn + 1) % room.players.length;
    emitRoom(room.id);
  });

  socket.on('chat', ({ text }) => {
    const room = roomBySocket(socket.id);
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (!player || !text) return;
    room.chat.push({ name: player.name, text: String(text).slice(0, 180) });
    room.chat = room.chat.slice(-80);
    emitRoom(room.id);
  });

  socket.on('disconnect', () => {
    const room = roomBySocket(socket.id);
    if (!room) return;
    const player = room.players.find(p => p.id === socket.id);
    if (player) player.connected = false;
    addLog(room, `📴 ${player?.name || 'Ein Spieler'} hat die Verbindung verloren.`);
    emitRoom(room.id);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Server running on port ${PORT}`);
});