"""Independent check of live projections for a matchup week (default 14): prints each rostered player's actual, pregame, live projection."""
import json, sys, urllib.request
wk = int(sys.argv[1]) if len(sys.argv) > 1 else 14
g = lambda u: json.load(urllib.request.urlopen(u))
slim = json.load(open('players.json'))
OUT = ('Out', 'IR', 'PUP', 'Sus', 'NA', 'DNR', 'COV')
games = {}
for m in g(f'https://api.sleeper.app/scores/nfl/regular/2026/{wk}'):
    md = m['metadata']; games[md['home_team']] = games[md['away_team']] = (m['status'], md)
teams_playing = set(games)
def pre(P, sc, pid):
    p = P.get(pid)
    if not p: return None
    return round(sum(sc.get(k, 0) * v for k, v in p['stats'].items() if isinstance(v, (int, float))), 2)
for L in (sys.argv[2:] or ['1386155884580712448']):
    sc = g('https://api.sleeper.app/v1/league/' + L)['scoring_settings']
    P = {p['player_id']: p for p in g(f'https://api.sleeper.app/projections/nfl/2026/{wk}?season_type=regular&position[]=QB&position[]=RB&position[]=WR&position[]=TE&position[]=K&position[]=DEF')}
    for m in g(f'https://api.sleeper.app/v1/league/{L}/matchups/{wk}'):
        if L == '1386155884580712448' and m['roster_id'] not in (8, 1): continue
        print('== league', L, 'roster', m['roster_id'])
        for pid in m['players']:
            t = slim.get(pid, [pid, '', pid])[2]; st, md = games.get(t, ('bye', {}))
            act = m['players_points'].get(pid, 0) or 0; pr = pre(P, sc, pid)
            inj = (P.get(pid) or {}).get('player', {}).get('injury_status')
            if st == 'complete': live = act
            elif st == 'bye' or inj in OUT: live = act if st == 'in_game' else 0
            elif st == 'in_game':
                q = int(md.get('quarter_num') or 0)
                try: mm, ss = map(int, md['time_remaining'].split(':')); fr = ((4 - q) * 900 + mm * 60 + ss) / 3600
                except Exception: fr = (4 - q + 0.5) / 4
                if q > 4: fr = 0
                live = round(max(act, act + (pr or 0) * fr), 2)
            else: live = pr
            print(f"{pid:6} {slim.get(pid,[pid])[0][:22]:22} {t:3} {st:9} act={act:6} pre={pr} inj={inj} live={live}")
