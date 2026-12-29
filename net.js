// Conexão entre os celulares: mini cliente MQTT sobre WebSocket, em dois servidores públicos ao mesmo tempo.
// Tudo vai cifrado com uma chave derivada do código da sala.
const URLS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const enc = new TextEncoder(), dec = new TextDecoder();
const str = s => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
function packet(head, ...parts) {
  const len = parts.reduce((n, p) => n + p.length, 0), h = [head];
  let x = len; do { let d = x % 128; x = Math.floor(x / 128); if (x) d |= 128; h.push(d); } while (x);
  const out = new Uint8Array(h.length + len); out.set(h); let o = h.length;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

class Broker {
  constructor(url, topic, onmsg, onup) { Object.assign(this, { url, topic, onmsg, onup, up: false, wait: 500 }); this.open(); }
  open() {
    clearTimeout(this.retry); this.buf = new Uint8Array(0); this.seen = Date.now();
    const ws = (this.ws = new WebSocket(this.url, 'mqtt')); ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(packet(0x10, str('MQTT'), [4, 2, 0, 60], str('tm' + Math.random().toString(36).slice(2, 14))));
    ws.onmessage = e => { if (ws === this.ws) { this.seen = Date.now(); this.read(new Uint8Array(e.data)); } };
    ws.onclose = () => { if (ws === this.ws) this.drop(); };
  }
  drop() {
    const old = this.ws; this.ws = null; try { old?.close(); } catch {}
    if (this.up) { this.up = false; this.onup(this); }
    if (this.dead) return;
    clearTimeout(this.retry); this.retry = setTimeout(() => this.open(), this.wait); this.wait = Math.min(this.wait * 1.7, 8000);
  }
  // Chamado a cada 5 s: derruba conexão muda em vez de esperar o sistema perceber.
  tick() {
    if (!this.ws) return;
    if (Date.now() - this.seen > 14000) return this.drop();
    if (this.up) this.send(packet(0xc0));
  }
  send(p) { if (this.ws?.readyState === 1) this.ws.send(p); }
  pub(sub, data, retain) { if (this.up) this.send(packet(0x30 | (retain ? 1 : 0), str(this.topic + sub), data)); }
  read(chunk) {
    let b = new Uint8Array(this.buf.length + chunk.length); b.set(this.buf); b.set(chunk, this.buf.length);
    for (;;) {
      let len = 0, mul = 1, i = 1, d;
      do { if (i >= b.length) { this.buf = b; return; } d = b[i++]; len += (d & 127) * mul; mul *= 128; } while (d & 128);
      if (b.length < i + len) { this.buf = b; return; }
      const body = b.slice(i, i + len), type = b[0] >> 4; b = b.slice(i + len);
      if (type === 2) { if (body[1]) return this.drop(); this.send(packet(0x82, [0, 1], str(this.topic + '/+'), [0])); }
      else if (type === 9) { this.up = true; this.wait = 500; this.onup(this); }
      else if (type === 3) { const n = (body[0] << 8) | body[1]; this.onmsg(dec.decode(body.slice(2, 2 + n)).split('/').pop(), body.slice(2 + n)); }
    }
  }
  close() { this.dead = true; clearTimeout(this.retry); this.drop(); }
}

export async function join(code, { onState, onPresence, onStatus }) {
  const raw = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('truco-mineiro-chave:' + code)));
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const id = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('truco-mineiro-sala:' + code)));
  const topic = 'truco-vazio/' + [...id.slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
  const seal = async o => { const iv = crypto.getRandomValues(new Uint8Array(12)); const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(JSON.stringify(o)))); const out = new Uint8Array(12 + c.length); out.set(iv); out.set(c, 12); return out; };
  const onmsg = async (sub, data) => {
    let o; try { o = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.slice(0, 12) }, key, data.slice(12)))); } catch { return; }
    sub === 's' ? onState(o) : onPresence(o);
  };
  const list = URLS.map(u => new Broker(u, topic, onmsg, () => onStatus(list.filter(b => b.up).length)));
  const timer = setInterval(() => list.forEach(b => b.tick()), 5000);
  const wake = () => { if (document.visibilityState === 'visible') for (const b of list) { b.wait = 500; if (!b.ws || Date.now() - b.seen > 7000) { b.ws && b.drop(); clearTimeout(b.retry); b.open(); } } };
  document.addEventListener('visibilitychange', wake); addEventListener('online', wake);
  return {
    state: async o => { const d = await seal(o); list.forEach(b => b.pub('/s', d, true)); },
    presence: async o => { const d = await seal(o); list.forEach(b => b.pub('/p', d, false)); },
    close() { clearInterval(timer); document.removeEventListener('visibilitychange', wake); removeEventListener('online', wake); list.forEach(b => b.close()); },
  };
}
