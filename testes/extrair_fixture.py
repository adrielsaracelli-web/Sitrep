"""Converte uma planilha exportada em .xlsx em {aba: [[texto,...],...]}, igual ao getDisplayValues() do Apps Script.
uso: python3 testes/extrair_fixture.py arquivo.xlsx testes/fixtures/2027-vazia/saldos.json"""
import datetime, json, os, sys
import openpyxl

def texto(c):
    v, f = c.value, c.number_format
    if v is None: return ''
    if isinstance(v, (datetime.datetime, datetime.date)): return v.strftime('%d/%m/%Y')
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        if '%' in f: return ('%.1f%%' % (v * 100)).replace('.', ',')
        if 'R$' in f or '#,##0.00' in f:
            if abs(v) < .005 and '–' in f: return '–'
            return ('-' if v < 0 else '') + 'R$ ' + '{:,.2f}'.format(abs(v)).replace(',', '_').replace('.', ',').replace('_', '.')
        return str(int(v)) if v == int(v) else str(v).replace('.', ',')
    return str(v)

def main(origem, destino):
    out = {}
    for ws in openpyxl.load_workbook(origem, data_only=True):
        m = [[texto(c) for c in r] for r in ws.iter_rows()]
        while m and not any(m[-1]): m.pop()
        out[ws.title] = m[:40] if ws.title in ('BASE', 'COLAR TG') else m
    os.makedirs(os.path.dirname(destino), exist_ok=True)
    json.dump(out, open(destino, 'w', encoding='utf-8'), ensure_ascii=False)
    print(destino, {k: len(v) for k, v in out.items()})

if __name__ == '__main__': main(*sys.argv[1:3])
