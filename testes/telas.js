// Abre o app com os dados de testes/saida/dados.json (sem o Google) em 360, 390 e 1366 px, claro e escuro;
// confere que nada passa da largura da tela, testa a troca de exercício e salva capturas em testes/saida/.
const http = require('http'), fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const SITE = path.join(__dirname, '..', 'docs'), SAIDA = path.join(__dirname, 'saida');
const dados = fs.readFileSync(path.join(SAIDA, 'dados.json'), 'utf8');
const TIPO = { '.html': 'text/html', '.js': 'text/javascript', '.webp': 'image/webp', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const INIT = "localStorage.setItem('sitrep-k','teste');window.SITREP_FAKE=async(a,p)=>a==='entrar'?{ok:true}:(d=>d.anos[p.ano]||d.auto)(JSON.parse(" + JSON.stringify(dados) + "));";
const telas = ['resumo', 'recursos', 'om-gpnsul', 'om-babitonga', 'progem', 'rp', 'planos', 'planos-fc', 'planos-periodicas', 'historico', 'sitrep'], erros = [];
const srv = http.createServer((q, r) => {
  const f = path.join(SITE, path.normalize(new URL(q.url, 'http://x').pathname));
  if (!f.startsWith(SITE) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'Content-Type': TIPO[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
const medir = () => {
  const W = document.documentElement.clientWidth, r = [];
  document.querySelectorAll('main *, header *').forEach(e => { const b = e.getBoundingClientRect(); if (b.width && (b.right > W + 1 || b.left < -1) && getComputedStyle(e).position !== 'fixed' && !e.closest('.seg')) r.push(e.tagName + '.' + e.className + ' ' + Math.round(b.right)); });
  return document.documentElement.scrollWidth > W || r.length ? r.slice(0, 5).join(', ') || 'página' : '';
};
(async () => {
  await new Promise(k => srv.listen(8765, '127.0.0.1', k));
  const b = await chromium.launch(), URL0 = 'http://127.0.0.1:8765/index.html#';
  for (const [width, height] of [[360, 760], [390, 844], [1366, 860]]) for (const tema of ['light', 'dark']) {
    const ctx = await b.newContext({ viewport: { width, height }, colorScheme: tema });
    await ctx.route(/fonts\.(googleapis|gstatic)\.com/, r => r.abort()); await ctx.addInitScript(INIT);
    const pg = await ctx.newPage(), abrir = async t => { await pg.goto(URL0 + t); await pg.reload(); await pg.waitForTimeout(250); };
    pg.on('pageerror', e => erros.push(String(e))); pg.on('console', m => { if (m.type() === 'error' && !m.text().includes('ERR_FAILED')) erros.push(m.text()); });
    for (const t of telas) {
      await abrir(t.replace(/^planos-.*/, 'planos'));
      if (t.startsWith('planos-')) { await pg.click(`[data-plano="${t.slice(7)}"]`); await pg.waitForTimeout(100); }
      if (t === 'om-gpnsul') { await pg.click('[data-aba="cel"]'); await pg.waitForTimeout(100); }
      const largo = await pg.evaluate(medir); if (largo) erros.push(`${width}px ${tema} #${t}: passa da tela (${largo})`);
      if (/undefined|NaN|\[object/.test(await pg.innerText('body'))) erros.push(`${width}px #${t}: texto quebrado`);
      if (tema === 'light' || width === 390) await pg.screenshot({ path: path.join(SAIDA, `${width}-${tema}-${t}.png`), fullPage: width !== 1366 });
    }
    await abrir('progem');
    const outro = await pg.$('[data-exerc][aria-pressed="false"]:not([disabled])');
    if (outro) {
      const alvo = await outro.getAttribute('data-exerc'); await outro.click(); await pg.waitForTimeout(250);
      if (await pg.innerText('.view-title') !== 'PROGEM ' + alvo) erros.push(`${width}px: a troca para ${alvo} não funcionou`);
    }
    await ctx.close();
  }
  await b.close(); srv.close();
  console.log(erros.length ? erros.join('\n') : 'Telas OK: nada passa da tela, sem erros de script, troca de exercício funciona');
  process.exit(erros.length ? 1 : 0);
})();
