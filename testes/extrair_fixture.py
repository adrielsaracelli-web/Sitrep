"""Converte a resposta do get_spreadsheet (formattedValue) em {aba: [[texto,...],...]} – igual a getDisplayValues()."""
import json, sys
src, dst = sys.argv[1], sys.argv[2]
d = json.load(open(src))
d = d.get('content', d)
out = {}
for sh in d['sheets']:
    rows = []
    for r in (sh.get('data') or [{}])[0].get('rowData', []):
        rows.append([c.get('formattedValue', '') for c in r.get('values', [])])
    while rows and not any(rows[-1]): rows.pop()
    w = max((len(r) for r in rows), default=0)
    out[sh['properties']['title']] = [r + [''] * (w - len(r)) for r in rows]
json.dump(out, open(dst, 'w'), ensure_ascii=False)
print(dst, {k: len(v) for k, v in out.items()})
