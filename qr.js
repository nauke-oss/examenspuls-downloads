// Kleiner QR-Code-Erzeuger (ISO/IEC 18004): Byte-Modus, Fehlerkorrektur-Stufe M, Versionen 1–13 (bis 331 Bytes).
// Reicht für GiroCode/EPC-QR (höchstens 331 Bytes, Stufe M vorgeschrieben). Eigene Umsetzung, kein fremder Baustein.
// qrMatrix(text) → Array von Zeilen mit true (dunkel) / false; qrSvg(text) → SVG-Text mit Ruhezone.

// Versionen bei Stufe M: [Fehlerkorrektur-Bytes je Block, [Anzahl, Datenbytes], [Anzahl, Datenbytes]?]
const ECC_M = [null,
  [10, [1, 16]], [16, [1, 28]], [26, [1, 44]], [18, [2, 32]], [24, [2, 43]], [16, [4, 27]], [18, [4, 31]],
  [22, [2, 38], [2, 39]], [22, [3, 36], [2, 37]], [26, [4, 43], [1, 44]], [30, [1, 50], [4, 51]],
  [22, [6, 36], [2, 37]], [22, [8, 37], [1, 38]]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62]];
const REMAINDER = [0, 0, 7, 7, 7, 7, 7, 0, 0, 0, 0, 0, 0, 0];

// ---------- Galois-Feld GF(256), Polynom 0x11D ----------
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
function rsGenerator(n) {
  let g = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(g.length + 1).fill(0);
    for (let j = 0; j < g.length; j++) { next[j] ^= g[j]; next[j + 1] ^= mul(g[j], EXP[i]); }
    g = next;
  }
  return g;
}
function rsRemainder(data, n) {
  const g = rsGenerator(n), res = new Array(n).fill(0);
  for (const b of data) {
    const f = b ^ res.shift(); res.push(0);
    for (let j = 0; j < n; j++) res[j] ^= mul(g[j + 1], f);
  }
  return res;
}

// ---------- Daten → Codewörter ----------
const utf8 = s => [...new TextEncoder().encode(String(s))];
function dataCapacity(v) { const e = ECC_M[v]; return e.slice(1).reduce((a, [n, d]) => a + n * d, 0); }
function codewords(bytes) {
  let v = 1;
  for (; v <= 13; v++) if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= dataCapacity(v) * 8) break;
  if (v > 13) throw new Error('QR-Code: Text zu lang');
  const cap = dataCapacity(v) * 8, bits = [];
  const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4); put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, cap - bits.length));
  while (bits.length % 8) bits.push(0);
  for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  // In Blöcke teilen, Fehlerkorrektur anhängen, verschränken
  const [ec, ...groups] = ECC_M[v];
  const blocks = [];
  let p = 0;
  for (const [n, d] of groups) for (let k = 0; k < n; k++) { const blk = data.slice(p, p + d); p += d; blocks.push({ d: blk, e: rsRemainder(blk, ec) }); }
  const out = [];
  const maxD = Math.max(...blocks.map(b => b.d.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.d.length) out.push(b.d[i]);
  for (let i = 0; i < ec; i++) for (const b of blocks) out.push(b.e[i]);
  return { v, out };
}

// ---------- Matrix ----------
function bch(value, poly, bitsOfPoly) {
  let v = value << (bitsOfPoly - 1);
  const top = 31 - Math.clz32(poly);
  while (31 - Math.clz32(v) >= top && v) v ^= poly << ((31 - Math.clz32(v)) - top);
  return v;
}
const MASKS = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function build(v, cw, mask) {
  const n = 17 + 4 * v;
  const m = Array.from({ length: n }, () => new Array(n).fill(false));
  const fixed = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = (r, c, on) => { m[r][c] = on; fixed[r][c] = true; };
  // Suchmuster mit Trennlinie
  for (const [R, C] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
      const rr = R + r, cc = C + c;
      if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
      const on = r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
      set(rr, cc, on);
    }
  }
  // Taktlinien
  for (let i = 8; i < n - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  // Ausrichtungsmuster
  const al = ALIGN[v];
  for (const r of al) for (const c of al) {
    if ((r === 6 && c === 6) || (r === 6 && c === al[al.length - 1]) || (r === al[al.length - 1] && c === 6)) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  // Formatinformation (Stufe M = 00) + dunkles Modul
  const fmt = (((0b00 << 3) | mask) << 10 | bch((0b00 << 3) | mask, 0x537, 11)) ^ 0x5412;
  const fb = i => ((fmt >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) set(i, 8, fb(i));
  set(7, 8, fb(6)); set(8, 8, fb(7)); set(8, 7, fb(8));
  for (let i = 9; i < 15; i++) set(8, 14 - i, fb(i));
  for (let i = 0; i < 8; i++) set(8, n - 1 - i, fb(i));
  for (let i = 8; i < 15; i++) set(n - 15 + i, 8, fb(i));
  set(n - 8, 8, true);
  // Versionsinformation ab Version 7
  if (v >= 7) {
    const vi = (v << 12) | bch(v, 0x1f25, 13);
    for (let i = 0; i < 18; i++) {
      const on = ((vi >>> i) & 1) === 1, a = n - 11 + (i % 3), b = Math.floor(i / 3);
      set(a, b, on); set(b, a, on);
    }
  }
  // Daten im Zickzack von unten rechts
  const bits = [];
  for (const b of cw) for (let i = 7; i >= 0; i--) bits.push((b >>> i) & 1);
  for (let i = 0; i < REMAINDER[v]; i++) bits.push(0);
  let k = 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      for (let j = 0; j < 2; j++) {
        const c = right - j, upward = ((right + 1) & 2) === 0, r = upward ? n - 1 - vert : vert;
        if (fixed[r][c]) continue;
        const bit = k < bits.length ? bits[k] === 1 : false; k++;
        m[r][c] = bit !== MASKS[mask](r, c);
      }
    }
  }
  return m;
}

function penalty(m) {
  const n = m.length;
  let p = 0;
  // N1: fünf und mehr gleiche Module in Folge; N3: Muster 1:1:3:1:1 mit 4 hellen Modulen
  const lines = [];
  for (let i = 0; i < n; i++) { lines.push(m[i]); lines.push(m.map(row => row[i])); }
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++;
      else { if (run >= 5) p += run - 2; run = 1; }
    }
    const s = line.map(x => (x ? '1' : '0')).join('');
    for (const pat of ['10111010000', '00001011101']) { let idx = s.indexOf(pat); while (idx >= 0) { p += 40; idx = s.indexOf(pat, idx + 1); } }
  }
  // N2: 2×2-Blöcke gleicher Farbe
  for (let r = 0; r < n - 1; r++) for (let c = 0; c < n - 1; c++) { const x = m[r][c]; if (x === m[r][c + 1] && x === m[r + 1][c] && x === m[r + 1][c + 1]) p += 3; }
  // N4: Anteil dunkler Module
  const dark = m.reduce((a, row) => a + row.filter(Boolean).length, 0);
  p += Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
  return p;
}

export function qrMatrix(text) {
  const { v, out } = codewords(utf8(text));
  let best = null, bestP = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const m = build(v, out, mask), p = penalty(m);
    if (p < bestP) { best = m; bestP = p; }
  }
  return best;
}

export function qrSvg(text, { size = 160, quiet = 4, label = 'QR-Code' } = {}) {
  const m = qrMatrix(text), n = m.length, dim = n + 2 * quiet;
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${dim} ${dim}" shape-rendering="crispEdges" role="img" aria-label="${String(label).replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)}"><rect width="${dim}" height="${dim}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// GiroCode / EPC-QR (European Payments Council, Version 002, UTF-8): Überweisung per Banking-App scannen
export function epcPayload({ name, iban, bic, amountCents, text }) {
  const clean = (s, max) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, max);
  const amount = Number(amountCents) > 0 ? `EUR${(Number(amountCents) / 100).toFixed(2)}` : '';
  const head = ['BCD', '002', '1', 'SCT', clean(bic, 11).replace(/\s+/g, '').toUpperCase(), clean(name, 70), clean(iban, 34).replace(/\s+/g, '').toUpperCase(), amount, '', ''];
  // höchstens 331 Bytes insgesamt (Umlaute zählen in UTF-8 doppelt) – notfalls den Verwendungszweck kürzen
  let t = clean(text, 140);
  while (t && new TextEncoder().encode([...head, t].join('\n')).length > 331) t = t.slice(0, -1);
  return [...head, t].join('\n');
}
