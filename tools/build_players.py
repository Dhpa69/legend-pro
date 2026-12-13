"""Rebuild players.json: a slim name/position map of every fantasy-relevant NFL player (~90 KB gzipped),
so newly added players are never missing. Keeps Sleeper's 14 MB players file off phones."""
import json, urllib.request
P = json.load(urllib.request.urlopen('https://api.sleeper.app/v1/players/nfl'))
out = {}
for k, p in P.items():
    fp = p.get('fantasy_positions') or ([p['position']] if p.get('position') else [])
    if not fp or not set(fp) & {'QB', 'RB', 'WR', 'TE', 'K', 'DEF', 'DL', 'LB', 'DB'}: continue
    if not p.get('team') and 'DEF' not in fp and not p.get('active'): continue
    nm = p.get('full_name') or f"{p.get('first_name','')} {p.get('last_name','')}".strip()
    out[k] = [nm, '/'.join(fp), p.get('team') or (k if 'DEF' in fp else 'FA')]
json.dump(dict(sorted(out.items())), open('players.json', 'w'), separators=(',', ':'))
print(len(out), 'players')
