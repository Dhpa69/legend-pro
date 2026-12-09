// Compare computed optimal best-ball lineup totals with Sleeper team points, all teams, weeks 1-13 (live from Sleeper).
import { createRequire } from 'module'; const require = createRequire(import.meta.url);
const B = require('../bbl-core.js'); const fs = require('fs');
const get = async (p) => (await fetch('https://api.sleeper.app/v1' + p)).json();
const P = await get('/players/nfl'); const slim = JSON.parse(fs.readFileSync(new URL('../players.json', import.meta.url)));
const posOf = (id) => { const p = P[id]; if (p && p.fantasy_positions && p.fantasy_positions.length) return p.fantasy_positions; if (p && p.position) return [p.position]; if (slim[id]) return [slim[id][1]]; return []; };
let n = 0, mism = [], custom = 0, empty = 0;
for (const L of B.LEAGUES) {
  const lg = await get(`/league/${L.id}`);
  for (let w = 1; w <= 13; w++) for (const m of await get(`/league/${L.id}/matchups/${w}`)) {
    n++; const o = B.optimalLineup(m, lg.roster_positions, posOf);
    if (m.custom_points != null) custom++;
    if (!(m.players || []).length) empty++;
    if (Math.abs(o.total - m.points) > 0.005) mism.push({ div: L.name, week: w, roster: m.roster_id, optimal: o.total, sleeper: m.points, custom: m.custom_points });
  }
}
console.log('team-weeks', n, 'mismatches', mism.length, 'custom_points set', custom, 'empty rosters', empty);
mism.slice(0, 40).forEach((x) => console.log(JSON.stringify(x)));
