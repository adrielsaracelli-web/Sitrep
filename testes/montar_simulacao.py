"""Monta testes/saida/simulacao.html: o site de docs/ num arquivo só, com os dados de
testes/saida/dados.json no lugar da API (código de teste: logistica-2026)."""
import base64, json, os, re
R = os.path.dirname(os.path.abspath(__file__)); D = os.path.join(R, '..', 'docs')
ler = lambda p: open(os.path.join(D, p), encoding='utf-8').read()
b64 = lambda p, t: f'data:{t};base64,' + base64.b64encode(open(os.path.join(D, p), 'rb').read()).decode()
html = ler('index.html')
dados = open(os.path.join(R, 'saida', 'dados.json'), encoding='utf-8').read()
fake = ("window.SITREP_FAKE=async(a,p)=>{await new Promise(r=>setTimeout(r,250));"
        "if(p.k!=='logistica-2026')return{ok:false,erro:'codigo'};"
        "return a==='entrar'?{ok:true}:(d=>d.anos[p.ano]||d.auto)(JSON.parse(" + json.dumps(dados) + "));};")
html = html.replace('url(acanto.webp)', 'url(' + b64('acanto.webp', 'image/webp') + ')')
html = re.sub(r'<link rel="manifest"[^>]*>\n?', '', html)
html = html.replace('href="icones/icone-192.webp"', 'href="' + b64('icones/icone-192.webp', 'image/webp') + '"')
html = re.sub(r'<link rel="apple-touch-icon"[^>]*>\n?', '', html)
html = html.replace('<script src="config.js"></script>', '<script>' + fake + '</script>')
html = html.replace('<script src="app.js"></script>', '<script>' + ler('app.js') + '</script>')
html = re.sub(r'<title>(.*?)</title>', lambda m: '<title>Simulação · ' + m.group(1) + '</title>\n<meta name="claude:search" content="Painel de recursos orçamentários da logística: saldo disponível por organização, PROGEM, restos a pagar, histórico por ano e texto de SITREP para copiar. Navegação em abas, tema claro e escuro.">', html, count=1)
open(os.path.join(R, 'saida', 'simulacao.html'), 'w', encoding='utf-8').write(html)
print(len(html))
