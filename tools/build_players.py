"""Rebuild players.json: a slim name map for players on the three BBL rosters (keeps the 14 MB Sleeper file off phones)."""
import json, urllib.request
L = ['1386155884580712448', '1386155826900664320', '1386155699444129792']
get = lambda p: json.load(urllib.request.urlopen('https://api.sleeper.app/v1' + p))
ids = set()
for l in L:
    for w in range(1, 18):
        for m in get(f'/league/{l}/matchups/{w}'): ids |= set(m.get('players') or [])
    for r in get(f'/league/{l}/rosters'): ids |= set(r.get('players') or [])
P = get('/players/nfl')
try: out = json.load(open('players.json'))
except Exception: out = {}
for i in ids:
    p = P.get(i)
    if not p: out.setdefault(i, [i + ' D/ST' if i.isalpha() else i, 'DEF' if i.isalpha() else '?', i if i.isalpha() else '']); continue
    fps = p.get('fantasy_positions') or []
    pos = '/'.join(fps) if fps else (p.get('position') or '')
    out[i] = [f"{p.get('first_name','')} {p.get('last_name','')}".strip(), pos, p.get('team') or (i if pos == 'DEF' else 'FA')]
json.dump(dict(sorted(out.items())), open('players.json', 'w'), separators=(',', ':'))
print(len(out), 'players')
