// Planilha de mentira para testar em Node o código que mexe nas planilhas (só o que o AtualizarSitreps.gs usa),
// com um avaliador pequeno das fórmulas que o script escreve (SUM, SUMIF, COUNTIF, + e −; separador ";").
class Faixa {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  _cada(fn) { for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) fn(this.r - 1 + i, this.c - 1 + j, i, j); }
  getValues() { const o = []; for (let i = 0; i < this.nr; i++) { o.push([]); for (let j = 0; j < this.nc; j++) { const cel = this.sh._cel(this.r - 1 + i, this.c - 1 + j); o[i].push(cel.f ? this.sh.valor(this.r + i, this.c + j, this.sh.ss) : cel.v); } } return o; }
  getValue() { return this.getValues()[0][0]; }
  setValues(m) { if (m.length !== this.nr || m.some(l => l.length !== this.nc)) throw new Error('setValues: tamanho errado'); this._cada((a, b, i, j) => { const c = this.sh._cel(a, b); c.v = m[i][j]; c.f = ''; }); return this; }
  setValue(v) { return this.setValues([[v]]); }
  setFormulas(m) { if (m.length !== this.nr || m.some(l => l.length !== this.nc)) throw new Error('setFormulas: tamanho errado'); this._cada((a, b, i, j) => { const c = this.sh._cel(a, b); c.f = m[i][j]; c.v = ''; }); return this; }
  setBackgrounds(m) { this._cada((a, b, i, j) => { this.sh._cel(a, b).bg = m[i][j]; }); return this; }
  setBackground(x) { this._cada((a, b) => { this.sh._cel(a, b).bg = x; }); return this; }
  setFontWeight() { return this; }
  setWrap() { return this; }
  setNumberFormat(x) { this._cada((a, b) => { this.sh._cel(a, b).fmt = x; }); return this; }
}
class Aba {
  constructor(nome, m, ss) { this.nome = nome; this.ss = ss; this.l = m.map(r => r.map(v => ({ v, f: '', bg: null }))); }
  _cel(r, c) { while (this.l.length <= r) this.l.push([]); const l = this.l[r]; while (l.length <= c) l.push({ v: '', f: '', bg: null }); return l[c]; }
  getName() { return this.nome; }
  getDataRange() { const nc = Math.max(1, ...this.l.map(l => l.length)); return new Faixa(this, 1, 1, this.l.length, nc); }
  getRange(r, c, nr = 1, nc = 1) { return new Faixa(this, r, c, nr, nc); }
  getLastRow() { return this.l.length; }
  insertRowsAfter(r, n) { const mod = this.l[r - 1] || []; for (let i = 0; i < n; i++) this.l.splice(r, 0, mod.map(c => ({ v: '', f: '', bg: c.bg }))); }
  insertRowsBefore(r, n) { const mod = this.l[r - 1] || []; for (let i = 0; i < n; i++) this.l.splice(r - 1, 0, mod.map(c => ({ v: '', f: '', bg: c.bg }))); }
  deleteRows(r, n) { this.l.splice(r - 1, n); }
  setFrozenRows() { }
  setColumnWidth() { }
  // avaliador
  valor(r, c, ss) {
    const cel = (this.l[r - 1] || [])[c - 1]; if (!cel) return 0;
    if (!cel.f) return cel.v;
    return avaliar(cel.f.slice(1), this, ss);
  }
}
class Planilha {
  constructor(abas) { this.abas = Object.keys(abas).map(k => new Aba(k, abas[k], this)); }
  insertSheet(n) { const a = new Aba(n, [], this); this.abas.push(a); return a; }
  getSheets() { return this.abas; }
  getSheetByName(n) { return this.abas.find(a => a.nome === n) || null; }
}
const col = s => s.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0);
function faixa(txt, aba, ss) {
  let m = txt.match(/^(?:'((?:[^']|'')+)'!|([A-Za-z]+)!)?\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/);
  if (!m) throw new Error('faixa? ' + txt);
  const a = m[1] ? ss.getSheetByName(m[1].replace(/''/g, "'")) : m[2] ? ss.getSheetByName(m[2]) : aba;
  const out = []; for (let r = +m[4]; r <= +m[6]; r++) for (let c = col(m[3]); c <= col(m[5]); c++) out.push(a.valor(r, c, ss));
  return out;
}
function ref(txt, aba, ss) { const m = txt.match(/^\$?([A-Z]+)\$?(\d+)$/); return aba.valor(+m[2], col(m[1]), ss); }
const num = v => typeof v === 'number' ? v : (() => { const s = String(v || '').replace(/[^\d,.-]/g, ''); if (!s || s === '-') return 0; return parseFloat(s.replace(/\./g, '').replace(',', '.')) || 0; })();
function args(s) { const o = []; let d = 0, cur = '', q = false; for (const ch of s) { if (ch === "'") q = !q; if (!q && ch === '(') d++; if (!q && ch === ')') d--; if (!q && d === 0 && ch === ';') { o.push(cur); cur = ''; } else cur += ch; } o.push(cur); return o; }
function avaliar(f, aba, ss) {
  if (/^IF\(/.test(f)) return 0;
  // troca cada função pelo número
  let s = f, m;
  const re = /(SUMIF|COUNTIF|SUM)\(((?:[^()']|'(?:[^']|'')*')*)\)/;
  while ((m = s.match(re))) {
    const a = args(m[2]); let v;
    if (m[1] === 'SUM') v = faixa(a[0], aba, ss).reduce((x, y) => x + num(y), 0);
    else {
      const crit = /^\$?[A-Z]+\$?\d+$/.test(a[1]) ? ref(a[1], aba, ss) : a[1].replace(/"/g, '');
      const ks = faixa(a[0], aba, ss);
      if (m[1] === 'COUNTIF') v = ks.filter(k => String(k) === String(crit)).length;
      else { const vs = faixa(a[2], aba, ss); v = ks.reduce((x, k, i) => x + (String(k) === String(crit) ? num(vs[i]) : 0), 0); }
    }
    s = s.slice(0, m.index) + '(' + v + ')' + s.slice(m.index + m[0].length);
  }
  if (/[;,]/.test(s)) throw new Error('fórmula com separador errado: ' + f);
  s = s.replace(/\$?([A-Z]+)\$?(\d+)/g, (x, c, r) => '(' + num(aba.valor(+r, col(c), ss)) + ')');
  return Math.round(Function('return ' + s)() * 100) / 100;
}
module.exports = { Planilha };
