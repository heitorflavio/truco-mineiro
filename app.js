import * as G from './engine.js';
import { join } from './net.js';

const $ = s => document.querySelector(s), app = $('#app'), sheet = $('#sheet');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const rid = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('');
const load = k => { try { return JSON.parse(localStorage.getItem('truco:' + k)); } catch { return null; } };
const save = (k, v) => { try { localStorage.setItem('truco:' + k, JSON.stringify(v)); } catch {} };

const me = load('pid') || rid(10); save('pid', me);
let name = load('nome') || '', sound = load('som') ?? true;
let code = null, net = null, up = 0, st = null, sel = null, pending = null, echoed = null, sentAt = 0, sender = false;
let autoTimer, waited = false, seen = {}, prev = null, fixTimer;

// ---------- sincronização ----------
const seatOf = () => (st ? st.seats.findIndex(p => p && p.pid === me) : -1);
const online = p => p.bot || p.pid === me || Date.now() - (seen[p.pid] || 0) < 18000;

function adopt(next) {
  prev = st; st = next; if (prev?.hand !== st.hand) sel = null; save('sala:' + code, { at: Date.now(), st });
  clearTimeout(autoTimer);
  const a = G.auto(st);
  if (a) autoTimer = setTimeout(() => { const n = G.apply(st, a.a, 'a' + st.seed.toString(36)); if (n) { sender = false; adopt(n); } }, a.ms);
  feedback(); render();
}
function act(a, retry = 0) {
  const nonce = rid(8), n = st && G.apply(st, { pid: me, ...a }, nonce);
  if (!n) return false;
  pending = { a, nonce, retry, at: Date.now() }; sel = null; sender = true; adopt(n); push();
  return true;
}
function push() { sentAt = Date.now(); net?.state(st); }

function onState(o) {
  if (!o || !Array.isArray(o.seats) || !o.v) return;
  if (st && o.n === st.n) { echoed = o.n; clearTimeout(fixTimer); return; }
  if (!G.newer(o, st)) { if (st) fixSoon(); return; }
  echoed = o.n; sender = false; clearTimeout(fixTimer);
  const p = pending; adopt(o);
  // Alguém agiu no mesmo instante e a minha ação ficou de fora: tenta de novo se ainda valer.
  if (p && !o.h.includes(p.nonce) && Date.now() - p.at < 8000 && p.retry < 3) {
    if (act(p.a, p.retry + 1) || p.a.t !== 'sit' || st.phase !== 'lobby' || seatOf() >= 0) return;
    const s = st.seats.indexOf(null); if (s >= 0) act({ ...p.a, s }, p.retry + 1); // cadeira ocupada: senta em outra
  }
}
function onPresence(o) {
  if (!o || o.pid === me) return;
  const was = seen[o.pid]; seen[o.pid] = Date.now();
  if (st && (o.v < st.v || (o.v === st.v && o.n !== st.n && G.newer(st, o)))) fixSoon();
  if (st && o.v > st.v) hello();
  if (!was || Date.now() - was > 18000) render();
}
function fixSoon() { clearTimeout(fixTimer); fixTimer = setTimeout(push, 1300 + Math.random() * 900); }
const hello = () => net?.presence({ pid: me, v: st?.v || 0, n: st?.n || '' });

setInterval(() => {
  if (!net) return;
  hello();
  if (st && sender && echoed !== st.n && Date.now() - sentAt > 2500) push();
  const off = st?.seats.map(p => (p && !online(p) ? 1 : 0)).join('');
  if (off !== setInterval.off) { setInterval.off = off; render(); }
}, 4000);

async function enter(c, fresh) {
  leave(false); code = c; waited = false; history.replaceState(null, '', '#' + c);
  const old = load('sala:' + c);
  if (old && Date.now() - old.at < 3 * 864e5) st = old.st;
  if (fresh) { st = G.create(rid(8)); st = G.apply(st, { t: 'sit', s: 0, pid: me, name }, rid(8)); sender = true; }
  render();
  if (st) adopt(st);
  const j = await join(c, { onState, onPresence, onStatus: n => { const rise = n > up; up = n; if (rise) { hello(); if (st && sender) push(); } render(); } });
  if (code !== c) return j.close();
  net = j; hello(); if (st && sender) push();
  setTimeout(() => { waited = true; render(); }, 7000);
  wake();
}
function leave(show = true) {
  net?.close(); net = null; clearTimeout(autoTimer); clearTimeout(fixTimer);
  code = st = prev = pending = sel = echoed = null; up = 0; seen = {}; sender = false;
  if (show) { history.replaceState(null, '', location.pathname); render(); }
}
async function wake() { try { if (code) await navigator.wakeLock?.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { wake(); hello(); } });

// ---------- som e vibração ----------
let ac;
addEventListener('pointerdown', () => { try { ac ||= new AudioContext(); if (ac.state !== 'running') ac.resume(); } catch {} });
function beep(notes, type = 'triangle') {
  if (!sound || !ac || ac.state !== 'running') return;
  notes.forEach(([f, t, d]) => { const o = ac.createOscillator(), g = ac.createGain(), at = ac.currentTime + t; o.type = type; o.frequency.value = f; g.gain.setValueAtTime(.16, at); g.gain.exponentialRampToValueAtTime(.001, at + d); o.connect(g).connect(ac.destination); o.start(at); o.stop(at + d); });
}
const myMove = s => { const i = s ? s.seats.findIndex(p => p && p.pid === me) : -1; if (i < 0 || s.seats[i].bot) return false; return s.phase === 'ten' ? s.ten === i % 2 : s.phase === 'play' && (s.ask ? s.ask.team !== i % 2 : s.turn === i); };
function feedback() {
  if (!prev || prev === st) return;
  if (st.ask && st.ask.val !== prev.ask?.val) { beep([[196, 0, .18], [196, .16, .18], [392, .32, .5]], 'sawtooth'); navigator.vibrate?.([120, 60, 240]); }
  else if (st.phase === 'over' && prev.phase !== 'over') beep([[523, 0, .2], [659, .18, .2], [784, .36, .5]]);
  else if (myMove(st) && !myMove(prev)) { beep([[660, 0, .14], [880, .12, .2]]); navigator.vibrate?.(60); }
  else if (st.table?.length > (prev.table?.length || 0)) beep([[150, 0, .09]], 'square');
}

// ---------- telas ----------
const SUIT = { c: '♣\ufe0e', h: '♥\ufe0e', s: '♠\ufe0e', d: '♦\ufe0e' }, SUITN = { c: 'paus', h: 'copas', s: 'espadas', d: 'ouros' };
const face = (c, cls = '', attr = '', tag = 'div', nick = true) => `<${tag} class="card ${'hd'.includes(c[1]) ? 'r' : ''} ${cls}" ${attr} aria-label="${c[0]} de ${SUITN[c[1]]}"><b>${c[0]}</b><i>${SUIT[c[1]]}</i>${nick && G.NICK[c] ? `<small>${G.NICK[c]}</small>` : ''}</${tag}>`;
const back = (cls = '', attr = '', tag = 'div') => `<${tag} class="card back ${cls}" ${attr} aria-label="carta virada"></${tag}>`;
const btn = (a, label, cls = '', extra = '') => `<button data-a="${a}" class="${cls}" ${extra}>${label}</button>`;
const link = () => location.href.split('#')[0] + '#' + code;

function home() {
  const c = location.hash.slice(1).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return `<div class="home" style="display:contents"><div class="cloth"><div class="fan">${['7d', 'As', '7h', '4c'].map((x, i) => face(x, '', `style="--a:${i * 9 - 13}deg;--y:${[10, 0, 0, 10][i]}%"`)).join('')}</div></div>
  <div class="pane"><h1>Truco Mineiro</h1><p>Baralho vazio, quatro na mesa, até 12 pontos.</p>
  <input id="nome" maxlength="14" placeholder="Seu nome" aria-label="Seu nome" autocomplete="off" value="${esc(name)}">
  ${c ? btn('join', 'Entrar na sala ' + c, 'sun', `data-c="${c}"`) + btn('nolink', 'Usar outra sala', 'ghost') : btn('create', 'Criar sala', 'sun') + `<div class="row"><input id="codigo" class="code" maxlength="6" placeholder="Código" aria-label="Código da sala" autocomplete="off" autocapitalize="characters">${btn('joincode', 'Entrar', 'fit')}</div>`}</div></div>`;
}
function tally() {
  const t = Object.values(st.tally).sort((a, b) => b.w - a.w || a.l - b.l);
  return t.length ? `<ul class="tally">${t.map(p => `<li><b>${esc(p.name)}</b><span>${p.w} ${p.w === 1 ? 'vitória' : 'vitórias'}, ${p.l} ${p.l === 1 ? 'derrota' : 'derrotas'}</span></li>`).join('')}</ul>` : '';
}
function lobby() {
  const mine = seatOf(), full = st.seats.every(Boolean);
  const seat = i => {
    const p = st.seats[i];
    if (!p) return `<div class="seat"><div class="row">${btn('sit', mine < 0 ? 'Sentar' : 'Vir pra cá', 'sun', `data-s="${i}"`)}${mine < 0 ? '' : btn('bot', 'Robô', '', `data-s="${i}"`)}</div></div>`;
    return `<div class="seat ${i === mine ? 'me' : ''}"><b>${esc(p.name)}</b>${i === mine ? 'você' : p.bot || !online(p) ? btn('clear', p.bot ? 'Tirar robô' : 'Sem sinal. Tirar', '', `data-s="${i}"`) : 'pronto'}</div>`;
  };
  return `<div class="lobby"><header><div>Sala<div class="slab">${code}</div></div>${btn('share', 'Chamar a turma', 'sun')}</header>
  <div class="cloth seats"><h2>Dupla 1</h2><h2>Dupla 2</h2>${[0, 1, 2, 3].map(seat).join('')}</div>
  <div class="pane">${btn('start', full ? 'Começar' : 'Faltam ' + st.seats.filter(p => !p).length + ' na mesa', 'sun', full && mine >= 0 ? '' : 'disabled')}
  <p>Quanto vale cada pedido (mão, truco, seis, nove, doze)</p>
  <div class="seg">${G.STAKES.map((s, i) => btn('stakes', s.join(' · '), '', `data-i="${i}" aria-pressed="${i === st.stakes}"`)).join('')}</div>
  ${tally()}${btn('rules', 'Ver ordem das cartas e regras', 'ghost')}${btn('exit', 'Sair da sala', 'ghost')}</div></div>`;
}
function table() {
  const mine = seatOf(), base = mine < 0 ? 0 : mine, us = base % 2, rel = s => (s - base + 4) % 4, bot = mine >= 0 && st.seats[mine].bot;
  const tr = st.phase === 'trick' ? G.trickResult(st.table) : null, live = ['play', 'trick', 'ten'].includes(st.phase), acting = myMove(st);
  const who = [0, 1, 2, 3].map(s => {
    const p = st.seats[s], q = rel(s), t = (st.phase === 'play' && !st.ask && st.turn === s) || (st.ask && st.phase === 'play' && s % 2 !== st.ask.team) || (st.phase === 'ten' && s % 2 === st.ten);
    const partner = q === 2 && mine >= 0 && st.phase === 'ten' && st.ten === us;
    const cards = q === 0 && mine >= 0 ? '' : `<div class="hand">${st.hands[s].map(c => (partner ? face(c, '', 'style="--ch:46px"') : back('mini'))).join('')}</div>`;
    return `<div class="who p${q} ${t ? 'turn' : ''} ${online(p) ? '' : 'off'}">${q === 0 ? '' : cards}<div class="name">${esc(q === 0 && mine >= 0 ? 'Você' : p.name)}</div>${!online(p) ? '<em>sem sinal</em>' : p.bot && !p.pid.startsWith('bot') ? '<em>robô jogando</em>' : st.dealer === s ? '<em>pé</em>' : ''}${q === 0 ? cards : ''}</div>`;
  }).join('');
  const isNew = p => prev?.hand !== st.hand || !prev?.table?.some(x => x.c === p.c);
  const mid = st.table.map(p => { const cls = `q${rel(p.s)} ${isNew(p) ? 'in' : ''} ${tr ? (tr.w >= 0 && p.s === tr.lead ? 'win' : tr.w >= 0 ? 'lose' : '') : ''}`; return p.down ? back(cls) : face(p.c, cls); }).join('');
  const dots = [0, 1, 2].map(i => { const w = st.tricks[i]; return w === undefined ? '<span></span>' : w < 0 ? '<span class="tie" title="cangou">=</span>' : w === us ? '<span class="us" title="nossa">✓</span>' : '<span class="them" title="deles">✕</span>'; }).join('');
  const say = st.say ? `<div class="say s${rel(st.say.s)} ${st.ask ? 'big' : ''}">${esc(st.say.t)}</div>` : '';
  const L = mine < 0 ? ['Dupla 1', 'Dupla 2'] : ['Nós', 'Eles'];
  let banner = '';
  if (st.phase === 'end') {
    const { w, pts, why } = st.last, won = w === us;
    banner = `<div class="banner"><div class="slab">${w < 0 ? 'Cangou tudo!' : `${L[won ? 0 : 1]} +${pts}`}</div><p>${w < 0 ? 'Ninguém marca nesta mão.' : why === 'run' ? (won ? 'Correram do pedido.' : mine < 0 ? 'A outra dupla correu.' : 'A sua dupla correu.') : why === 'ten' ? 'A mão de dez foi recusada.' : won ? 'Levou a mão.' : 'Levaram a mão.'}</p></div>`;
  }
  if (st.phase === 'over') {
    const won = st.score[us] >= 12;
    banner = `<div class="banner"><div class="slab">${mine < 0 ? L[won ? 0 : 1] + ' venceu!' : won ? 'Vitória nossa!' : 'Perdemos essa'}</div><p>${st.score[us]} a ${st.score[1 - us]}</p>${tally()}${mine >= 0 ? btn('again', 'Revanche', 'sun') + btn('lobby', 'Trocar as duplas') : ''}</div>`;
  }
  const hand = mine < 0 ? '' : st.hands[mine].map((c, i) => (st.iron ? back('', `data-a="pick" data-c="${c}" aria-pressed="${sel === c}"`, 'button') : face(c, '', `data-a="pick" data-c="${c}" aria-pressed="${sel === c}"`, 'button'))).join('');
  let bar = '';
  if (mine < 0) {
    const free = st.seats.findIndex(p => p.bot);
    bar = free >= 0 ? `<p>Você está assistindo.</p>${btn('sit', `Jogar no lugar de ${esc(st.seats[free].name)}`, 'sun', `data-s="${free}"`)}` : '<p>Mesa cheia, você está assistindo.</p>';
  } else if (bot) bar = `<p>O robô está jogando por você.</p>${btn('sit', 'Voltar a jogar', 'sun', `data-s="${mine}"`)}`;
  else if (st.phase === 'ten') bar = acting ? `<p>Mão de dez. Se jogarem, vale 4. Se correrem, eles ganham 2.</p><div class="row">${btn('tenno', 'Correr')}${btn('tenyes', 'Jogar', 'sun')}</div>` : '<p>Mão de dez deles. Estão decidindo se jogam.</p>';
  else if (st.ask && acting) { const nx = G.canRaise(st, mine) && G.nextVal(st, st.ask.val); bar = `<p><b>${esc(st.seats[st.ask.by].name)}</b> pediu ${G.callName(st, st.ask.val)} A mão passa a valer ${st.ask.val}. Se correr, perde ${st.val}.</p><div class="row">${btn('run', 'Correr')}${nx ? btn('raise', G.callName(st, nx), 'red') : ''}${btn('yes', 'Aceitar', 'sun')}</div>`; }
  else if (st.ask) bar = '<p>Pedido feito. Esperando a resposta deles.</p>';
  else if (acting) {
    const nx = G.canCall(st, mine) ? G.nextVal(st, st.val) : null;
    bar = `<p>${st.iron ? 'Mão de ferro: jogue sem ver as cartas.' : sel ? 'Toque de novo na carta para jogar.' : 'Sua vez. Escolha uma carta.'}</p><div class="row">${nx ? btn('call', G.callName(st, nx), 'red') : ''}${G.canCover(st) ? btn('cover', 'Virada', '', sel ? '' : 'disabled') : ''}${btn('play', 'Jogar', 'sun', sel ? '' : 'disabled')}</div>`;
  } else if (st.phase === 'play') bar = `<p>Vez de ${esc(st.seats[st.turn].name)}.</p>`;
  const gone = mine >= 0 && !bot && st.phase !== 'over' ? st.seats.findIndex(p => !online(p)) : -1;
  return `<div class="top"><div class="pts"><span>${L[0]}</span><span class="slab">${st.score[us]}</span></div><div class="val">${live ? `vale<span class="slab">${st.val}</span>` : 'até<span class="slab">12</span>'}</div><div class="pts them"><span class="slab">${st.score[1 - us]}</span><span>${L[1]}</span></div>${btn('menu', '⋯', '', 'aria-label="Menu"')}</div>
  ${gone >= 0 ? `<div class="ask">${esc(st.seats[gone].name)} está sem sinal. ${btn('bot', 'Pôr robô no lugar', '', `data-s="${gone}"`)}</div>` : ''}
  <div class="table cloth">${who}<div class="mid">${mid}</div>${say}${banner}<div class="dots" style="position:absolute;left:10px;top:8px">${dots}</div></div>
  ${mine < 0 ? '' : `<div class="mine ${acting ? '' : 'wait'}">${hand}</div>`}<div class="bar">${bar}</div>`;
}
// Só mexe na tela se algo mudou, e nunca com o dedo encostado: redesenhar no meio do toque perde o clique.
let shown = '', pressing = false, late = false;
const paint = h => { if (h !== shown) app.innerHTML = shown = h; };
addEventListener('pointerdown', () => { pressing = true; }, true);
for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => setTimeout(() => { pressing = false; if (late) render(); }, 30), true);
function render() {
  if (pressing) { late = true; return; }
  late = false;
  if (!code) { paint(home()); return; }
  const scroll = $('.lobby')?.scrollTop || 0;
  const bad = net && !up ? '<div class="net">Sem conexão. Reconectando…</div>' : '';
  if (!st) paint(bad + `<div class="pane" style="margin:auto 0"><h1>Sala ${code}</h1><p>${waited && up ? 'Não achei essa sala. Confira o código com quem criou.' : 'Procurando a mesa…'}</p>${waited && up ? btn('fresh', 'Criar sala com este código', 'sun') : ''}${btn('exit', 'Voltar', 'ghost')}</div>`);
  else paint(bad + (st.phase === 'lobby' ? lobby() : table()));
  if (scroll && $('.lobby')) $('.lobby').scrollTop = scroll;
  prev = st;
}
let toastT; const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2400); };
const open = h => { sheet.innerHTML = `<div role="dialog" aria-modal="true">${h}${btn('close', 'Fechar')}</div>`; sheet.hidden = false; };
const rules = () => open(`<h2>Da mais forte para a mais fraca</h2><div class="order">${['4c', '7h', 'As', '7d', '3s', '2s', 'Ah', 'Ks', 'Js', 'Qs'].map(c => face(c)).join('')}</div>
  <p>Fora as quatro manilhas, o naipe não importa. O baralho tem 27 cartas.</p>
  <p><b>Valores:</b> ${(st ? G.STAKES[st.stakes] : G.STAKES[0]).join(', ')}. Só pede quem está na vez, e a mesma dupla não pede duas vezes seguidas.</p>
  <p><b>Cangou:</b> a primeira empatada é decidida na próxima. Empate depois disso dá a mão para quem fez a primeira. Três empates, ninguém marca.</p>
  <p><b>Carta virada:</b> vale da segunda vaza em diante e nunca ganha.</p>
  <p><b>Mão de dez:</b> a dupla vê as cartas do parceiro e decide se joga valendo 4 ou corre e entrega 2. Não tem truco.</p>
  <p><b>Mão de ferro:</b> 10 a 10, todo mundo joga sem ver as cartas.</p>`);

// ---------- ações ----------
const needName = () => { name = $('#nome').value.trim().slice(0, 14); if (!name) { toast('Escreva seu nome primeiro'); $('#nome').focus(); return true; } save('nome', name); };
function play(down) { const s = seatOf(); if (sel) act({ t: 'play', s, c: sel, down, k: G.ctx(st) }); }
const answer = r => act({ t: 'answer', s: seatOf(), r, k: G.ctx(st) });
const A = {
  create: () => needName() || enter(rid(5), true),
  join: d => needName() || enter(d.c),
  joincode: () => { const c = $('#codigo').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length < 4) return toast('Digite o código da sala'); needName() || enter(c); },
  nolink: () => { history.replaceState(null, '', location.pathname); render(); },
  fresh: () => enter(code, true),
  exit: () => { const s = seatOf(); if (s >= 0) act({ t: st.phase === 'lobby' ? 'clear' : 'bot', s }); sheet.hidden = true; setTimeout(leave, 250); },
  sit: d => act({ t: 'sit', s: +d.s, name }), bot: d => act({ t: 'bot', s: +d.s }), clear: d => act({ t: 'clear', s: +d.s }),
  stakes: d => act({ t: 'stakes', i: +d.i }), start: () => act({ t: 'start' }), again: () => act({ t: 'again' }), lobby: () => { sheet.hidden = true; act({ t: 'lobby' }); },
  share: async () => { const u = link(); try { if (navigator.share) return await navigator.share({ title: 'Truco Mineiro', text: `Bora truco! Sala ${code}`, url: u }); } catch (e) { if (e.name === 'AbortError') return; } try { await navigator.clipboard.writeText(u); toast('Link copiado'); } catch { open(`<h2>Mande este link</h2><p style="user-select:text;-webkit-user-select:text;overflow-wrap:anywhere">${esc(u)}</p>`); } },
  pick: d => { if (!myMove(st) || st.ask || st.phase !== 'play') return; if (sel === d.c) return play(false); sel = d.c; render(); },
  play: () => play(false), cover: () => play(true),
  call: () => act({ t: 'call', s: seatOf(), k: G.ctx(st) }), run: () => answer('run'), yes: () => answer('yes'), raise: () => answer('raise'),
  tenyes: () => act({ t: 'ten', s: seatOf(), yes: true, k: G.ctx(st) }), tenno: () => act({ t: 'ten', s: seatOf(), yes: false, k: G.ctx(st) }),
  rules, close: () => { sheet.hidden = true; },
  sound: () => { sound = !sound; save('som', sound); A.menu(); },
  endgame: () => open(`<h2>Encerrar a partida?</h2><p>O placar atual se perde para todos. As vitórias já contadas ficam.</p>${btn('lobby', 'Encerrar e trocar duplas', 'red')}`),
  menu: () => { const s = seatOf(), on = s >= 0 && !st.seats[s].bot; open(`<h2>Sala ${code}</h2>${tally()}${btn('rules', 'Ordem das cartas e regras')}${btn('share', 'Mandar o link da sala')}${btn('sound', sound ? 'Desligar o som' : 'Ligar o som')}${on ? btn('nap', 'Deixar o robô jogar por mim') : ''}${s >= 0 ? btn('endgame', 'Encerrar a partida') : ''}${btn('exit', 'Sair da sala')}`); },
  nap: () => { sheet.hidden = true; act({ t: 'bot', s: seatOf() }); },
};
document.addEventListener('click', e => { if (e.target === sheet) { sheet.hidden = true; return; } const b = e.target.closest('[data-a]'); if (b && !b.disabled) A[b.dataset.a](b.dataset); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') sheet.hidden = true; if (e.key === 'Enter' && e.target.id === 'codigo') A.joincode(); });
addEventListener('hashchange', () => { const c = location.hash.slice(1).toUpperCase(); if (c && c !== code) { leave(false); render(); } });

const first = location.hash.slice(1).toUpperCase();
if (first && name && load('sala:' + first)) enter(first); else render();
