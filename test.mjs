import assert from 'node:assert';
import { create, apply, auto, handResult, trickResult, DECK, rank, STAKES, canCall } from './engine.js';
assert.equal(DECK.length, 27); assert.equal(new Set(DECK).size, 27);
assert.deepEqual([...DECK].sort((a, b) => rank(b) - rank(a)).slice(0, 4), ['4c', '7h', 'As', '7d']);
for (const [t, w] of [[[0], null], [[-1], null], [[0, 0], 0], [[0, 1], null], [[0, -1], 0], [[-1, 1], 1], [[-1, -1], null], [[-1, -1, 0], 0], [[-1, -1, -1], -1], [[0, 1, -1], 0], [[1, 0, -1], 1], [[1, 0, 0], 0]]) assert.equal(handResult(t), w, t + '');
const T = (...c) => trickResult(c.map((x, s) => ({ s, c: x.replace('*', ''), down: x.includes('*') })));
assert.deepEqual(T('3c', '3h', 'Qc', '2c'), { w: -1, lead: 0 });
assert.deepEqual(T('Qc', '3h', 'Kc', '3s'), { w: 1, lead: 1 });
assert.deepEqual(T('4c*', 'Qh', 'Kc', 'Js'), { w: 0, lead: 2 });
assert.deepEqual(T('Kc', 'Ah', 'As', '3s'), { w: 0, lead: 2 });
// mesa: valores do truco
let n = 0; const go = (s, a) => { const r = apply(s, a, 'x' + n++); assert(r, JSON.stringify(a)); return r; };
let s = create('a'); for (let i = 0; i < 4; i++) s = go(s, { t: 'sit', s: i, pid: 'p' + i, name: 'P' + i });
s = go(s, { t: 'start', pid: 'p0' }); const a = s.turn, b = (a + 1) % 4;
assert.equal(apply(s, { t: 'play', s: b, pid: 'p' + b, c: s.hands[b][0] }, 'z'), null, 'fora da vez');
assert.equal(apply(s, { t: 'play', s: a, pid: 'p' + b, c: s.hands[a][0] }, 'z'), null, 'lugar de outro');
assert.equal(apply(s, { t: 'play', s: a, pid: 'p' + a, c: s.hands[a][0], down: true }, 'z'), null, 'virada na 1a');
let c = go(s, { t: 'call', s: a, pid: 'p' + a });
assert.equal(apply(c, { t: 'play', s: a, pid: 'p' + a, c: s.hands[a][0] }, 'z'), null, 'joga com truco aberto');
assert.equal(go(c, { t: 'answer', s: b, pid: 'p' + b, r: 'run' }).score[a % 2], 2);
let r = go(c, { t: 'answer', s: b, pid: 'p' + b, r: 'raise' }); assert.equal(r.ask.val, 6);
assert.equal(go(r, { t: 'answer', s: a, pid: 'p' + a, r: 'run' }).score[b % 2], 4);
let y = go(r, { t: 'answer', s: a, pid: 'p' + a, r: 'yes' }); assert.equal(y.val, 6);
assert(canCall(y, a), 'quem aceitou pode aumentar'); y = go(c, { t: 'answer', s: b, pid: 'p' + b, r: 'yes' }); assert(!canCall(y, a), 'quem pediu não aumenta');
// partidas de robôs até o fim
const stat = { games: 0, hands: 0, ten: 0, iron: 0, tie: 0, run: 0, win: [0, 0], max: 0 };
for (let g = 0; g < 3000; g++) {
  let s = create('g' + g); s = apply(s, { t: 'stakes', i: g % 3 }, 'q');
  for (let i = 0; i < 4; i++) s = apply(s, { t: 'sit', s: i, pid: 'p' + i, name: 'x' }, 'i' + i);
  for (let i = 0; i < 4; i++) s = apply(s, { t: 'bot', s: i, pid: 'p0' }, 'b' + i);
  s = apply(s, { t: 'start', pid: 'p0' }, 'st'); let k = 0;
  while (s.phase !== 'over') {
    const m = auto(s); assert(m, 'travou ' + s.phase); const o = s; s = apply(s, m.a, 'a' + s.n.slice(-6) + k); assert(s, 'inválida ' + JSON.stringify(m.a));
    if (o.phase === 'end' && s.phase !== 'over') { stat.hands++; if (s.phase === 'ten') stat.ten++; if (s.iron) stat.iron++; }
    if (s.phase === 'end' && o.phase !== 'end') { if (s.last.w < 0) stat.tie++; if (s.last.why === 'run') stat.run++; assert(s.last.pts === 0 || STAKES[s.stakes].includes(s.last.pts)); }
    assert(++k < 3000, 'loop');
  }
  assert(Math.max(...s.score) === 12 && Math.min(...s.score) < 12); stat.win[s.score[0] === 12 ? 0 : 1]++; stat.games++; stat.max = Math.max(stat.max, JSON.stringify(s).length);
}
console.log('ok', stat);
