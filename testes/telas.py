"""Abre o app com os dados reais (sem o Google) em 360, 390 e 1366 px, claro e escuro;
confere que nada passa da largura da tela e salva capturas em testes/saida/."""
import json, sys, threading, http.server, functools, os
from playwright.sync_api import sync_playwright
RAIZ = os.path.dirname(os.path.abspath(__file__)); SITE = os.path.join(RAIZ, '..', 'docs')
dados = open(os.path.join(RAIZ, 'saida', 'dados.json')).read()
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 8765), functools.partial(type('Q', (http.server.SimpleHTTPRequestHandler,), {'log_message': lambda *a: None}), directory=SITE))
threading.Thread(target=srv.serve_forever, daemon=True).start()
INIT = "localStorage.setItem('sitrep-k','teste');window.SITREP_FAKE=async(a,p)=>a==='entrar'?{ok:true}:JSON.parse(" + json.dumps(dados) + ");"
telas = ['resumo', 'recursos', 'om-gpnsul', 'om-babitonga', 'progem', 'rp', 'historico', 'sitrep']
erros = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    for w, h in ((360, 760), (390, 844), (1366, 860)):
        for tema in ('light', 'dark'):
            ctx = b.new_context(viewport={'width': w, 'height': h}, color_scheme=tema, device_scale_factor=1)
            ctx.route('https://fonts.googleapis.com/**', lambda r: r.abort()); ctx.route('https://fonts.gstatic.com/**', lambda r: r.abort())
            ctx.add_init_script(INIT); pg = ctx.new_page()
            pg.on('pageerror', lambda e: erros.append(str(e))); pg.on('console', lambda m: m.type == 'error' and 'ERR_FAILED' not in m.text and erros.append(m.text))
            for t in telas:
                pg.goto(f'http://127.0.0.1:8765/index.html#{t}'); pg.reload(); pg.wait_for_timeout(250)
                if t == 'om-gpnsul':
                    pg.click('[data-aba="cel"]'); pg.wait_for_timeout(100)
                largo = pg.evaluate('''() => { const W = document.documentElement.clientWidth; const r = [];
                  document.querySelectorAll('main *, header *').forEach(e => { const b = e.getBoundingClientRect(); if (b.width && (b.right > W + 1 || b.left < -1) && getComputedStyle(e).position !== 'fixed' && !e.closest('.seg') && !e.closest('.top .wm')) r.push(e.tagName + '.' + e.className + ' ' + Math.round(b.right)); });
                  return [document.documentElement.scrollWidth > W, r.slice(0, 5)]; }''')
                if largo[0] or largo[1]: erros.append(f'{w}px {tema} #{t}: passa da tela {largo}')
                if tema == 'light' or w == 390:
                    pg.screenshot(path=os.path.join(RAIZ, 'saida', f'{w}-{tema}-{t}.png'), full_page=(w != 1366))
            ctx.close()
    b.close()
srv.shutdown()
print('\n'.join(erros) if erros else 'Telas OK: nada passa da tela, sem erros de script')
sys.exit(1 if erros else 0)
