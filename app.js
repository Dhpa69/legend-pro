(function () {
  const API = 'https://api.sleeper.app/v1';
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
  async function load(first) {
    if (loading) return; loading = true; setBusy(true);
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

  function side(g, which, seedTxt) {
    const t = g[which], s = which === 'a' ? g.sa : g.sb, o = which === 'a' ? g.sb : g.sa;
    if (!t) return `<div class="side tbd"><span class="seed">${esc(seedTxt || '')}</span><div class="who"><span class="tn">TBD</span><span class="on_">${esc(which === 'a' ? g.labelA : g.labelB)}</span></div><span class="sc"></span></div>`;
    let cls = '';
    if (g.status === 'final') cls = g.winner === t ? 'w' : 'l';
    else if (g.status === 'live') cls = s > o ? 'lead' : s < o ? 'trail' : '';
    const sc = g.status === 'upcoming' ? '' : fmt(s);
    return `<div class="side ${cls}" data-team="${esc(t.key)}" data-week="${g.week}"><span class="seed">${esc(seedTxt || '')}</span><div class="who">${teamName(t)}</div><span class="sc">${sc}</span></div>`;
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
  function openTeam(k, w) {
    const t = C.teams[k]; if (!t) return;
    w = Math.min(Math.max(Number(w) || 1, 1), 17);
    const e = B.weekEntry(data, t, w), st = B.weekStatus(data, w);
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
      if (o) { starters = o.slots.map((x) => [x.slot, x.id, x.pts]); bench = o.bench.map((p) => p.id); }
      else { const st0 = e.starters || [], sp0 = e.starters_points || []; starters = st0.map((id, i) => [slots[i] || '', id, sp0[i] != null ? sp0[i] : pp[id] || 0]); bench = (e.players || []).filter((id) => !st0.includes(id)); }
      bench.sort((a, b) => (pp[b] || 0) - (pp[a] || 0));
      const total = B.weekScore(data, t, w);
      h += `<p><span class="sc" style="font-size:30px">${fmt(total)}</span> <span class="muted small">${st === 'live' ? '● live' : 'final'} · ${o ? 'optimal best-ball lineup, computed from player points' : 'best-ball lineup from Sleeper'}</span></p>`;
      h += starters.map(([slot, id, p]) => `<div class="pl"><span class="pos">${esc(slot)}</span><span class="nm">${!id || id === '0' ? '<i class="muted">Empty</i>' : nm(id)}</span><span class="pp">${id && id !== '0' ? fmt(p) : ''}</span></div>`).join('');
      if (bench.length) h += `<div class="muted small" style="margin:12px 0 4px">BENCH (not counted)</div>` + bench.map((id) => `<div class="pl bn"><span class="pos">BN</span><span class="nm">${nm(id)}</span><span class="pp">${fmt(pp[id] || 0)}</span></div>`).join('');
    }
    $('#sheetbody').innerHTML = h; $('#sheet').hidden = false;
  }

  function render() {
    if (!C) return;
    header();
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
    const t = ev.target.closest('[data-team]');
    if (t && !t.disabled) { $('#sheetbody').dataset.k = t.dataset.team; $('#sheetbody').dataset.w = t.dataset.week; openTeam(t.dataset.team, t.dataset.week); return; }
    if (ev.target.id === 'sheet' || ev.target.id === 'sheetclose') { $('#sheet').hidden = true; $('#sheetbody').dataset.k = ''; }
  });
  $('#refresh').onclick = () => load(false);
  function startTimer() { clearInterval(timer); timer = setInterval(() => { if (document.visibilityState === 'visible') load(false); }, 60000); }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && lastOk && Date.now() - lastOk > 55000) load(false); });

  readHash();
  fetch('players.json').then((r) => r.json()).then((p) => { players = p; window.BBL_PLAYERS = p; if (C) C = B.compute(data); render(); }).catch(() => {});
  load(true).then(() => { if (!location.hash && C && C.week < 14) tab = 'standings'; render(); });
  startTimer();
})();
