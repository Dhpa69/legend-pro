(function () {
  const API = 'https://api.sleeper.app/v1';
  const APP_VERSION = (document.querySelector('meta[name="app-version"]') || {}).content || '';
  const B = window.BBL;
  const data = { state: null, leagues: {} };
  B.LEAGUES.forEach((L) => (data.leagues[L.id] = { users: null, rosters: null, league: null, matchups: {} }));
  let C = null, players = {}, tab = 'bracket', viewWeek = null, lastOk = null, timer = null, loading = false;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => (n == null ? '' : Number(n).toFixed(2));

  async function j(path) {
    const r = await fetch(API + path, { cache: 'no-store' });
    if (!r.ok) throw new Error(path + ' ' + r.status);
    return r.json();
  }
  function weeksToFetch(first) {
    const cur = B.currentWeek(data.state);
    if (first) return Array.from({ length: 17 }, (_, i) => i + 1);
    const ws = [];
    for (let w = Math.max(1, Math.min(cur, 18) - 1); w <= Math.min(cur, 17); w++) ws.push(w);
    return ws;
  }
  function setBusy(on) { const b = $('#refresh'); if (!b) return; b.classList.toggle('busy', on); b.disabled = on; b.setAttribute('aria-busy', on ? 'true' : 'false'); const l = b.querySelector('.rl'); if (l) l.textContent = on ? 'Refreshing…' : 'Refresh'; }
  // ---- version check: reload when a new build is deployed (Safari caches files for up to 10 min) ----
  async function checkVersion() {
    try {
      const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) return;
      const v = (await r.json()).version;
      if (!v || !APP_VERSION || v === APP_VERSION) return;
      const key = 'bbl-reloaded-for';
      if (sessionStorage.getItem(key) === v) return; // already tried for this version: no reload loop
      sessionStorage.setItem(key, v);
      const u = new URL(location.href); u.searchParams.set('v', v); // new URL so the cached index.html is bypassed
      location.replace(u.toString());
    } catch (e) { /* offline: ignore */ }
  }
  async function load(first) {
    if (loading) return; loading = true; setBusy(true);
    checkVersion();
    try {
      data.state = await j('/state/nfl');
      const jobs = [];
      for (const L of B.LEAGUES) {
        const d = data.leagues[L.id];
        if (first || !d.users) {
          jobs.push(j(`/league/${L.id}/users`).then((x) => (d.users = x)));
        }
        jobs.push(j(`/league/${L.id}/rosters`).then((x) => (d.rosters = x)));
        jobs.push(j(`/league/${L.id}`).then((x) => (d.league = x)));
        for (let w = 1; w <= 17; w++) jobs.push(j(`/league/${L.id}/matchups/${w}`).then((x) => (d.matchups[w] = x || [])));
      }
      const res = await Promise.allSettled(jobs);
      const failed = res.filter((r) => r.status === 'rejected').length;
      C = B.compute(data);
      if (viewWeek == null) viewWeek = Math.min(Math.max(C.week, 1), 17);
      lastOk = new Date();
      $('#err').hidden = !failed;
      if (failed) $('#err').textContent = `Couldn't reach Sleeper for ${failed} request(s). Showing the last good data, tap Refresh to try again.`;
      if (MV) { const w = MV.week; B.MV.loadWeek(w).then(() => { if (MV) render(); }); }
      else if (tab === 'matchups' && viewWeek && B.weekStatus(data, viewWeek) !== 'final') { B.MV.loadWeek(viewWeek).then(() => { if (!MV && tab === 'matchups') render(); }); } // refresh list-card projections
      render();
    } catch (e) {
      $('#err').hidden = false;
      $('#err').textContent = "Couldn't reach Sleeper. " + (C ? 'Showing the last good data, ' : '') + 'tap Refresh to try again.';
    } finally { loading = false; setBusy(false); }
  }

  function roundOfWeek(w) { return w <= 13 ? (w === 13 ? 'Regular season finale' : 'Regular season') : (B.ROUND_NAMES[w] || 'Season complete'); }
  function header() {
    const w = C.week;
    const wk = w > 17 ? 'Season complete' : 'Week ' + w;
    $('#eyebrow').textContent = '2026 SEASON · ' + wk.toUpperCase();
    $('#roundline').textContent = w > 17 ? 'Final results · 24 teams · 3 divisions · best ball' : `${roundOfWeek(w)} · 24 teams · 3 divisions · best ball. Live from Sleeper.`;
    const live = w <= 17 && B.weekStatus(data, w) === 'live';
    $('#live').hidden = !live;
    $('#updated').textContent = lastOk ? 'Last updated ' + lastOk.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : 'Loading…';
  }
  const teamName = (t) => `<span class="tn">${esc(t.teamName)}</span><span class="on_">${esc(t.owner)} · <span style="color:${t.color}">${esc(t.division)}</span></span>`;

  let listProj = false; // true only while rendering the Matchups tab list
  const projLoading = {};
  function side(g, which, seedTxt) {
    const t = g[which], s = which === 'a' ? g.sa : g.sb, o = which === 'a' ? g.sb : g.sa;
    if (!t) return `<div class="side tbd"><span class="seed">${esc(seedTxt || '')}</span><div class="who"><span class="tn">TBD</span><span class="on_">${esc(which === 'a' ? g.labelA : g.labelB)}</span></div><span class="sc"></span></div>`;
    let cls = '';
    if (g.status === 'final') cls = g.winner === t ? 'w' : 'l';
    else if (g.status === 'live') cls = s > o ? 'lead' : s < o ? 'trail' : '';
    const sc = g.status === 'upcoming' ? '' : fmt(s);
    // Matchup list cards (not the bracket): for weeks not final, show the team's highest projected total under the score.
    const pj = listProj && g.status !== 'final' ? projTotal(t, g.week) : null;
    const scHtml = pj == null ? `<span class="sc">${sc}</span>` : `<span class="scs"><span class="sc">${sc || '—'}</span><span class="scp">${fmt(pj)} proj</span></span>`;
    return `<div class="side ${cls}" data-team="${esc(t.key)}" data-week="${g.week}"><span class="seed">${esc(seedTxt || '')}</span><div class="who">${teamName(t)}</div>${scHtml}</div>`;
  }
  function statusTxt(g) { return g.status === 'live' ? '<span class="st live">● LIVE</span>' : g.status === 'final' ? '<span class="st final">FINAL' + (g.tieBreak ? ' · tie → higher seed' : '') + '</span>' : '<span class="st">NOT STARTED</span>'; }
  function seedOf(t, w) { if (!t || w <= 13) return ''; return w >= 15 && t.eliteSeed ? '#' + t.eliteSeed : t.divSeed ? '#' + t.divSeed : ''; }
  function gameCard(g, title) {
    const sa = g.a ? seedOf(g.a, g.week) : '', sb = g.b ? seedOf(g.b, g.week) : '';
    return `<div class="game"><div class="hdr"><span>${esc(title || '')}</span>${statusTxt(g)}</div>${side(g, 'a', sa)}${side(g, 'b', sb)}</div>`;
  }

  function renderBracket() {
    const br = C.bracket; let h = '';
    if (br.places) h += `<div class="champ"><div class="muted small">BBL CHAMPION</div><div class="big">🏆 ${esc(br.places[0].teamName)}</div><div class="muted">${esc(br.places[0].owner)} · 2nd ${esc(br.places[1].teamName)} · 3rd ${esc(br.places[2].teamName)} · 4th ${esc(br.places[3].teamName)}</div></div>`;
    h += `<p class="hint">Swipe across rounds on a phone. Tap a team to see its best-ball player points.</p><div class="bracket">`;
    h += `<section class="round"><h3>Division Playoffs <small>Wk 14</small></h3><div class="games">` + br.rounds[14].map((g) => gameCard(g, g.division)).join('') + `</div></section>`;
    let e = `<section class="round"><h3>Elite Six <small>Wk 15</small></h3><div class="games">`;
    e += br.byes.map((t, i) => `<div class="bye"><span class="muted small">BYE · ELITE #${i + 1}</span><br>${t ? `<span class="clickable" data-team="${esc(t.key)}" data-week="15">${teamName(t)}</span><span class="muted small">Total PF ${fmt(t.cumPF)}</span>` : '<span class="muted"><i>TBD</i></span>'}</div>`).join('');
    e += br.rounds[15].map((g) => gameCard(g, g.id === 'E-3v6' ? 'Elite #3 vs #6' : 'Elite #4 vs #5')).join('') + '</div></section>';
    h += e;
    h += `<section class="round"><h3>Final Four <small>Wk 16</small></h3><div class="games">` + br.rounds[16].map((g) => gameCard(g, g.id === 'F4-A' ? '#1 vs lowest seed' : '#2 vs other')).join('') + `</div></section>`;
    h += `<section class="round"><h3>Championship <small>Wk 17</small></h3><div class="games">` + br.rounds[17].map((g) => gameCard(g, g.title)).join('') + `</div></section>`;
    h += '</div>';
    if (br.elite) h += `<div class="card"><h3>Elite Six reseed</h3><table><tr><th>#</th><th>Team</th><th>Total PF</th></tr>${br.elite.map((x) => `<tr><td class="rk">${x.seed}</td><td class="tm">${teamName(x.team)}</td><td>${fmt(x.cumPF)}</td></tr>`).join('')}</table><p class="hint" style="margin:8px 0 0">Total PF = weeks 1–13 points for${B.ELITE_RESEED_INCLUDE_WEEK14 ? ' + week 14 score' : ''}.</p></div>`;
    return h;
  }

  function renderMatchups() {
    listProj = true;
    try { return renderMatchupsList(); } finally { listProj = false; }
  }
  function renderMatchupsList() {
    if (B.weekStatus(data, viewWeek) !== 'final' && B.MV.X.proj[viewWeek] === undefined && !projLoading[viewWeek]) {
      const pw = viewWeek; projLoading[pw] = true;
      B.MV.loadWeek(pw).then(() => { projLoading[pw] = false; if (!MV && tab === 'matchups') render(); });
    }
    const w = viewWeek, st = B.weekStatus(data, w);
    let h = `<div class="weeknav"><button class="iconbtn" id="wprev" aria-label="Previous week">‹</button><b>Week ${w}</b><button class="iconbtn" id="wnext" aria-label="Next week">›</button></div>`;
    h += `<p class="hint" style="text-align:center">${esc(roundOfWeek(w))} · ${st === 'live' ? 'live' : st === 'final' ? 'final' : 'not started'}</p>`;
    if (w >= 14) {
      const gs = C.bracket.rounds[w];
      if (w === 15) h += C.bracket.byes.map((t, i) => `<div class="bye"><span class="muted small">BYE · ELITE #${i + 1}</span><br>${t ? teamName(t) : '<i class="muted">TBD</i>'}</div>`).join('');
      h += gs.map((g) => gameCard(g, g.title || g.division || (w === 15 ? (g.id === 'E-3v6' ? 'Elite #3 vs #6' : 'Elite #4 vs #5') : g.id === 'F4-A' ? '#1 vs lowest seed' : '#2 vs other'))).join('');
      return h;
    }
    h += '<div class="grid3">';
    for (const L of B.LEAGUES) {
      const ms = data.leagues[L.id].matchups[w] || [];
      const groups = {};
      ms.forEach((m) => m.matchup_id != null && (groups[m.matchup_id] = groups[m.matchup_id] || []).push(m));
      h += `<div><h3><span class="dot" style="background:${L.color}"></span>${esc(L.name)}</h3>`;
      Object.keys(groups).sort((a, b) => a - b).forEach((id) => {
        const [x, y] = groups[id]; if (!y) return;
        const a = C.teams[B.key(L.id, x.roster_id)], b = C.teams[B.key(L.id, y.roster_id)];
        const g = { a, b, week: w, status: st, sa: a ? B.weekScore(data, a, w) : B.ptsOf(x), sb: b ? B.weekScore(data, b, w) : B.ptsOf(y) };
        if (st === 'final') { g.winner = g.sa > g.sb ? a : g.sb > g.sa ? b : null; }
        h += gameCard(g, '');
      });
      h += '</div>';
    }
    return h + '</div>';
  }

  function renderStandings() {
    const done = B.weekStatus(data, 13) === 'final';
    let h = `<p class="hint">Weeks 1–13. Top 4 in each division make the playoffs (Q). Tiebreakers: record, then points for, then points against.${done ? '' : ' Standings are not final yet.'}</p><div class="grid3">`;
    for (const L of B.LEAGUES) {
      const rows = C.byDiv[L.id] || [];
      h += `<div class="card"><h3><span class="dot" style="background:${L.color}"></span>${esc(L.name)}</h3><table><tr><th>#</th><th>Team</th><th>W-L${rows.some((r) => r.t) ? '-T' : ''}</th><th>PF</th><th>PA</th></tr>`;
      rows.forEach((r) => {
        h += `<tr class="${r.seed ? 'q' : 'out'}${r.rank === 5 ? ' cut' : ''} clickable" data-team="${esc(r.team.key)}" data-week="${lastScoredWeek()}"><td class="rk">${r.rank}</td><td class="tm"><span class="tn"><span class="tnm">${esc(r.team.teamName)}</span>${r.seed ? '<span class="badge">Q</span>' : ''}</span><span class="on_">${esc(r.team.owner)}</span></td><td class="rec">${r.w}-${r.l}${r.t ? '-' + r.t : ''}</td><td class="num">${fmt(r.pf)}</td><td class="num">${fmt(r.pa)}</td></tr>`;
      });
      h += '</table></div>';
    }
    return h + '</div>';
  }

  function lastScoredWeek() { let w = Math.min(C.week, 17); while (w > 1 && B.weekStatus(data, w) === 'upcoming') w--; return w; }
  function sheetStats(id, w) {
    const p = pinfo(id); const pos = String(p[1] || '').split('/')[0];
    const gl = gameLine(w, id);
    if (gl.state === 'pre' || gl.state === 'bye') return '';
    const st = B.MV.statLine(w, id, pos);
    if (!st || !st.length) return '';
    return `<div class="pst ts">${st.map((x) => `<span class="stt"><b>${esc(x.v)}</b> <small>${esc(x.l)}</small></span>`).join('<span class="stc">, </span>')}</div>`;
  }
  function openTeam(k, w) {
    const t = C.teams[k]; if (!t) return;
    w = Math.min(Math.max(Number(w) || 1, 1), 17);
    const e = B.weekEntry(data, t, w), st = B.weekStatus(data, w);
    if (B.MV.X.proj[w] === undefined) B.MV.loadWeek(w).then(() => { if (!$('#sheet').hidden && $('#sheetbody').dataset.k === k) openTeam(k, w); }); // injury status for bench ordering
    const lg = data.leagues[t.leagueId].league;
    const slots = ((lg && lg.roster_positions) || []).filter((p) => p !== 'BN' && p !== 'IR' && p !== 'TAXI');
    const nm = (id) => { const p = players[id]; return p ? `${esc(p[0])} <small>${esc(p[1])}${p[2] ? ' · ' + esc(p[2]) : ''}</small>` : `Player ${esc(id)}`; };
    let h = `<h2>${esc(t.teamName)}</h2><div class="muted">${esc(t.owner)} · ${esc(t.division)}</div>`;
    h += `<div class="weeknav" style="margin-top:10px"><button class="iconbtn" data-team="${esc(k)}" data-week="${w - 1}" ${w <= 1 ? 'disabled' : ''}>‹</button><b>Week ${w}</b><button class="iconbtn" data-team="${esc(k)}" data-week="${w + 1}" ${w >= 17 ? 'disabled' : ''}>›</button></div>`;
    if (!e || st === 'upcoming') {
      h += `<p class="muted">Week ${w} has not started. Roster:</p>`;
      h += (t.players || []).map((id) => `<div class="pl"><span class="nm">${nm(id)}</span></div>`).join('');
    } else {
      const pp = e.players_points || {};
      const o = B.optimalFor(data, t, e);
      let starters, bench;
      if (o) { starters = B.arrangeSlots(o, posArr).slots.map((x) => [x.slot, x.id, x.pts]); bench = o.bench.map((p) => p.id); }
      else { const st0 = e.starters || [], sp0 = e.starters_points || []; starters = st0.map((id, i) => [slots[i] || '', id, sp0[i] != null ? sp0[i] : pp[id] || 0]); bench = (e.players || []).filter((id) => !st0.includes(id)); }
      bench = sortBench(bench, t, w);
      const total = B.weekScore(data, t, w);
      h += `<p><span class="sc" style="font-size:30px">${fmt(total)}</span> <span class="muted small">${st === 'live' ? '● live' : 'final'} · ${o ? 'optimal best-ball lineup, computed from player points' : 'best-ball lineup from Sleeper'}</span></p>`;
      h += starters.map(([slot, id, p]) => `<div class="pl"><span class="pos">${esc(slot)}</span><span class="nm">${!id || id === '0' ? '<i class="muted">Empty</i>' : nm(id)}</span><span class="pp">${id && id !== '0' ? fmt(p) : ''}</span></div>${id && id !== '0' ? sheetStats(id, w) : ''}`).join('');
      if (bench.length) h += `<div class="muted small" style="margin:12px 0 4px">BENCH (not counted)</div>` + bench.map((id) => `<div class="pl bn"><span class="pos">BN</span><span class="nm">${nm(id)}</span><span class="pp">${fmt(pp[id] || 0)}</span></div>${sheetStats(id, w)}`).join('');
    }
    $('#sheetbody').innerHTML = h; $('#sheet').hidden = false;
  }

  // ---------- Sleeper-style matchup detail view ----------
  let MV = null; // { week, a, b, title }
  const mvOpenBench = { all: false };
  const f2 = (n) => (n == null ? '' : Number(n).toFixed(2));
  const pinfo = (id) => players[id] || [id, '', ''];
  function shortName(id) {
    const p = pinfo(id); const nm = p[0] || id;
    if (p[1] === 'DEF' || /^[A-Z]{2,3}$/.test(id)) return nm.toUpperCase();
    const parts = nm.split(' ');
    if (parts.length < 2) return nm.toUpperCase();
    return (parts[0][0] + '. ' + parts.slice(1).join(' ')).toUpperCase();
  }
  function posColor(pos) { return ({ QB: '#e879c7', RB: '#2dd4bf', WR: '#fb923c', TE: '#a78bfa', K: '#facc15', DEF: '#94a3b8' })[pos] || '#a3a3a3'; }
  function injTag(week, id) {
    const s = B.MV.injury(week, id); if (!s) return '';
    const ab = { Questionable: 'Q', Doubtful: 'D', Out: 'O', IR: 'IR', PUP: 'PUP', Sus: 'SUS', NA: 'NA' }[s] || s[0];
    return `<span class="inj">${esc(ab)}</span>`;
  }
  function gameLine(week, id) {
    const g = B.MV.X.games[week]; const team = B.MV.norm(pinfo(id)[2] || id);
    if (!g) return { txt: '', state: 'unknown' };
    const gi = g[team];
    if (!gi) return { txt: '', state: 'unknown' };
    if (gi.bye) return { txt: 'Bye', state: 'bye' };
    const home = gi.home === team; const opp = home ? gi.away : gi.home;
    const at = home ? 'vs ' : '@ ';
    if (gi.state === 'post') {
      const mine = home ? gi.hs : gi.as, theirs = home ? gi.as : gi.hs;
      const r = mine > theirs ? 'W' : mine < theirs ? 'L' : 'T';
      const ot = gi.ot ? '/OT' : '';
      const col = r === 'W' ? '#4ade80' : r === 'L' ? '#f87171' : '#9aa4b2';
      return { html: `${r} ${mine}-${theirs}${ot ? ' OT' : ''} ${home ? 'vs' : '@'} <span style="color:${col}">${esc(opp)}</span>`, txt: '', state: 'post' };
    }
    if (gi.state === 'in') {
      const q = gi.period > 4 ? 'OT' : 'Q' + gi.period;
      return { txt: `${q}, ${gi.clock} ${gi.as}-${gi.hs} ${gi.away} @ ${gi.home}`, state: 'in' };
    }
    const d = new Date(gi.date);
    return { txt: d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' }) + ` ${at}${opp}`, state: 'pre' };
  }
  function scoringOf(team) { const lg = data.leagues[team.leagueId].league; return lg && lg.scoring_settings; }

  const posArr = (id) => { const p = players[id]; return p && p[1] ? String(p[1]).split('/') : []; };
  function lineupOf(team, week) {
    const e = B.weekEntry(data, team, week);
    const o = e ? B.optimalFor(data, team, e) : null;
    return { e, o: o ? B.arrangeSlots(o, posArr) : o };
  }
  // Live projected points for one player (team-total rules; see matchup.js liveProj).
  function liveP(team, week, id) {
    const e = B.weekEntry(data, team, week);
    const act = e && e.players_points ? e.players_points[id] : 0;
    const pre = B.MV.projPts(week, id, scoringOf(team));
    return B.MV.liveProj(week, id, B.MV.norm(pinfo(id)[2] || id), act, scoringOf(team), pre);
  }
  // Max-projection lineup: best-ball optimal lineup chosen on LIVE projected points (same slot rules), so a bench player with a
  // higher live projection is projected into the lineup. Returns { lp, o } (o arranged for display) or null if projections aren't loaded.
  function projLineup(team, week) {
    const e = B.weekEntry(data, team, week);
    if (!e || !B.MV.X.proj[week]) return null;
    const lg = data.leagues[team.leagueId].league; if (!lg) return null;
    const lp = {};
    // A player with no Sleeper projection counts 0, so one missing projection never hides the whole team projection.
    (e.players || []).forEach((id) => { const v = liveP(team, week, id); lp[id] = v == null ? 0 : v; });
    const posOf = (id) => { const p = players[id]; return p && p[1] ? String(p[1]).split('/') : []; };
    const o = B.optimalLineup({ players: e.players, players_points: lp }, lg.roster_positions, posOf);
    return { lp, o: B.arrangeSlots(o, posOf) };
  }
  // Displayed lineup for weeks not final: optimal best-ball lineup on ACTUAL points first, ties broken by highest live projected
  // points. Before kickoff (all actual 0) this is exactly the highest-projected lineup; once a player scores he moves up, so the
  // displayed starters' actual points equal the live team score, while unplayed slots still show the highest-projected players.
  // Slot pts / total stay actual points. Returns null if projections aren't loaded (caller falls back to the actual lineup).
  function liveLineup(team, week) {
    const pl = projLineup(team, week);
    const e = B.weekEntry(data, team, week);
    if (!pl || !e) return null;
    const lg = data.leagues[team.leagueId].league; if (!lg) return null;
    const slots = lg.roster_positions.filter((x) => !['BN', 'IR', 'TAXI'].includes(x));
    const posOf = (id) => { // same unknown-position fallback as B.optimalFor
      const p = players[id]; if (p && p[1]) return String(p[1]).split('/').filter(Boolean);
      const i = (e.starters || []).indexOf(id);
      return i >= 0 && slots[i] ? (slots[i] === 'SUPER_FLEX' ? ['QB'] : slots[i] === 'FLEX' || slots[i] === 'WRRB_FLEX' || slots[i] === 'REC_FLEX' ? ['WR'] : [slots[i]]) : [];
    };
    const o = B.optimalLineupLex({ players: e.players, players_points: e.players_points || {} }, lg.roster_positions, posOf, pl.lp);
    return B.arrangeSlots(o, posOf);
  }
  // Team projected total = the highest projected total over all eligible lineups (the max-projection lineup's total).
  function projTotal(team, week) {
    const pl = projLineup(team, week);
    return pl ? Math.round(pl.o.total * 100) / 100 : null;
  }

  function playerBlock(team, week, id, side, started) {
    if (!id || id === '0') return `<div class="pb ${side}"><div class="pn muted">Empty</div></div>`;
    const e = B.weekEntry(data, team, week);
    const pp = (e && e.players_points) || {};
    const gl = gameLine(week, id);
    const p = pinfo(id); const pos = (p[1] || '').split('/')[0];
    const pts = pp[id];
    const notPlayed = gl.state === 'pre' || gl.state === 'bye';
    const ptsTxt = notPlayed && !(pts > 0) ? '—' : f2(pts || 0);
    const pj = B.MV.displayProj(week, id, B.MV.norm(p[2] || id), pts, scoringOf(team));
    const bye = B.MV.byeOf(B.MV.norm(p[2] || id));
    const stats = notPlayed ? null : B.MV.statLine(week, id, pos);
    const statHtml = stats && stats.length ? `<div class="pst">${stats.map((x) => `<span class="stt"><b>${esc(x.v)}</b> <small>${esc(x.l)}</small></span>`).join('<span class="stc">, </span>')}</div>` : '';
    return `<div class="pb ${side} ${gl.state === 'in' ? 'liveg' : ''}">
      <div class="pn">${esc(shortName(id))}${injTag(week, id)}</div>
      <div class="pm"><span style="color:${posColor(pos)}">${esc(pos)}</span>${p[2] ? ' - ' + esc(p[2]) : ''}${bye ? ` (${bye})` : ''}</div>
      <div class="pg">${gl.html != null ? gl.html : esc(gl.txt)}</div>
      ${statHtml}
    </div>
    <div class="ps ${side}"><div class="pp2 ${ptsTxt === '—' ? 'muted' : ''}">${ptsTxt}</div>${pj != null ? `<div class="pj ${gl.state === 'in' && (pts || 0) < pj ? 'behind' : ''}">${f2(pj)}</div>` : ''}</div>`;
  }

  function avatar(team) {
    const ini = (team.teamName || '?').replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase();
    return `<div class="av" style="border-color:${team.color}">${team.avatar ? `<img src="https://sleepercdn.com/avatars/thumbs/${esc(team.avatar)}" alt="" onerror="this.remove()">` : ''}<span>${esc(ini)}</span></div>`;
  }

  // Bench order: active players first (position QB, RB, WR, TE, K, DEF, then points desc), then Questionable/Doubtful,
  // then IR / OUT / PUP / suspended / NA always at the very bottom.
  const POS_ORDER = { QB: 0, RB: 1, WR: 2, TE: 3, K: 4, DEF: 5 };
  const OUT_SET = ['Out', 'IR', 'PUP', 'Sus', 'NA', 'DNR', 'COV'];
  function injGroup(week, id) { const s = B.MV.injury(week, id); if (!s) return 0; if (OUT_SET.includes(s)) return 2; return 1; }
  function sortBench(ids, team, week) {
    const e = B.weekEntry(data, team, week); const pp = (e && e.players_points) || {};
    const pk = (id) => { const p = String(pinfo(id)[1] || '').split('/')[0]; return p in POS_ORDER ? POS_ORDER[p] : 9; };
    return ids.slice().sort((x, y) => injGroup(week, x) - injGroup(week, y) || pk(x) - pk(y) || (pp[y] || 0) - (pp[x] || 0) || String(x).localeCompare(String(y)));
  }
  function renderMV() {
    const { week, a, b } = MV;
    const st = B.weekStatus(data, week);
    // Weeks not final: starters = optimal on ACTUAL points, ties broken by live projection (see liveLineup), so players move up
    // as they score while unplayed slots show the highest-projected players. Final weeks keep the optimal lineup on actual points.
    const useProj = st !== 'final';
    const view = (t) => { const base = lineupOf(t, week); if (!useProj) return base; const o = liveLineup(t, week); return o ? { e: base.e, o, proj: true } : base; };
    const la = view(a), lb = b ? view(b) : null;
    const projView = !!(la.proj || (lb && lb.proj));
    const sa = st === 'upcoming' ? null : B.weekScore(data, a, week), sb = b && st !== 'upcoming' ? B.weekScore(data, b, week) : null;
    const pa = projTotal(a, week), pb = b ? projTotal(b, week) : null;
    const started = st !== 'upcoming';
    let h = `<div class="mv">`;
    h += `<div class="mvtop"><button class="pill" id="mvback">‹ All Matchups</button><span class="mvtitle">${esc(MV.title || '')}</span><span class="mvst ${st}">${st === 'live' ? '● LIVE' : st === 'final' ? 'FINAL' : 'NOT STARTED'}</span></div>`;
    // header
    const teamHead = (t, s, p, right) => `<div class="mh ${right ? 'r' : ''}">${right ? '' : avatar(t)}<div class="mht"><div class="mhn">${esc(t.teamName)}</div><div class="mho">${esc(t.owner)} · ${esc(t.division)}</div><div class="mhs">${s == null ? '—' : f2(s)}</div>${p != null ? `<div class="mhp">${f2(p)} proj</div>` : ''}</div>${right ? avatar(t) : ''}</div>`;
    h += `<div class="mhead">${teamHead(a, sa, pa, false)}${b ? teamHead(b, sb, pb, true) : '<div class="mh r"><div class="mht"><div class="mhn muted">BYE</div></div></div>'}</div>`;
    if (b) {
      let lp, label;
      if (pa != null && pb != null && pa + pb > 0) { lp = Math.round((100 * pa) / (pa + pb)); label = 'Projected share'; }
      else if (sa != null && sb != null && sa + sb > 0) { lp = Math.round((100 * sa) / (sa + sb)); label = 'Score share'; }
      if (lp != null) {
        if (st === 'final') { lp = sa > sb ? 100 : sa < sb ? 0 : 50; label = 'Final'; }
        h += `<div class="wp"><div class="wpl"><span>${lp}%</span><span class="muted">${label}</span><span>${100 - lp}%</span></div><div class="wpbar"><i style="width:${lp}%"></i></div></div>`;
      }
    }
    h += `<div class="mvpills"><span class="pill wk"><button id="mvprev" ${week <= 1 ? 'disabled' : ''}>‹</button> Week ${week} <button id="mvnext" ${week >= 17 ? 'disabled' : ''}>›</button></span><button class="pill" id="mvall">All Matchups</button></div>`;
    // rows
    const slots = la.o ? la.o.slots : null;
    if (!la.e) h += `<p class="muted">No data for week ${week}.</p>`;
    else if (!slots) h += `<p class="muted">Lineup unavailable.</p>`;
    else {
      h += `<div class="rows">`;
      slots.forEach((sl, i) => {
        const rs = lb && lb.o ? lb.o.slots[i] : null;
        const badge = sl.slot === 'FLEX' ? 'WRT' : sl.slot === 'SUPER_FLEX' ? 'Q/W/R/T' : sl.slot;
        h += `<div class="row"><div class="half l">${playerBlock(a, week, sl.id, 'l')}</div><div class="slotb">${esc(badge)}</div><div class="half r">${b && rs ? playerBlock(b, week, rs.id, 'r') : ''}</div></div>`;
      });
      h += `</div>`;
      // ONE combined bench dropdown. Each side lists its own bench in one continuous column: row i = left side's i-th vs right side's i-th,
      // so there are no blank cells except at the bottom of the shorter side.
      const bA = sortBench(la.o.bench.map((p) => p.id), a, week), bB = b && lb && lb.o ? sortBench(lb.o.bench.map((p) => p.id), b, week) : [];
      if (bA.length || bB.length) {
        let s = `<div class="benches"><button class="benchbtn" data-bench="all">${mvOpenBench.all ? '▾' : '▸'} Bench (${bA.length}${b ? ' vs ' + bB.length : ''})</button>`;
        if (mvOpenBench.all) for (let i = 0; i < Math.max(bA.length, bB.length); i++) {
          s += `<div class="row bench"><div class="half l">${bA[i] ? playerBlock(a, week, bA[i], 'l') : ''}</div><div class="slotb bn">BN</div><div class="half r">${bB[i] && b ? playerBlock(b, week, bB[i], 'r') : ''}</div></div>`;
        }
        h += s + '</div>';
      }
      h += `<p class="hint" style="margin-top:10px">${projView ? 'Starters update live as players score actual points (best ball, highest actual points first), and the highest projections fill the slots of players who have not played, recomputed on every refresh.' : 'Starters are the auto-picked optimal best-ball lineup, recomputed on every refresh.'} Grey numbers under players are Sleeper's pregame projections (Rotowire, scored with this league's scoring); for players still playing or not started they are live projections. The header projection is live: finished players count their actual points, others their live or remaining projection, using the lineup with the highest projected total. "Projected share" is each team's share of the two projected totals, not a true win probability.</p>`;
    }
    h += `</div>`;
    return h;
  }

  function findOpponent(team, week) {
    if (week >= 14) {
      const br = C.bracket;
      for (const g of br.rounds[week] || []) { if (g.a === team) return { opp: g.b, title: g.title || g.division || '' }; if (g.b === team) return { opp: g.a, title: g.title || g.division || '' }; }
      if (week === 15 && br.byes.includes(team)) return { opp: null, title: 'Elite Six bye' };
      return { opp: null, title: '' , none: true };
    }
    const ms = data.leagues[team.leagueId].matchups[week] || [];
    const me = ms.find((m) => m.roster_id === team.rosterId);
    const op = me && me.matchup_id != null ? ms.find((m) => m.matchup_id === me.matchup_id && m.roster_id !== team.rosterId) : null;
    return { opp: op ? C.teams[B.key(team.leagueId, op.roster_id)] : null, title: team.division };
  }
  async function openMV(teamKey, week, leftKey) {
    let t = C.teams[teamKey]; if (!t) return;
    week = Math.min(Math.max(Number(week) || 1, 1), 17);
    let f = findOpponent(t, week);
    let a = t, b = f.opp;
    if (leftKey && b && b.key === leftKey) { a = b; b = t; }
    MV = { week, a, b, title: f.title || a.division, leftKey: a.key };
    $('#sheet').hidden = true; $('#sheetbody').dataset.k = '';
    tab = 'matchups'; viewWeek = week;
    render();
    window.scrollTo(0, 0);
    await B.MV.loadWeek(week);
    if (MV) render();
  }
  function closeMV() { MV = null; tab = 'matchups'; setHash(); render(); window.scrollTo(0, 0); }

  function render() {
    if (!C) return;
    header();
    if (MV) { $('#view').innerHTML = renderMV(); document.querySelector('.seg').style.display='none'; return; }
    document.querySelector('.seg').style.display='';
    document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    $('#view').innerHTML = tab === 'bracket' ? renderBracket() : tab === 'matchups' ? renderMatchups() : renderStandings();
    const p = $('#wprev'), n = $('#wnext');
    if (p) { p.disabled = viewWeek <= 1; p.onclick = () => { viewWeek--; setHash(); render(); }; }
    if (n) { n.disabled = viewWeek >= 17; n.onclick = () => { viewWeek++; setHash(); render(); }; }
    if (!$('#sheet').hidden && $('#sheetbody').dataset.k) openTeam($('#sheetbody').dataset.k, $('#sheetbody').dataset.w);
  }
  function setHash() { history.replaceState(null, '', '#' + tab + (tab === 'matchups' && viewWeek ? '/' + viewWeek : '')); }
  function readHash() {
    const [t, w] = location.hash.replace('#', '').split('/');
    if (['bracket', 'matchups', 'standings'].includes(t)) tab = t;
    if (w && +w >= 1 && +w <= 17) viewWeek = +w;
  }

  document.addEventListener('click', (ev) => {
    const b = ev.target.closest('.seg button');
    if (b) { tab = b.dataset.tab; setHash(); render(); return; }
    if (ev.target.closest('#mvback') || ev.target.closest('#mvall')) { closeMV(); return; }
    if (MV && (ev.target.closest('#mvprev') || ev.target.closest('#mvnext'))) {
      const nw = MV.week + (ev.target.closest('#mvprev') ? -1 : 1); if (nw < 1 || nw > 17) return;
      openMV(MV.leftKey, nw, MV.leftKey); return;
    }
    const bb = ev.target.closest('[data-bench]');
    if (bb) { mvOpenBench.all = !mvOpenBench.all; render(); return; }
    const t = ev.target.closest('[data-team]');
    if (t && !t.disabled && t.closest('.game, .bye')) { openMV(t.dataset.team, t.dataset.week); return; }
    if (t && !t.disabled) { $('#sheetbody').dataset.k = t.dataset.team; $('#sheetbody').dataset.w = t.dataset.week; openTeam(t.dataset.team, t.dataset.week); return; }
    if (ev.target.id === 'sheet' || ev.target.id === 'sheetclose') { $('#sheet').hidden = true; $('#sheetbody').dataset.k = ''; }
  });
  $('#refresh').onclick = () => load(false);
  function startTimer() { clearInterval(timer); timer = setInterval(() => { if (document.visibilityState === 'visible') load(false); }, 60000); }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && lastOk && Date.now() - lastOk > 55000) load(false); });

  readHash();
  fetch('players.json?v=' + encodeURIComponent(APP_VERSION)).then((r) => r.json()).then((p) => { players = p; window.BBL_PLAYERS = p; if (C) C = B.compute(data); render(); }).catch(() => {});
  load(true).then(() => { if (!location.hash && C && C.week < 14) tab = 'standings'; render(); });
  startTimer();
})();
