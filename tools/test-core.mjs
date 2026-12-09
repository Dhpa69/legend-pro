// Replays real data. Test 1: today's snapshot must match teams.json seeds. Test 2: simulated replay using real weeks 10-13 points as weeks 14-17 (test only).
import fs from 'fs'; import { createRequire } from 'module'; const require = createRequire(import.meta.url);
const BBL = require('../bbl-core.js'); const R = '/workspace/legend-pro-bbl/raw/';
const load = () => { const data = { state: { season: '2026', season_type: 'regular', week: 14 }, leagues: {} };
  for (const L of BBL.LEAGUES) { const d = { users: JSON.parse(fs.readFileSync(R + `users_${L.id}.json`)), rosters: JSON.parse(fs.readFileSync(R + `rosters_${L.id}.json`)), matchups: {} };
    for (let w = 1; w <= 18; w++) d.matchups[w] = JSON.parse(fs.readFileSync(R + `m_${L.id}_${w}.json`)); data.leagues[L.id] = d; } return data; };
const snap = JSON.parse(fs.readFileSync('/workspace/legend-pro-bbl/teams.json')).teams;
let d = load(); let c = BBL.compute(d); let bad = 0;
for (const t of snap) { const r = c.teams[t.league_id + ':' + t.roster_id].record;
  if (r.w !== t.wins || r.l !== t.losses || r.pf !== t.pf || r.pa !== t.pa || r.rank !== t.division_rank) { bad++; console.log('MISMATCH', t.team_name, r.w, r.l, r.pf, r.pa, r.rank); } }
console.log('teams', Object.keys(c.teams).length, 'mismatches', bad, 'wk14 status', BBL.weekStatus(d, 14), c.bracket.rounds[14].map(g => `${g.a.teamName} v ${g.b.teamName} ${g.sa}-${g.sb} ${g.status}`));
// simulation
d = load(); for (const L of BBL.LEAGUES) for (let w = 14; w <= 17; w++) d.leagues[L.id].matchups[w] = d.leagues[L.id].matchups[w - 4];
d.state.week = 18; c = BBL.compute(d); const b = c.bracket;
console.log('SIM r14', b.rounds[14].map(g => `${g.a.teamName} ${g.sa} v ${g.b.teamName} ${g.sb} -> ${g.winner.teamName}`));
console.log('SIM elite', b.elite.map(e => `${e.seed} ${e.team.teamName} ${e.cumPF}`));
for (const w of [15, 16, 17]) console.log('SIM', w, b.rounds[w].map(g => `${g.a.teamName}(${g.a.eliteSeed}) ${g.sa} v ${g.b.teamName}(${g.b.eliteSeed}) ${g.sb} -> ${g.winner.teamName}`));
console.log('places', b.places.map(t => t.teamName));
d.state.week = 15; c = BBL.compute(d); console.log('wk15 live view statuses', [14,15,16,17].map(w=>BBL.weekStatus(d,w)), c.bracket.rounds[15].map(g=>g.status+' '+g.sa));
process.exit(bad ? 1 : 0);
