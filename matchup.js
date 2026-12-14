/* Sleeper-style matchup detail view for the BBL page. */
(function () {
  const B = window.BBL;
  const X = { proj: {}, games: {}, loading: {}, stats: {}, byes: null };
  const POS = ['QB', 'RB', 'WR', 'TE', 'K', 'DEF'];
  const ALL_TEAMS = ['ARI','ATL','BAL','BUF','CAR','CHI','CIN','CLE','DAL','DEN','DET','GB','HOU','IND','JAX','KC','LAC','LAR','LV','MIA','MIN','NE','NO','NYG','NYJ','PHI','PIT','SEA','SF','TB','TEN','WAS'];
  const norm = (t) => (t === 'WSH' ? 'WAS' : t === 'LAR' ? 'LAR' : t);

  async function getJSON(url) { const r = await fetch(url); if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }

  async function loadWeek(week, scoringFor) {
    const jobs = [];
    if (true) jobs.push((async () => {
      try {
        const q = POS.map((p) => 'position[]=' + p).join('&');
        const arr = await getJSON(`https://api.sleeper.app/projections/nfl/2026/${week}?season_type=regular&${q}`);
        const m = {};
        arr.forEach((p) => { m[p.player_id] = p; });
        X.proj[week] = m;
      } catch (e) { X.proj[week] = null; }
    })());
    jobs.push((async () => {
      try {
        const sb = await getJSON(`https://api.sleeper.app/scores/nfl/regular/2026/${week}`);
        const g = {};
        (sb || []).forEach((gm) => {
          const m = gm.metadata || {};
          const st = gm.status === 'complete' ? 'post' : gm.status === 'in_game' ? 'in' : 'pre';
          const info = { state: st, detail: m.quarter || '', period: Number(m.quarter_num) || 0, clock: m.time_remaining || '', ot: !!m.is_overtime || /OT/.test(m.quarter || ''),
            home: norm(m.home_team), away: norm(m.away_team), hs: Number(m.home_score) || 0, as: Number(m.away_score) || 0, date: m.date_time || gm.date };
          if (info.home) g[info.home] = info;
          if (info.away) g[info.away] = info;
        });
        if ((sb || []).length) ALL_TEAMS.forEach((t) => { if (!g[t]) g[t] = { bye: true }; });
        X.games[week] = g;
      } catch (e) { if (!X.games[week]) X.games[week] = null; }
    })());
    jobs.push((async () => {
      try {
        const arr = await getJSON(`https://api.sleeper.app/stats/nfl/2026/${week}?season_type=regular`);
        const m = {}; (arr || []).forEach((p) => { m[p.player_id] = p.stats || {}; });
        X.stats[week] = m;
      } catch (e) { if (!X.stats[week]) X.stats[week] = null; }
    })());
    if (!X.byes) jobs.push((async () => {
      try {
        const sch = await getJSON('https://api.sleeper.app/schedule/nfl/regular/2026');
        const byWeek = {}; const all = new Set();
        (sch || []).forEach((g) => { (byWeek[g.week] = byWeek[g.week] || new Set()).add(norm(g.home)).add(norm(g.away)); all.add(norm(g.home)); all.add(norm(g.away)); });
        const byes = {};
        Object.keys(byWeek).forEach((w) => all.forEach((t) => { if (!byWeek[w].has(t) && byes[t] == null) byes[t] = Number(w); }));
        X.byes = byes;
      } catch (e) { /* bye weeks optional */ }
    })());
    await Promise.all(jobs);
  }

  // Stat line: [{v, l}] only nonzero, in Sleeper's order.
  function statLine(week, id, pos) {
    const all = X.stats[week]; if (!all) return null;
    const s = all[id]; if (!s) return [];
    const n = (k) => Number(s[k]) || 0;
    const out = [];
    const add = (v, l, txt) => { if (v) out.push({ v: txt != null ? txt : String(Math.round(v * 10) / 10), l }); };
    if (pos === 'DEF') {
      add(n('sack'), 'SACK'); add(n('int'), 'INT'); add(n('fum_rec'), 'FR');
      add(n('def_td') + n('def_st_td') + n('st_td'), 'TD');
      if (s.pts_allow != null) out.push({ v: String(n('pts_allow')), l: 'PA' });
      return out;
    }
    if (pos === 'K') {
      if (n('fga') || n('fgm')) out.push({ v: `${n('fgm')}/${n('fga')}`, l: 'FG' });
      add(n('fgm_lng'), 'LNG');
      if (n('xpa') || n('xpm')) out.push({ v: `${n('xpm')}/${n('xpa')}`, l: 'XP' });
      return out;
    }
    if (n('pass_att') || n('pass_cmp')) out.push({ v: `${n('pass_cmp')}/${n('pass_att')}`, l: 'CMP' });
    add(n('pass_yd'), 'YD'); add(n('pass_td'), 'TD'); add(n('pass_int'), 'INT');
    add(n('rush_att'), 'CAR'); add(n('rush_yd'), 'YD'); add(n('rush_td'), 'TD');
    add(n('rec'), 'REC'); add(n('rec_tgt'), 'TGT'); add(n('rec_yd'), 'YD'); add(n('rec_td'), 'TD');
    add(n('fum_lost'), 'FUM');
    return out;
  }
  function byeOf(team) { return X.byes ? X.byes[team] : null; }

  function projPts(week, id, scoring) {
    const m = X.proj[week]; if (!m || !scoring) return null;
    const p = m[id]; if (!p || !p.stats) return null;
    let s = 0, any = false;
    for (const k in p.stats) { if (scoring[k] && typeof p.stats[k] === 'number') { s += scoring[k] * p.stats[k]; any = true; } }
    return any || p.stats.pts_ppr != null ? Math.round(s * 100) / 100 : null;
  }
  // ---- Live projections (Sleeper-style) ----
  // liveProj: value used for TEAM projected totals.
  //   game final      -> actual points
  //   game live       -> actual so far + pregame projection x fraction of game remaining (never below actual)
  //   not started     -> pregame projection
  //   bye / OUT / IR / PUP / suspended -> 0 (unless the game is final, where actual points win)
  // displayProj: value shown in grey under a player's points.
  //   final -> pregame projection (as Sleeper shows); live / not started -> liveProj.
  const OUT = ['Out', 'IR', 'PUP', 'Sus', 'NA', 'DNR', 'COV'];
  function clockSecs(c) { const m = /^(\d+):(\d\d)$/.exec(String(c || '').trim()); return m ? (+m[1]) * 60 + (+m[2]) : null; }
  function remainingFraction(gi) {
    const p = gi.period || 0;
    if (gi.ot || p > 4) return 0; // overtime: treat as essentially done for projection purposes
    const cs = clockSecs(gi.clock);
    if (/half/i.test(gi.detail || '')) return 0.5;
    if (p >= 1 && p <= 4 && cs != null) return Math.max(0, Math.min(1, ((4 - p) * 900 + cs) / 3600));
    if (p >= 1 && p <= 4) return (4 - p + 0.5) / 4; // clock unknown: middle of the current quarter
    return 1;
  }
  function gameOf(week, team) { const g = X.games[week]; return g ? g[team] : undefined; }
  function liveProj(week, id, team, actual, scoring, pre) {
    const gi = gameOf(week, team);
    const act = Number(actual) || 0;
    if (gi && gi.state === 'post') return Math.round(act * 100) / 100;
    const inj = injury(week, id);
    if ((gi && gi.bye) || (inj && OUT.includes(inj))) return gi && gi.state === 'in' ? Math.round(act * 100) / 100 : 0; // live: keep points already scored
    if (pre == null) return null;
    if (gi && gi.state === 'in') return Math.round(Math.max(act, act + pre * remainingFraction(gi)) * 100) / 100;
    return pre; // not started, or game status unknown
  }
  function displayProj(week, id, team, actual, scoring) {
    const pre = projPts(week, id, scoring);
    const gi = gameOf(week, team);
    if (gi && gi.state === 'post') return pre;
    return liveProj(week, id, team, actual, scoring, pre);
  }

  function injury(week, id) { const m = X.proj[week]; const p = m && m[id]; return p && p.player ? p.player.injury_status : null; }

  B.MV = { statLine, byeOf, X, loadWeek, projPts, injury, norm, liveProj, displayProj, remainingFraction };
})();
