// Regras do truco mineiro com baralho vazio. Funções puras: apply(estado, ação, nonce) -> novo estado ou null.
const RANK = { Q: 1, J: 2, K: 3, A: 4, 2: 5, 3: 6 };
const MANILHA = { '7d': 7, As: 8, '7h': 9, '4c': 10 };
export const NICK = { '4c': 'Zap', '7h': 'Copas', As: 'Espadilha', '7d': 'Ouros' };
export const STAKES = [[2, 4, 6, 10, 12], [2, 4, 6, 8, 12], [2, 4, 8, 10, 12]];
export const CALLS = ['', 'Truco!', 'Seis!', 'Nove!', 'Doze!'];
export const DECK = [];
for (const r of ['Q', 'J', 'K', 'A', '2', '3']) for (const s of 'chsd') DECK.push(r + s);
DECK.push('4c', '7h', '7d');
export const rank = c => MANILHA[c] || RANK[c[0]];
export const team = s => s % 2;

const hash = str => { let h = 2166136261; for (const ch of String(str)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822507); return (h ^ (h >>> 13)) >>> 0; };
const rng = seed => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export function create(nonce) {
  return { v: 1, n: nonce, h: [nonce], seed: hash(nonce), phase: 'lobby', seats: [null, null, null, null], stakes: 0, score: [0, 0], tally: {}, hand: 0, dealer: 0 };
}

export const nextVal = (st, val) => STAKES[st.stakes][STAKES[st.stakes].indexOf(val) + 1] || null;
export const callName = (st, val) => CALLS[STAKES[st.stakes].indexOf(val)];
// Identifica o momento da jogada, para uma ação atrasada não valer em outra vaza.
export const ctx = st => [st.hand, st.phase, st.tricks?.length, st.table?.length, st.ask?.val].join(':');

export function canCall(st, s) {
  return st.phase === 'play' && !st.ask && st.turn === s && !st.score.some(p => p >= 10) && st.raiser !== team(s) &&
    !!nextVal(st, st.val) && st.score[team(s)] + st.val < 12;
}
export function canRaise(st, s) {
  return !!st.ask && team(s) !== st.ask.team && !!nextVal(st, st.ask.val) && st.score[team(s)] + st.ask.val < 12;
}
export const canCover = st => st.phase === 'play' && st.tricks.length > 0 && !st.iron;

// Vaza: time vencedor (-1 se cangou) e quem sai na próxima.
export function trickResult(table) {
  const up = table.filter(p => !p.down);
  if (!up.length) return { w: -1, lead: table[0].s };
  const max = Math.max(...up.map(p => rank(p.c))), best = up.filter(p => rank(p.c) === max);
  const tie = best.some(p => team(p.s) !== team(best[0].s));
  return { w: tie ? -1 : team(best[0].s), lead: best[0].s };
}
// Mão: time vencedor, -1 se tudo cangou, null se ainda não acabou.
export function handResult(t) {
  for (const x of [0, 1]) if (t.filter(w => w === x).length === 2) return x;
  if (t.includes(-1)) { const f = t.find(w => w >= 0); if (f !== undefined && t.length > 1) return f; }
  return t.length === 3 ? -1 : null;
}

function deal(st) {
  const r = rng(hash(st.seed + ':' + st.hand)), d = [...DECK];
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; }
  const ten = st.score.map(p => p >= 10);
  Object.assign(st, {
    hand: st.hand + 1, dealer: (st.dealer + 1) % 4, hands: [0, 1, 2, 3].map(i => d.slice(i * 3, i * 3 + 3)),
    table: [], tricks: [], val: 2, raiser: null, ask: null, last: null, say: null, iron: ten[0] && ten[1], ten: null, phase: 'play',
  });
  st.turn = (st.dealer + 1) % 4;
  if (ten[0] !== ten[1]) { st.phase = 'ten'; st.ten = ten[0] ? 0 : 1; }
}
function finish(st, w, pts, why) {
  if (w >= 0) st.score[w] = Math.min(12, st.score[w] + pts);
  st.phase = 'end'; st.ask = null; st.last = { w, pts: w < 0 ? 0 : pts, why };
}

const ownsSeat = (st, a) => { const p = st.seats[a.s]; return p && (a.bot ? p.bot : !p.bot && p.pid === a.pid); };

export function apply(old, a, nonce) {
  const st = structuredClone(old), seated = st.seats.some(p => p && p.pid === a.pid);
  if (a.k && a.k !== ctx(st)) return null;
  switch (a.t) {
    case 'sit': {
      const p = st.seats[a.s];
      if (st.phase === 'lobby') {
        if (p && !p.bot) return null;
        st.seats = st.seats.map(q => (q && q.pid === a.pid ? null : q));
      } else if (!p?.bot || st.seats.some((q, i) => i !== a.s && q && q.pid === a.pid)) return null;
      st.seats[a.s] = { pid: a.pid, name: a.name, bot: false };
      break;
    }
    case 'bot': {
      const p = st.seats[a.s];
      if (!seated || p?.bot) return null;
      if (!p && st.phase !== 'lobby') return null;
      st.seats[a.s] = p ? { ...p, bot: true } : { pid: 'bot' + a.s, name: ['Robô Zé', 'Robô Tião', 'Robô Nena', 'Robô Bia'][a.s], bot: true };
      break;
    }
    case 'clear':
      if (st.phase !== 'lobby' || !st.seats[a.s]) return null;
      st.seats[a.s] = null; break;
    case 'stakes':
      if (st.phase !== 'lobby' || !STAKES[a.i]) return null;
      st.stakes = a.i; break;
    case 'start': case 'again':
      if (st.phase !== (a.t === 'start' ? 'lobby' : 'over') || st.seats.some(p => !p) || !seated) return null;
      st.score = [0, 0]; if (a.t === 'start') st.dealer = Math.floor(rng(st.seed)() * 4);
      deal(st); break;
    case 'lobby':
      if (st.phase === 'lobby' || !seated) return null;
      st.phase = 'lobby'; st.score = [0, 0]; st.ask = null; st.seats = st.seats.map(p => (p?.pid.startsWith('bot') ? null : p)); break;
    case 'play': {
      if (st.phase !== 'play' || st.ask || st.turn !== a.s || !ownsSeat(st, a)) return null;
      const i = st.hands[a.s].indexOf(a.c);
      if (i < 0 || (a.down && !canCover(st))) return null;
      st.hands[a.s].splice(i, 1);
      st.table.push({ s: a.s, c: a.c, down: !!a.down }); st.say = null;
      if (st.table.length === 4) st.phase = 'trick'; else st.turn = (a.s + 1) % 4;
      break;
    }
    case 'call':
      if (!ownsSeat(st, a) || !canCall(st, a.s)) return null;
      st.ask = { team: team(a.s), by: a.s, val: nextVal(st, st.val) }; st.say = { s: a.s, t: callName(st, st.ask.val) }; break;
    case 'answer': {
      if (!st.ask || !ownsSeat(st, a) || team(a.s) === st.ask.team) return null;
      if (a.r === 'run') { st.say = { s: a.s, t: 'Corri' }; finish(st, st.ask.team, st.val, 'run'); }
      else if (a.r === 'yes') { st.val = st.ask.val; st.raiser = st.ask.team; st.ask = null; st.say = { s: a.s, t: 'Desce!' }; }
      else if (a.r === 'raise' && canRaise(st, a.s)) {
        st.val = st.ask.val; st.raiser = st.ask.team;
        st.ask = { team: team(a.s), by: a.s, val: nextVal(st, st.val) }; st.say = { s: a.s, t: callName(st, st.ask.val) };
      } else return null;
      break;
    }
    case 'ten':
      if (st.phase !== 'ten' || team(a.s) !== st.ten || !ownsSeat(st, a)) return null;
      if (a.yes) { st.phase = 'play'; st.val = 4; } else finish(st, 1 - st.ten, 2, 'ten');
      break;
    case 'sweep': { // automática: recolhe a vaza
      if (st.phase !== 'trick') return null;
      const r = trickResult(st.table); st.tricks.push(r.w); st.table = []; st.turn = r.lead; st.phase = 'play';
      const w = handResult(st.tricks); if (w !== null) finish(st, w, st.val, w < 0 ? 'tie' : 'win');
      break;
    }
    case 'next': // automática: próxima mão ou fim de jogo
      if (st.phase !== 'end') return null;
      if (Math.max(...st.score) < 12) { deal(st); break; }
      st.phase = 'over';
      st.seats.forEach((p, i) => {
        if (p.pid.startsWith('bot')) return;
        const t = (st.tally[p.pid] ||= { w: 0, l: 0 }); t.name = p.name; st.score[team(i)] >= 12 ? t.w++ : t.l++;
      });
      break;
    default: return null;
  }
  st.v++; st.n = nonce; st.h = [...st.h, nonce].slice(-20); st.seed = hash(st.seed + nonce);
  return st;
}

// Estados mais novos ganham; no empate de versão, todos escolhem o mesmo.
export const newer = (a, b) => !b || a.v > b.v || (a.v === b.v && a.n < b.n);

// ---- robôs: decisão determinística, então todos os celulares calculam a mesma jogada ----
const WEIGHT = [0, .03, .05, .1, .18, .3, .45, .72, .82, .92, 1];
function force(st, s) {
  let f = st.hands[s].reduce((x, c) => x + WEIGHT[rank(c)], 0);
  if (st.tricks[0] === team(s)) f += .5; else if (st.tricks[0] === 1 - team(s)) f -= .25; else if (st.tricks[0] === -1) f += .2;
  if (st.table.length) { const r = trickResult(st.table); if (r.w === team(s)) f += .3; else if (r.w >= 0) f -= .15; }
  return f;
}
function botPlay(st, s, r) {
  const hand = [...st.hands[s]].sort((a, b) => rank(a) - rank(b));
  if (st.iron) return { t: 'play', c: st.hands[s][0] };
  const f = force(st, s);
  if (canCall(st, s) && ((f > 1.35 && r() < .6) || r() < .04)) return { t: 'call' };
  const low = hand[0], high = hand.at(-1);
  if (!st.table.length) return { t: 'play', c: st.tricks.length || r() < .5 ? high : hand[Math.min(1, hand.length - 1)] };
  const cur = trickResult(st.table), max = Math.max(0, ...st.table.filter(p => !p.down).map(p => rank(p.c)));
  if (cur.w === team(s) && (st.table.length === 3 || max >= 6)) return { t: 'play', c: low };
  const beat = hand.find(c => rank(c) > max);
  if (beat) return { t: 'play', c: beat };
  const tie = hand.find(c => rank(c) === max);
  return { t: 'play', c: tie && st.tricks[0] !== 1 - team(s) ? tie : low };
}
export function auto(st) {
  if (st.phase === 'trick') return { a: { t: 'sweep' }, ms: 1700 };
  if (st.phase === 'end') return { a: { t: 'next' }, ms: 3600 };
  const r = rng(st.seed), bots = t => [t, t + 2].every(s => st.seats[s].bot);
  if (st.phase === 'ten' && bots(st.ten)) return { a: { t: 'ten', s: st.ten, bot: true, yes: Math.max(force(st, st.ten), force(st, st.ten + 2)) > .7 }, ms: 2000 };
  if (st.phase !== 'play') return null;
  if (st.ask) {
    const t = 1 - st.ask.team; if (!bots(t)) return null;
    const s = force(st, t) >= force(st, t + 2) ? t : t + 2, f = force(st, s) + r() * .3;
    return { a: { t: 'answer', s, bot: true, r: f > 1.7 && canRaise(st, s) ? 'raise' : f > .8 ? 'yes' : 'run' }, ms: 2200 };
  }
  if (st.seats[st.turn].bot) return { a: { ...botPlay(st, st.turn, r), s: st.turn, bot: true }, ms: 1300 };
  return null;
}
