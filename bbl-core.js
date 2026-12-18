/* Big Beautiful League rules engine. Pure functions, no DOM. */
(function (root) {
  const LEAGUES = [
    { id: '1386155884580712448', name: 'Pigskin Prophets', short: 'PP', color: '#f89050' },
    { id: '1386155826900664320', name: 'Gridiron Gurus', short: 'GG', color: '#4ade80' },
    { id: '1386155699444129792', name: 'Blitzed Buddhas', short: 'BB', color: '#60a5fa' },
  ];
  const REG_LAST = 13;
  const ELITE_RESEED_INCLUDE_WEEK14 = true; // Elite Six reseed PF = weeks 1-13 PF + week 14 score
  const ROUND_NAMES = { 14: 'Division Playoffs', 15: 'Elite Six', 16: 'Final Four', 17: 'Super Bowl & Bronze Bowl' };

  const r2 = (x) => Math.round(x * 100) / 100;
  const ptsOf = (m) => (m == null ? 0 : (m.custom_points != null ? m.custom_points : (m.points || 0)));
  const key = (lid, rid) => lid + ':' + rid;

  // data = { state, leagues: { [lid]: { users, rosters, league, matchups: { [week]: [...] } } } }
  function buildTeams(data) {
    const teams = {};
    for (const L of LEAGUES) {
      const d = data.leagues[L.id];
      if (!d) continue;
      const users = {};
      (d.users || []).forEach((u) => (users[u.user_id] = u));
      (d.rosters || []).forEach((r) => {
        const u = users[r.owner_id] || {};
        const owner = u.display_name || 'Open team';
        teams[key(L.id, r.roster_id)] = {
          key: key(L.id, r.roster_id), leagueId: L.id, rosterId: r.roster_id, division: L.name, divShort: L.short, color: L.color,
          owner, teamName: (u.metadata && u.metadata.team_name) || owner, avatar: u.avatar || null, players: r.players || [],
        };
      });
    }
    return teams;
  }

  function weekEntry(data, team, w) {
    const o = official();
    const fr = o && o.matchups && o.matchups[team.leagueId] && o.matchups[team.leagueId][w];
    const ms = fr || (data.leagues[team.leagueId] && data.leagues[team.leagueId].matchups[w]);
    if (!ms) return null;
    return ms.find((m) => m.roster_id === team.rosterId) || null;
  }
  // Team score for a week = computed optimal best-ball lineup (from players_points + roster_positions).
  // Falls back to Sleeper's team points only if player points or player positions are missing.
  function weekScore(data, team, w) {
    const e = weekEntry(data, team, w);
    if (e == null) return 0;
    const o = optimalFor(data, team, e);
    return o ? o.total : ptsOf(e);
  }
  function posOf(id) { const p = (root.BBL_PLAYERS || {})[id]; return p && p[1] ? String(p[1]).split('/').filter(Boolean) : []; }
  function optimalFor(data, team, e) {
    if (!e || !(e.players || []).length || !e.players_points) return null;
    const lg = data.leagues[team.leagueId] && data.leagues[team.leagueId].league;
    if (!lg || !lg.roster_positions) return null;
    // Unknown position: if Sleeper started him, he is eligible for the slot Sleeper put him in; otherwise leave him out.
    // Never fall back to Sleeper's starters just because one player is unknown.
    const slots = lg.roster_positions.filter((x) => !['BN', 'IR', 'TAXI'].includes(x));
    const posFn = (id) => {
      const p = posOf(id); if (p.length) return p;
      const i = (e.starters || []).indexOf(id);
      return i >= 0 && slots[i] ? (slots[i] === 'SUPER_FLEX' ? ['QB'] : slots[i] === 'FLEX' || slots[i] === 'WRRB_FLEX' || slots[i] === 'REC_FLEX' ? ['WR'] : [slots[i]]) : [];
    };
    return root.BBL.optimalLineup(e, lg.roster_positions, posFn);
  }

  // Official lock: window.BBL_OFFICIAL = { through: N, matchups: { [lid]: { [week]: [...] } } } (official.js).
  // Weeks <= through are final even if Sleeper's state still shows that week, and they use the frozen snapshot.
  const official = () => root.BBL_OFFICIAL || null;
  function officialThrough() { const o = official(); return o && Number(o.through) ? Number(o.through) : 0; }
  function currentWeek(state) {
    if (!state) return 1;
    if (String(state.season) !== '2026' || state.season_type === 'off') return 99; // season over
    if (state.season_type === 'post') return 99;
    const w = Number(state.week) || 1;
    return w <= officialThrough() ? officialThrough() + 1 : w; // locked week is over: move on to the next week
  }
  // 'final' | 'live' | 'upcoming'
  function weekStatus(data, w) {
    if (w <= officialThrough()) return 'final';
    const cur = currentWeek(data.state);
    if (w < cur) return 'final';
    if (w > cur) return 'upcoming';
    let any = false;
    for (const L of LEAGUES) {
      const ms = data.leagues[L.id] && data.leagues[L.id].matchups[w];
      if (ms && ms.some((m) => ptsOf(m) !== 0)) any = true;
    }
    return any ? 'live' : 'upcoming';
  }

  function standings(data, teams) {
    const rec = {};
    Object.values(teams).forEach((t) => (rec[t.key] = { team: t, w: 0, l: 0, t: 0, pf: 0, pa: 0, gp: 0 }));
    for (const L of LEAGUES) {
      const d = data.leagues[L.id];
      if (!d) continue;
      for (let w = 1; w <= REG_LAST; w++) {
        if (weekStatus(data, w) === 'upcoming') continue;
        const o = official();
        const ms = (o && o.matchups && o.matchups[L.id] && o.matchups[L.id][w]) || d.matchups[w] || [];
        const groups = {};
        ms.forEach((m) => { if (m.matchup_id != null) (groups[m.matchup_id] = groups[m.matchup_id] || []).push(m); });
        Object.values(groups).forEach((g) => {
          if (g.length !== 2) return;
          const [a, b] = g, A = rec[key(L.id, a.roster_id)], B = rec[key(L.id, b.roster_id)];
          if (!A || !B) return;
          const pa = ptsOf(a), pb = ptsOf(b);
          A.pf += pa; A.pa += pb; B.pf += pb; B.pa += pa; A.gp++; B.gp++;
          if (weekStatus(data, w) !== 'final') return; // live week counts points, not result
          if (pa > pb) { A.w++; B.l++; } else if (pb > pa) { B.w++; A.l++; } else { A.t++; B.t++; }
        });
      }
    }
    const byDiv = {};
    for (const L of LEAGUES) {
      const rows = Object.values(rec).filter((r) => r.team.leagueId === L.id);
      rows.forEach((r) => { r.pf = r2(r.pf); r.pa = r2(r.pa); });
      rows.sort((x, y) => {
        const gx = x.w + x.l + x.t || 1, gy = y.w + y.l + y.t || 1;
        const px = (x.w + 0.5 * x.t) / gx, py = (y.w + 0.5 * y.t) / gy;
        return py - px || y.pf - x.pf || y.pa - x.pa;
      });
      rows.forEach((r, i) => { r.rank = i + 1; r.seed = i < 4 ? i + 1 : null; r.team.divSeed = r.seed; r.team.record = r; });
      byDiv[L.id] = rows;
    }
    return byDiv;
  }

  // a game between two slots; hi = higher seed side ('a'), wins ties
  function game(data, id, week, a, b, labelA, labelB) {
    const st = weekStatus(data, week);
    const g = { id, week, a, b, labelA, labelB, status: st, sa: null, sb: null, winner: null, loser: null };
    if (a && b && st !== 'upcoming') {
      g.sa = r2(weekScore(data, a, week)); g.sb = r2(weekScore(data, b, week));
      if (st === 'final') {
        const aWins = g.sa >= g.sb; // tie -> higher seed (a)
        g.winner = aWins ? a : b; g.loser = aWins ? b : a; g.tieBreak = g.sa === g.sb;
      }
    }
    return g;
  }

  function bracket(data, teams, byDiv) {
    const out = { rounds: {}, elite: null, champion: null };
    const r14 = [];
    for (const L of LEAGUES) {
      const rows = byDiv[L.id] || [];
      const s = (n) => (rows[n - 1] ? rows[n - 1].team : null);
      const regFinal = weekStatus(data, REG_LAST) === 'final';
      r14.push(game(data, L.short + '-1v4', 14, regFinal ? s(1) : null, regFinal ? s(4) : null, L.name + ' #1', L.name + ' #4'));
      r14.push(game(data, L.short + '-2v3', 14, regFinal ? s(2) : null, regFinal ? s(3) : null, L.name + ' #2', L.name + ' #3'));
      r14[r14.length - 1].division = r14[r14.length - 2].division = L.name;
    }
    out.rounds[14] = r14;
    const r14done = r14.every((g) => g.winner);
    let E = null;
    if (r14done) {
      E = r14.map((g) => g.winner).map((t) => ({ team: t, cumPF: r2(t.record.pf + (ELITE_RESEED_INCLUDE_WEEK14 ? weekScore(data, t, 14) : 0)) }));
      E.sort((x, y) => y.cumPF - x.cumPF || x.team.divSeed - y.team.divSeed || y.team.record.pf - x.team.record.pf);
      E.forEach((e, i) => { e.seed = i + 1; e.team.eliteSeed = i + 1; e.team.cumPF = e.cumPF; });
      out.elite = E;
    }
    const es = (n) => (E ? E[n - 1].team : null);
    const r15 = [game(data, 'E-3v6', 15, es(3), es(6), 'Elite #3', 'Elite #6'), game(data, 'E-4v5', 15, es(4), es(5), 'Elite #4', 'Elite #5')];
    out.byes = [es(1), es(2)];
    out.rounds[15] = r15;
    let r16;
    if (r15.every((g) => g.winner)) {
      const surv = r15.map((g) => g.winner).sort((x, y) => x.eliteSeed - y.eliteSeed);
      r16 = [game(data, 'F4-A', 16, es(1), surv[1], 'Elite #1', 'Lowest surviving seed'), game(data, 'F4-B', 16, es(2), surv[0], 'Elite #2', 'Other survivor')];
    } else {
      r16 = [game(data, 'F4-A', 16, null, null, 'Elite #1', 'Lowest surviving seed'), game(data, 'F4-B', 16, null, null, 'Elite #2', 'Other survivor')];
    }
    out.rounds[16] = r16;
    let sb, bb;
    if (r16.every((g) => g.winner)) {
      const ws = r16.map((g) => g.winner).sort((x, y) => x.eliteSeed - y.eliteSeed);
      const ls = r16.map((g) => g.loser).sort((x, y) => x.eliteSeed - y.eliteSeed);
      sb = game(data, 'SB', 17, ws[0], ws[1], 'Final Four winner', 'Final Four winner');
      bb = game(data, 'BB', 17, ls[0], ls[1], 'Final Four loser', 'Final Four loser');
    } else {
      sb = game(data, 'SB', 17, null, null, 'Final Four winner', 'Final Four winner');
      bb = game(data, 'BB', 17, null, null, 'Final Four loser', 'Final Four loser');
    }
    sb.title = 'Super Bowl'; bb.title = 'Bronze Bowl';
    out.rounds[17] = [sb, bb];
    if (sb.winner) out.places = [sb.winner, sb.loser, bb.winner, bb.loser];
    return out;
  }

  function compute(data) {
    const teams = buildTeams(data);
    const byDiv = standings(data, teams);
    const br = bracket(data, teams, byDiv);
    return { teams, byDiv, bracket: br, week: currentWeek(data.state) };
  }

  root.BBL = { officialThrough, optimalFor, LEAGUES, REG_LAST, ROUND_NAMES, ELITE_RESEED_INCLUDE_WEEK14, compute, weekStatus, weekEntry, weekScore, currentWeek, ptsOf, key };
  if (typeof module !== 'undefined') module.exports = root.BBL;
})(typeof window !== 'undefined' ? window : globalThis);

/* ---- Optimal best-ball lineup ---- */
(function (root) {
  const B = root.BBL;
  const SLOT_ELIG = {
    QB: ['QB'], RB: ['RB'], WR: ['WR'], TE: ['TE'], K: ['K'], DEF: ['DEF'],
    FLEX: ['RB', 'WR', 'TE'], WRRB_FLEX: ['RB', 'WR'], REC_FLEX: ['WR', 'TE'],
    SUPER_FLEX: ['QB', 'RB', 'WR', 'TE'], IDP_FLEX: ['DL', 'LB', 'DB'], DL: ['DL', 'DE', 'DT'], LB: ['LB'], DB: ['DB', 'CB', 'S'],
  };
  const BENCH = ['BN', 'IR', 'TAXI'];
  // player positions: array like ['RB'] (fantasy_positions)
  function eligible(slot, positions) { const ok = SLOT_ELIG[slot] || [slot]; return positions.some((p) => ok.includes(p)); }

  // Max-weight assignment of players to slots via min-cost max-flow (successive shortest paths). Exact optimum.
  function optimalLineup(entry, rosterPositions, posOf) {
    const slots = (rosterPositions || []).filter((s) => !BENCH.includes(s));
    const ids = (entry && entry.players) || [];
    const pp = (entry && entry.players_points) || {};
    const players = ids.map((id) => ({ id, pts: Number(pp[id] || 0), pos: posOf(id) || [] }));
    const n = players.length, S = slots.length;
    // nodes: 0 = src, 1..n players, n+1..n+S slots, n+S+1 sink
    const N = n + S + 2, src = 0, sink = N - 1;
    const g = Array.from({ length: N }, () => []);
    const add = (u, v, cap, cost) => { g[u].push({ v, cap, cost, rev: g[v].length }); g[v].push({ v: u, cap: 0, cost: -cost, rev: g[u].length - 1 }); };
    for (let i = 0; i < n; i++) add(src, 1 + i, 1, 0);
    for (let s = 0; s < S; s++) add(1 + n + s, sink, 1, 0);
    for (let i = 0; i < n; i++) for (let s = 0; s < S; s++) if (eligible(slots[s], players[i].pos)) add(1 + i, 1 + n + s, 1, -players[i].pts);
    for (let it = 0; it < S; it++) {
      const dist = Array(N).fill(Infinity), inq = Array(N).fill(false), pe = Array(N).fill(null), pv = Array(N).fill(-1);
      dist[src] = 0; const q = [src]; inq[src] = true;
      while (q.length) {
        const u = q.shift(); inq[u] = false;
        g[u].forEach((e, ei) => { if (e.cap > 0 && dist[u] + e.cost < dist[e.v] - 1e-9) { dist[e.v] = dist[u] + e.cost; pe[e.v] = ei; pv[e.v] = u; if (!inq[e.v]) { inq[e.v] = true; q.push(e.v); } } });
      }
      if (!isFinite(dist[sink])) break;
      for (let v = sink; v !== src; v = pv[v]) { const e = g[pv[v]][pe[v]]; e.cap--; g[v][e.rev].cap++; }
    }
    const slotPlayer = Array(S).fill(null);
    for (let i = 0; i < n; i++) g[1 + i].forEach((e) => { if (e.v >= 1 + n && e.v <= n + S && e.cap === 0) slotPlayer[e.v - 1 - n] = players[i]; });
    const used = new Set(slotPlayer.filter(Boolean).map((p) => p.id));
    const total = Math.round(slotPlayer.reduce((a, p) => a + (p ? p.pts : 0), 0) * 100) / 100;
    return { slots: slots.map((s, i) => ({ slot: s, id: slotPlayer[i] ? slotPlayer[i].id : null, pts: slotPlayer[i] ? slotPlayer[i].pts : null })), bench: players.filter((p) => !used.has(p.id)).sort((a, b) => b.pts - a.pts), total };
  }
  // Lexicographic best-ball lineup: maximise the ACTUAL points total first, then break ties by the highest tie-break total
  // (live projected points). Same min-cost max-flow as optimalLineup, but path distances are pairs (actual, tie) compared
  // lexicographically and exactly, so no scaling can trade actual points for projections. Slot pts and total stay ACTUAL points.
  function optimalLineupLex(entry, rosterPositions, posOf, tiePts) {
    const slots = (rosterPositions || []).filter((s) => !BENCH.includes(s));
    const ids = (entry && entry.players) || [];
    const pp = (entry && entry.players_points) || {};
    const tp = tiePts || {};
    const players = ids.map((id) => ({ id, pts: Number(pp[id] || 0), tie: Number(tp[id] || 0), pos: posOf(id) || [] }));
    const n = players.length, S = slots.length;
    const N = n + S + 2, src = 0, sink = N - 1;
    const g = Array.from({ length: N }, () => []);
    const add = (u, v, cap, c1, c2) => { g[u].push({ v, cap, c1, c2, rev: g[v].length }); g[v].push({ v: u, cap: 0, c1: -c1, c2: -c2, rev: g[u].length - 1 }); };
    for (let i = 0; i < n; i++) add(src, 1 + i, 1, 0, 0);
    for (let s = 0; s < S; s++) add(1 + n + s, sink, 1, 0, 0);
    for (let i = 0; i < n; i++) for (let s = 0; s < S; s++) if (eligible(slots[s], players[i].pos)) add(1 + i, 1 + n + s, 1, -players[i].pts, -players[i].tie);
    // tiny tolerance only absorbs floating-point noise (points are hundredths), never a real points difference
    const EPS = 1e-9;
    const less = (a1, a2, b1, b2) => a1 < b1 - EPS || (Math.abs(a1 - b1) <= EPS && a2 < b2 - EPS);
    for (let it = 0; it < S; it++) {
      const d1 = Array(N).fill(Infinity), d2 = Array(N).fill(Infinity), inq = Array(N).fill(false), pe = Array(N).fill(null), pv = Array(N).fill(-1);
      d1[src] = 0; d2[src] = 0; const q = [src]; inq[src] = true;
      while (q.length) {
        const u = q.shift(); inq[u] = false;
        g[u].forEach((e, ei) => {
          if (e.cap > 0 && less(d1[u] + e.c1, d2[u] + e.c2, d1[e.v], d2[e.v])) { d1[e.v] = d1[u] + e.c1; d2[e.v] = d2[u] + e.c2; pe[e.v] = ei; pv[e.v] = u; if (!inq[e.v]) { inq[e.v] = true; q.push(e.v); } }
        });
      }
      if (!isFinite(d1[sink])) break;
      for (let v = sink; v !== src; v = pv[v]) { const e = g[pv[v]][pe[v]]; e.cap--; g[v][e.rev].cap++; }
    }
    const slotPlayer = Array(S).fill(null);
    for (let i = 0; i < n; i++) g[1 + i].forEach((e) => { if (e.v >= 1 + n && e.v <= n + S && e.cap === 0) slotPlayer[e.v - 1 - n] = players[i]; });
    const used = new Set(slotPlayer.filter(Boolean).map((p) => p.id));
    const total = Math.round(slotPlayer.reduce((a, p) => a + (p ? p.pts : 0), 0) * 100) / 100;
    const tieTotal = Math.round(slotPlayer.reduce((a, p) => a + (p ? p.tie : 0), 0) * 100) / 100;
    return { slots: slots.map((s, i) => ({ slot: s, id: slotPlayer[i] ? slotPlayer[i].id : null, pts: slotPlayer[i] ? slotPlayer[i].pts : null, tie: slotPlayer[i] ? slotPlayer[i].tie : null })), bench: players.filter((p) => !used.has(p.id)).sort((a, b) => b.pts - a.pts || b.tie - a.tie), total, tieTotal };
  }
  root.BBL.optimalLineup = optimalLineup; root.BBL.SLOT_ELIG = SLOT_ELIG;

  root.BBL.optimalLineupLex = optimalLineupLex;})(typeof window !== 'undefined' ? window : globalThis);

/* Display-only slot arrangement (Dhaval: "the WRT position should be the lowest value of the RB or WR").
   The set of starters and the total are unchanged; only which slot each starter is shown in changes.
   Dedicated slots (QB, RB, WR, TE, K, DEF...) get the highest scorers eligible for them; the flex slots
   (FLEX, SUPER_FLEX, REC_FLEX, WRRB_FLEX, IDP_FLEX) get the lowest-scoring remaining starters. */
(function (root) {
  const B = root.BBL;
  const FLEX = ['FLEX', 'SUPER_FLEX', 'REC_FLEX', 'WRRB_FLEX', 'IDP_FLEX'];
  B.arrangeSlots = function (o, posOf) {
    if (!o || !o.slots) return o;
    const slots = o.slots;
    const players = slots.filter((s) => s.id).map((s) => ({ id: s.id, pts: s.pts == null ? 0 : s.pts, tie: s.tie == null ? 0 : s.tie, pos: posOf(s.id) || [] }));
    const ded = [], flex = [];
    slots.forEach((s, i) => (FLEX.includes(s.slot) ? flex : ded).push(i));
    // dedicated slots: most restrictive first
    ded.sort((x, y) => ((B.SLOT_ELIG[slots[x].slot] || [slots[x].slot]).length) - ((B.SLOT_ELIG[slots[y].slot] || [slots[y].slot]).length));
    const elig = (slot, p) => { const ok = B.SLOT_ELIG[slot] || [slot]; return p.pos.some((q) => ok.includes(q)); };
    const out = slots.map((s) => ({ slot: s.slot, id: null, pts: null }));
    const used = new Set();
    // highest actual first; equal actual points -> highest projected (tie) first, so unplayed players sort below live scorers
    const byPtsDesc = (a, b) => b.pts - a.pts || b.tie - a.tie;
    for (const i of ded) {
      const c = players.filter((p) => !used.has(p.id) && elig(slots[i].slot, p)).sort(byPtsDesc)[0];
      if (c) { used.add(c.id); out[i] = { slot: slots[i].slot, id: c.id, pts: c.pts, ...(c.tie ? { tie: c.tie } : {}) }; }
    }
    // flex slots: remaining players, lowest first into the most flexible? assign remaining (lowest last) keeping eligibility
    const rest = players.filter((p) => !used.has(p.id)).sort((a, b) => b.pts - a.pts); // highest first
    // fill flex slots from the highest remaining so the lowest ends in the last flex slot; respect eligibility by trying
    const flexOrder = flex.slice().sort((x, y) => ((B.SLOT_ELIG[slots[y].slot] || []).length) - ((B.SLOT_ELIG[slots[x].slot] || []).length));
    const place = (order, pool) => {
      const u = new Set(), res = {};
      for (const i of order) {
        const c = pool.find((p) => !u.has(p.id) && elig(slots[i].slot, p));
        if (c) { u.add(c.id); res[i] = c; }
      }
      return u.size === pool.length ? res : null;
    };
    let res = place(flexOrder, rest);
    if (!res) { // fallback: keep original assignment
      return o;
    }
    for (const i of flex) if (res[i]) out[i] = { slot: slots[i].slot, id: res[i].id, pts: res[i].pts, ...(res[i].tie ? { tie: res[i].tie } : {}) };
    // any dedicated slot left empty but originally filled -> fallback
    if (out.some((s, i) => slots[i].id && !s.id)) return o;
    return { ...o, slots: out };
  };
})(typeof window !== 'undefined' ? window : globalThis);
