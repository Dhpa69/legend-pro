/* Sleeper-style matchup detail view for the BBL page. */
(function () {
  const B = window.BBL;
  const X = { proj: {}, games: {}, loading: {} };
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
    await Promise.all(jobs);
  }

  function projPts(week, id, scoring) {
    const m = X.proj[week]; if (!m || !scoring) return null;
    const p = m[id]; if (!p || !p.stats) return null;
    let s = 0, any = false;
    for (const k in p.stats) { if (scoring[k] && typeof p.stats[k] === 'number') { s += scoring[k] * p.stats[k]; any = true; } }
    return any || p.stats.pts_ppr != null ? Math.round(s * 100) / 100 : null;
  }
  function injury(week, id) { const m = X.proj[week]; const p = m && m[id]; return p && p.player ? p.player.injury_status : null; }

  B.MV = { X, loadWeek, projPts, injury, norm };
})();
