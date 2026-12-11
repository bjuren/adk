// Årdal Dartklubb – turneringsapp
import * as L from './logic.js';
import { db, save, getT, getP, replaceDb, resetDb } from './store.js';
import { actions, ui, $, $$, esc, pname, num, dash, toast, modal, closeModal, go, today, fmtDate } from './ui.js';
import { viewMatch, scorerKey } from './scorer.js';
import * as Gm from './games.js';
import * as X from './export.js';
import * as S from './sync.js';

const app = $('#app');
const BEST_OF = [1, 3, 5, 7, 9, 11, 13];

/* ================================================================== */
/* Ruting                                                              */
/* ================================================================== */

function render() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  const [route, a, b] = parts;
  let html;
  let full = false;
  if (route === 'new') html = viewNew();
  else if (route === 't' && getT(a)) html = viewTournament(getT(a), b);
  else if (route === 'play') {
    if (a === 'setup') html = Gm.viewSetup(b);
    else if (a === 'highscore') html = Gm.viewHighscore();
    else if (a === 'run') {
      html = Gm.viewRun();
      full = !!db.play?.active && db.play.active.kind !== 'x01';
    } else html = Gm.viewPlayMenu();
  } else if (route === 'm' && (a === 'local' ? db.play?.active?.t : getT(a))) {
    const t = a === 'local' ? db.play.active.t : getT(a);
    const m = t.matches.find((x) => x.id === b);
    html = m ? viewMatch(t, m) : viewTournament(t);
    full = !!m && m.status === 'live' && (!m.device || m.device === S.getDeviceId());
  } else if (route === 'players') html = viewPlayers();
  else if (route === 'p' && getP(a)) html = viewPlayer(getP(a));
  else if (route === 'settings') html = viewSettings();
  else if (route === 'board') html = viewBoard();
  else html = viewHome();

  document.body.classList.toggle('fullscreen', full);
  const active = route === 'players' || route === 'p' ? 'players' : route === 'settings' ? 'settings' : route === 'board' ? 'board' : route === 'play' ? 'play' : 'home';
  app.innerHTML = (full ? '' : header(active)) + `<main>${html}</main>`;
}
ui.render = render;

function header(active) {
  const link = (href, key, label) => `<a href="${href}" class="${active === key ? 'on' : ''}">${label}</a>`;
  return `
  <header class="topbar">
    <a class="brand" href="#/"><img src="icons/icon.svg" alt=""><span>Årdal Dartklubb</span></a>
    ${S.syncBadge()}
    <nav>
      ${S.getBoard() ? link('#/board', 'board', `Brett ${S.getBoard()}`) : ''}
      ${link('#/', 'home', 'Turneringer')}
      ${link('#/play', 'play', 'Spill')}
      ${link('#/players', 'players', 'Spillere')}
      ${link('#/settings', 'settings', 'Innstillinger')}
    </nav>
  </header>`;
}

/* ================================================================== */
/* Forside – turneringer                                               */
/* ================================================================== */

function tournamentStatus(t) {
  if (L.finalStandings(t)) return ['Ferdig', 'done'];
  if (t.monrad) return ['Monrad', 'live'];
  return ['Gruppespill', 'live'];
}

function viewHome() {
  const list = [...db.tournaments].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.created - a.created);
  return `
  <section class="page">
    <div class="page-head">
      <h1>Turneringer</h1>
      ${S.role() !== 'guest' ? '<button class="btn primary" data-action="new-t">+ Ny turnering</button>' : ''}
    </div>
    ${S.getBoard() ? `<a class="card highlight row between board-banner" href="#/board"><span>Dette nettbrettet er <b>Brett ${S.getBoard()}</b></span><span class="btn primary">Gå til brettet →</span></a>` : ''}
    ${!db.players.length ? `<div class="card empty"><p>Start med å legge inn klubbens spillere.</p><a class="btn primary" href="#/players">Legg til spillere</a></div>` : ''}
    ${list.length ? `<div class="cards">${list.map((t) => {
      const [label, cls] = tournamentStatus(t);
      const done = t.matches.filter((m) => m.status === 'done').length;
      const total = t.matches.filter((m) => m.status !== 'bye').length;
      const fs = L.finalStandings(t);
      return `
      <a class="card tcard" href="#/t/${t.id}">
        <div class="row between"><span class="badge ${cls}">${label}</span><span class="muted">${fmtDate(t.date)}</span></div>
        <h2>${esc(t.name)}</h2>
        <p class="muted">${t.playerIds.length} spillere · ${t.startScore} · ${done}/${total} kamper</p>
        ${fs ? `<p class="winner">🏆 ${esc(pname(fs[0]))}</p>` : ''}
      </a>`;
    }).join('')}</div>` : db.players.length ? '<p class="muted">Ingen turneringer ennå.</p>' : ''}
  </section>`;
}

actions['new-t'] = () => {
  draft = null;
  go('#/new');
};

/* ================================================================== */
/* Ny turnering                                                        */
/* ================================================================== */

let draft = null;

function newDraft() {
  return {
    name: 'Internturnering',
    date: today(),
    startScore: 501,
    playerIds: [],
    numGroups: 0,
    groupsTouched: false,
    groupLegs: 3,
    groupDraw: 'random',
    advance: 0,
    playoff: 'monrad',
    monradDraw: 'seed',
    monradLegs: [3, 3, 3, 3, 5, 5, 5],
    boards: 2,
    groups: null,
  };
}

function autoGroups(n) {
  if (n < 6) return n >= 3 ? 1 : 0;
  return Math.ceil(n / 5);
}

function viewNew() {
  if (!draft) draft = newDraft();
  const d = draft;
  const n = d.playerIds.length;
  if (!d.groupsTouched) d.numGroups = autoGroups(n);
  const maxGroups = Math.max(0, Math.floor(n / 2));
  if (d.numGroups > maxGroups) d.numGroups = maxGroups;
  if (!d.numGroups) d.playoff = 'monrad';
  const q = d.playoff === 'monrad' ? L.qualifiedCount(n, d.numGroups, d.advance) : 0;
  const rounds = q >= 2 ? L.monradRounds(q) : 0;
  const size = L.nextPow2(Math.max(2, q));

  const opt = (val, cur, label) => `<option value="${val}" ${String(val) === String(cur) ? 'selected' : ''}>${label}</option>`;
  const selected = d.playerIds.map((id) => getP(id)).filter(Boolean);
  const unselected = db.players.filter((p) => !d.playerIds.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name, 'nb'));

  const groupSizes = d.numGroups
    ? (() => {
        const base = Math.floor(n / d.numGroups);
        const extra = n % d.numGroups;
        return extra ? `${extra} grupper à ${base + 1} og ${d.numGroups - extra} à ${base}` : `${d.numGroups} grupper à ${base}`;
      })()
    : '';

  return `
  <section class="page">
    <div class="page-head"><h1>Ny turnering</h1><a class="btn ghost" href="#/">Avbryt</a></div>

    <div class="card">
      <h2>1. Detaljer</h2>
      <div class="form-grid">
        <label>Navn<input data-bind="name" value="${esc(d.name)}"></label>
        <label>Dato<input type="date" data-bind="date" value="${d.date}"></label>
        <label>Spill
          <select data-bind="startScore" data-type="num">${[301, 501, 701].map((v) => opt(v, d.startScore, `${v} (double out)`)).join('')}</select>
        </label>
        <label>Antall brett
          <select data-bind="boards" data-type="num">${[1, 2, 3, 4, 5, 6, 7, 8].map((v) => opt(v, d.boards, `${v} brett`)).join('')}</select>
        </label>
      </div>
    </div>

    <div class="card">
      <h2>2. Spillere <span class="pill">${n} valgt</span></h2>
      <div class="pick">
        <div>
          <div class="row gap">
            <input type="search" id="pick-search" placeholder="Søk eller skriv nytt navn…" autocomplete="off">
            <button class="btn" data-action="pick-add">+ Ny</button>
          </div>
          <div class="chips" id="pick-list">
            ${unselected.map((p) => `<button class="chip" data-action="pick" data-id="${p.id}" data-name="${esc(p.name.toLowerCase())}">${esc(p.name)}</button>`).join('') || '<p class="muted">Alle spillere er valgt.</p>'}
          </div>
          <div class="row gap small">
            <button class="btn ghost sm" data-action="pick-all">Velg alle</button>
            <button class="btn ghost sm" data-action="pick-none">Fjern alle</button>
          </div>
        </div>
        <div>
          <p class="muted small">Påmeldte (rekkefølgen brukes som seeding):</p>
          <ol class="seedlist">
            ${selected.map((p, i) => `<li><span>${esc(p.name)}</span>
              <span class="row">
                <button class="icon" data-action="seed-up" data-i="${i}" ${i === 0 ? 'disabled' : ''}>↑</button>
                <button class="icon" data-action="seed-down" data-i="${i}" ${i === n - 1 ? 'disabled' : ''}>↓</button>
                <button class="icon" data-action="unpick" data-id="${p.id}">✕</button>
              </span></li>`).join('')}
          </ol>
        </div>
      </div>
    </div>

    <div class="card">
      <h2>3. Format</h2>
      <div class="form-grid">
        <label>Antall grupper
          <select data-bind="numGroups" data-type="num" data-touch="groupsTouched">
            ${opt(0, d.numGroups, 'Ingen gruppespill – rett til Monrad')}
            ${Array.from({ length: maxGroups }, (_, i) => opt(i + 1, d.numGroups, `${i + 1} gruppe${i ? 'r' : ''}`)).join('')}
          </select>
          <small>${groupSizes}</small>
        </label>
        ${d.numGroups ? `
        <label>Legs i gruppespill
          <select data-bind="groupLegs" data-type="num">${BEST_OF.map((v) => opt(v, d.groupLegs, `Best of ${v} (først til ${L.legsToWin(v)})`)).join('')}</select>
        </label>
        <label>Gruppetrekning
          <select data-bind="groupDraw">${opt('random', d.groupDraw, 'Tilfeldig')}${opt('seeded', d.groupDraw, 'Seedet (slange etter rekkefølge)')}</select>
        </label>
        <label>Etter gruppespill
          <select data-bind="playoff">${opt('monrad', d.playoff, 'Monrad-sluttspill')}${opt('none', d.playoff, 'Ferdig etter gruppespill')}</select>
        </label>
        ${d.playoff === 'monrad' ? `
        <label>Videre til Monrad
          <select data-bind="advance" data-type="num">${opt(0, d.advance, 'Alle spillere')}${[1, 2, 3, 4].map((v) => opt(v, d.advance, `Topp ${v} fra hver gruppe`)).join('')}</select>
        </label>` : ''}` : ''}
        ${d.playoff === 'monrad' ? `
        <label>Trekning Monrad runde 1
          <select data-bind="monradDraw">
            ${opt('seed', d.monradDraw, d.numGroups ? 'Etter gruppeplassering (1 mot siste)' : 'Etter seeding (1 mot siste)')}
            ${opt('random', d.monradDraw, 'Tilfeldig trekning')}
          </select>
        </label>` : ''}
      </div>
      ${d.playoff === 'monrad' && rounds ? `
        <h3>Legs per Monrad-runde <span class="muted small">(${q} spillere → ${size}-plassers Monrad, ${rounds} runder${size > q ? `, ${size - q} walkover` : ''})</span></h3>
        <div class="legs-grid">
          ${Array.from({ length: rounds }, (_, i) => `
          <label>Runde ${i + 1}${i === rounds - 1 ? ' (finale)' : ''}
            <select data-bind="monradLegs.${i}" data-type="num">${BEST_OF.map((v) => opt(v, d.monradLegs[i] ?? 3, `Best of ${v}`)).join('')}</select>
          </label>`).join('')}
        </div>` : ''}
    </div>

    ${d.groups ? `
    <div class="card">
      <h2>4. Gruppetrekning</h2>
      <div class="groups-preview">
        ${d.groups.map((g) => `<div><h3>Gruppe ${g.name}</h3><ol>${g.playerIds.map((id) => `<li>${esc(pname(id))}</li>`).join('')}</ol></div>`).join('')}
      </div>
      <div class="row gap">
        <button class="btn" data-action="draw-groups">↻ Trekk på nytt</button>
        <button class="btn primary big" data-action="create-t">Start turnering</button>
      </div>
    </div>` : `
    <div class="row gap end">
      ${d.numGroups
        ? `<button class="btn primary big" data-action="draw-groups" ${n < 2 ? 'disabled' : ''}>Trekk grupper</button>`
        : `<button class="btn primary big" data-action="create-t" ${n < 2 ? 'disabled' : ''}>Start turnering</button>`}
    </div>`}
  </section>`;
}

function draftChanged() {
  if (draft) draft.groups = null;
}

actions['pick'] = (el) => {
  draft.playerIds.push(el.dataset.id);
  draftChanged();
  render();
  $('#pick-search')?.focus();
};
actions['unpick'] = (el) => {
  draft.playerIds = draft.playerIds.filter((id) => id !== el.dataset.id);
  draftChanged();
  render();
};
actions['pick-all'] = () => {
  for (const p of db.players) if (!draft.playerIds.includes(p.id)) draft.playerIds.push(p.id);
  draftChanged();
  render();
};
actions['pick-none'] = () => {
  draft.playerIds = [];
  draftChanged();
  render();
};
actions['pick-add'] = () => {
  const name = $('#pick-search').value.trim();
  if (!name) return toast('Skriv navnet i søkefeltet først');
  const p = addPlayer(name);
  if (!p) return;
  draft.playerIds.push(p.id);
  draftChanged();
  render();
  $('#pick-search')?.focus();
};
const moveSeed = (i, dir) => {
  const a = draft.playerIds;
  [a[i], a[i + dir]] = [a[i + dir], a[i]];
  draftChanged();
  render();
};
actions['seed-up'] = (el) => moveSeed(Number(el.dataset.i), -1);
actions['seed-down'] = (el) => moveSeed(Number(el.dataset.i), 1);

actions['draw-groups'] = () => {
  if (draft.playerIds.length < 2) return;
  draft.groups = L.distributeGroups(draft.playerIds, draft.numGroups, draft.groupDraw);
  render();
};

actions['create-t'] = () => {
  const d = draft;
  if (d.playerIds.length < 2) return toast('Velg minst to spillere', 'bad');
  if (d.numGroups && !d.groups) d.groups = L.distributeGroups(d.playerIds, d.numGroups, d.groupDraw);
  const t = {
    id: L.uid(),
    created: Date.now(),
    name: d.name.trim() || 'Internturnering',
    date: d.date || today(),
    startScore: d.startScore,
    pin: L.genPin(),
    boards: d.boards || 1,
    playerIds: [...d.playerIds],
    config: {
      numGroups: d.numGroups,
      groupLegs: d.groupLegs,
      groupDraw: d.groupDraw,
      advance: d.advance,
      playoff: d.numGroups ? d.playoff : 'monrad',
      monradDraw: d.monradDraw,
      monradLegs: [...d.monradLegs],
    },
    groups: d.groups || [],
    matches: [],
    monrad: null,
  };
  if (t.groups.length) t.matches = L.createGroupMatches(t.groups, d.groupLegs);
  else L.startMonrad(t);
  db.tournaments.push(t);
  save();
  draft = null;
  go(`#/t/${t.id}`);
};

/* ================================================================== */
/* Turnering                                                           */
/* ================================================================== */

let statSort = { key: 'place', dir: 1 };

function viewTournament(t, tab) {
  if (t.monrad) L.resolveMonrad(t);
  const fs = L.finalStandings(t);
  const tabs = [];
  if (S.syncEnabled() || S.getBoard() || (t.boards || 1) > 1) tabs.push(['boards', 'Brett']);
  if (t.groups.length) tabs.push(['groups', 'Grupper']);
  if (t.config.playoff === 'monrad') tabs.push(['monrad', 'Monrad']);
  tabs.push(['stats', 'Statistikk'], ['result', 'Resultat'], ['export', 'Eksport']);
  if (!tab || !tabs.some(([k]) => k === tab)) tab = fs ? 'result' : t.monrad ? 'monrad' : t.groups.length ? 'groups' : tabs[0][0];
  const [label, cls] = tournamentStatus(t);

  let body = '';
  if (tab === 'boards') body = tabBoards(t);
  else if (tab === 'groups') body = tabGroups(t);
  else if (tab === 'monrad') body = tabMonrad(t);
  else if (tab === 'stats') body = tabStats(t);
  else if (tab === 'result') body = tabResult(t, fs);
  else body = tabExport(t);

  return `
  <section class="page wide">
    <div class="page-head">
      <div>
        <p class="eyebrow"><span class="badge ${cls}">${label}</span> ${fmtDate(t.date)} · ${t.startScore} · ${t.playerIds.length} spillere</p>
        <h1>${esc(t.name)}</h1>
      </div>
      <div class="row gap head-actions">
        ${t.pin ? `
        <details class="pinbox" ${t.matches.some((m) => m.status !== 'pending' && m.status !== 'bye') ? '' : 'open'}>
          <summary>PIN <b>${esc(t.pin)}</b></summary>
          <div class="pinbody">
            <div class="pin">${esc(t.pin)}</div>
            <p>Brett-nettbrettene velger <b>${esc(t.name)}</b> under Innstillinger → Flere nettbrett og skriver inn denne PIN-en.</p>
            ${S.role() !== 'guest' ? `<button class="btn sm ghost" data-action="new-pin" data-id="${t.id}">Lag ny PIN</button>` : ''}
          </div>
        </details>` : ''}
        ${S.role() !== 'guest' ? `<button class="btn ghost sm" data-action="del-t" data-id="${t.id}">Slett</button>` : ''}
      </div>
    </div>
    <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/t/${t.id}/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</nav>
    ${body}
  </section>`;
}

function matchRow(t, m) {
  const lw = L.legsWon(m);
  const ready = m.p1 && m.p2;
  const done = m.status === 'done' || m.status === 'bye';
  const btn = m.status === 'live' ? 'Fortsett' : done ? 'Vis' : 'Spill';
  const name = (i) => {
    const pid = L.playerAt(m, i);
    const cls = done && m.winner === i ? 'win' : done ? 'lose' : '';
    if (!pid && m.feeders) {
      const f = t.matches.find((x) => x.id === m.feeders[i].m);
      return `<span class="tbd">${m.feeders[i].take === 'w' ? 'Vinner' : 'Taper'} R${f.round}</span>`;
    }
    return `<span class="${cls}">${esc(pname(pid))}</span>`;
  };
  if (m.status === 'bye') {
    return `<div class="mrow bye">${name(0)}<span class="sc">WO</span>${name(1)}<span></span></div>`;
  }
  return `
  <div class="mrow ${m.status}" ${ready ? `data-action="open-m" data-t="${t.id}" data-m="${m.id}"` : ''}>
    ${name(0)}
    <span class="sc">${m.status === 'pending' ? (m.board ? `<small class="bno">Brett ${m.board}</small>` : 'mot') : `${lw[0]} – ${lw[1]}`}${m.status === 'live' && m.board ? `<small class="bno">B${m.board}</small>` : ''}</span>
    ${name(1)}
    ${ready ? `<button class="btn sm ${m.status === 'live' ? 'primary' : done ? 'ghost' : ''}">${btn}</button>` : '<span></span>'}
  </div>`;
}

actions['new-pin'] = (el) => {
  const t = getT(el.dataset.id);
  if (!confirm('Lage ny PIN? Brett-nettbrett som er koblet til, må skrive inn den nye PIN-en.')) return;
  t.pin = L.genPin();
  save();
  render();
};

actions['open-m'] = (el) => go(`#/m/${el.dataset.t}/${el.dataset.m}`);

function tabGroups(t) {
  const gm = t.matches.filter((m) => m.stage === 'group');
  const played = gm.filter((m) => m.status === 'done').length;
  const allDone = played === gm.length;
  const adv = t.config.playoff === 'monrad' ? t.config.advance || Infinity : 0;
  const live = gm.filter((m) => m.status === 'live');
  // Én ledig kamp per gruppe, der ingen av spillerne allerede står i en kamp
  const busy = new Set(live.flatMap((m) => [m.p1, m.p2]));
  const next = [];
  for (const g of t.groups) {
    const m = gm.find((x) => x.group === g.name && x.status === 'pending' && !busy.has(x.p1) && !busy.has(x.p2));
    if (m) {
      next.push(m);
      busy.add(m.p1);
      busy.add(m.p2);
    }
  }

  return `
  ${!allDone ? `
  <div class="card highlight">
    <div class="row between"><h2>Neste kamper</h2><span class="muted">${played} av ${gm.length} spilt</span></div>
    <div class="mlist">${[...live, ...next].map((m) => `<div class="mwrap"><span class="mtag">${m.group}</span>${matchRow(t, m)}</div>`).join('')}</div>
  </div>` : t.config.playoff === 'monrad' && !t.monrad ? `
  <div class="card highlight row between">
    <div><h2>Gruppespillet er ferdig</h2><p class="muted">Trekk Monrad runde 1 ${t.config.monradDraw === 'random' ? '(tilfeldig)' : 'etter gruppeplassering'}.</p></div>
    <button class="btn primary big" data-action="start-monrad" data-t="${t.id}">Trekk Monrad</button>
  </div>` : ''}
  <div class="groups">
    ${t.groups.map((g) => {
      const rows = L.groupStandings(t, g.name);
      return `
      <div class="card group">
        <h2>Gruppe ${g.name}</h2>
        <table class="tbl standings">
          <thead><tr><th>#</th><th class="l">Spiller</th><th>K</th><th>V</th><th>T</th><th>Legs</th><th>+/−</th><th>P</th><th>Snitt</th></tr></thead>
          <tbody>${rows.map((r) => `
            <tr class="${r.rank <= adv ? 'q' : ''}"><td>${r.rank}</td><td class="l">${esc(pname(r.pid))}</td><td>${r.played}</td><td>${r.won}</td><td>${r.lost}</td>
            <td>${r.legsFor}–${r.legsAgainst}</td><td>${r.diff > 0 ? '+' : ''}${r.diff}</td><td><b>${r.pts}</b></td><td>${num(r.avg)}</td></tr>`).join('')}
          </tbody>
        </table>
        <details ${gm.some((m) => m.group === g.name && m.status !== 'done') ? 'open' : ''}>
          <summary>Kamper</summary>
          <div class="mlist">${gm.filter((m) => m.group === g.name).map((m) => matchRow(t, m)).join('')}</div>
        </details>
      </div>`;
    }).join('')}
  </div>`;
}

actions['start-monrad'] = async (el) => {
  const t = getT(el.dataset.t) || curT().t;
  if (!L.groupStageDone(t) || t.monrad) return;
  el.disabled = true;
  const r = await S.startMonradSafe(t);
  if (!r.ok) toast(r.error, 'bad');
  save();
  go(S.getBoard() ? '#/board' : `#/t/${t.id}/monrad`);
};

function curT() {
  const [, id] = location.hash.replace(/^#\/?/, '').split('/');
  return { t: getT(id) };
}

function tabMonrad(t) {
  if (!t.monrad) {
    return `<div class="card empty"><p>Monrad trekkes når gruppespillet er ferdig.</p></div>`;
  }
  const ms = t.matches.filter((m) => m.stage === 'monrad');
  const cols = [];
  for (let r = 1; r <= t.monrad?.rounds; r++) {
    const round = ms.filter((m) => m.round === r && !(m.p1 === L.BYE && m.p2 === L.BYE)).sort((a, b) => a.places[0] - b.places[0] || a.order - b.order);
    const groups = [];
    for (const m of round) {
      const lbl = L.placeLabel(m.places, r === t.monrad?.rounds);
      const last = groups[groups.length - 1];
      if (last && last.lbl === lbl) last.ms.push(m);
      else groups.push({ lbl, ms: [m] });
    }
    cols.push(`
      <div class="mcol">
        <h3>Runde ${r} <span class="muted">· Best of ${ms.find((m) => m.round === r).bestOf}</span></h3>
        ${groups.map((g) => `<div class="mseg ${g.lbl === 'Finale' ? 'final' : ''}"><div class="mseg-l">${g.lbl}</div>${g.ms.map((m) => matchRow(t, m)).join('')}</div>`).join('')}
      </div>`);
  }
  const elim = t.monrad.eliminated?.length;
  return `
    <p class="muted">Monrad: vinnere møter vinnere og tapere møter tapere, til alle plasser er avgjort.${elim ? ` ${elim} spillere ble slått ut i gruppespillet.` : ''}</p>
    <div class="monrad">${cols.join('')}</div>`;
}

function tabStats(t) {
  const st = L.statsFor(t.matches);
  const fs = L.finalStandings(t) || [];
  const rows = t.playerIds.map((pid) => {
    const s = st.get(pid) || L.emptyStats(pid);
    const place = fs.indexOf(pid);
    return {
      pid, s, place: place >= 0 ? place + 1 : 999,
      avg: L.avg3(s.points, s.darts), f9: L.avg3(s.f9Points, s.f9Darts),
    };
  });
  const cols = [
    ['place', '#', (r) => (r.place === 999 ? '' : r.place)],
    ['name', 'Spiller', (r) => esc(pname(r.pid)), 'l'],
    ['played', 'K', (r) => r.s.played],
    ['won', 'V', (r) => r.s.won],
    ['legs', 'Legs', (r) => `${r.s.legsWon}–${r.s.legsLost}`],
    ['avg', '3-pils', (r) => num(r.avg)],
    ['f9', 'Første 9', (r) => num(r.f9)],
    ['t100', '100+', (r) => dash(r.s.t100)],
    ['t140', '140+', (r) => dash(r.s.t140)],
    ['t180', '180', (r) => dash(r.s.t180)],
    ['bestLeg', 'Beste leg', (r) => r.s.bestLeg ?? '–'],
    ['highFinish', 'Høyeste utgang', (r) => dash(r.s.highFinish)],
  ];
  const k = statSort.key;
  const val = (r) => {
    if (k === 'name') return pname(r.pid).toLowerCase();
    if (k === 'place' || k === 'avg' || k === 'f9') return r[k];
    if (k === 'legs') return r.s.legsWon - r.s.legsLost;
    if (k === 'bestLeg') return r.s.bestLeg ?? 999;
    return r.s[k];
  };
  rows.sort((a, b) => {
    const x = val(a);
    const y = val(b);
    return (x < y ? -1 : x > y ? 1 : 0) * statSort.dir;
  });
  return `
  <div class="card scroll-x">
    <table class="tbl stats">
      <thead><tr>${cols.map(([key, lbl, , cls]) => `<th class="${cls || ''} sortable ${k === key ? 'sorted' : ''}" data-action="sort" data-k="${key}">${lbl}${k === key ? (statSort.dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
      <tbody>${rows.map((r) => `<tr>${cols.map(([, , f, cls]) => `<td class="${cls || ''}">${f(r)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table>
  </div>
  <p class="muted small">Bust teller som 0 poeng og 3 piler. Første 9 = snitt på de tre første rundene i hvert leg. Beste leg = færrest piler i et vunnet leg.</p>`;
}

actions['sort'] = (el) => {
  const key = el.dataset.k;
  const lowFirst = ['place', 'name', 'bestLeg'];
  if (statSort.key === key) statSort.dir *= -1;
  else statSort = { key, dir: lowFirst.includes(key) ? 1 : -1 };
  render();
};

function tabResult(t, fs) {
  if (!fs) {
    const total = t.matches.filter((m) => m.status !== 'bye').length;
    const done = t.matches.filter((m) => m.status === 'done').length;
    return `<div class="card empty"><p>Turneringen pågår – ${done} av ${total} kamper er spilt.</p></div>`;
  }
  const medal = ['🥇', '🥈', '🥉'];
  return `
  <div class="card">
    <ol class="placings">
      ${fs.map((pid, i) => `<li class="${i < 3 ? 'top' : ''}"><span class="pl">${medal[i] || i + 1 + '.'}</span><span>${esc(pname(pid))}</span></li>`).join('')}
    </ol>
  </div>
  <div class="row gap"><a class="btn primary" href="#/t/${t.id}/export">Eksporter til Google Sheets</a></div>`;
}

function tabExport(t) {
  const hasUrl = !!db.settings.sheetsUrl;
  return `
  <div class="card">
    <h2>Google Sheets</h2>
    <p>Sender spillerstatistikk, kamper, gruppetabeller og plassering til regnearket ditt – i egne faner for denne turneringen, pluss fanen «Totalt – alle turneringer».</p>
    ${hasUrl
      ? `<button class="btn primary big" data-action="send-sheets">Send til Google Sheets</button>`
      : `<p class="warnbox">Google Sheets er ikke koblet til ennå. <a href="#/settings">Gå til Innstillinger</a>.</p>`}
  </div>
  <div class="card">
    <h2>Last ned / kopier</h2>
    <p class="muted">Alternativ uten oppsett: last ned CSV eller kopier tabellen og lim inn i Google Sheets (Ctrl/Cmd + V).</p>
    <div class="export-grid">
      ${[
        ['stats', 'Spillerstatistikk'],
        ['matches', 'Kamper'],
        ...(t.groups.length ? [['groups', 'Grupper']] : []),
        ['placing', 'Plassering'],
      ].map(([k, l]) => `
        <div class="row between"><span>${l}</span><span class="row gap">
          <button class="btn sm" data-action="copy" data-k="${k}">Kopier</button>
          <button class="btn sm ghost" data-action="csv" data-k="${k}">CSV</button>
        </span></div>`).join('')}
    </div>
  </div>`;
}

function exportRows(t, k) {
  if (k === 'stats') return X.tournamentStatRows(t);
  if (k === 'matches') return X.matchRows(t);
  if (k === 'groups') return X.groupRows(t);
  if (k === 'alltime') return X.allTimeRows();
  return X.placingRows(t);
}

actions['send-sheets'] = async (el) => {
  const { t } = curT();
  el.disabled = true;
  el.textContent = 'Sender…';
  try {
    const r = await X.sendToSheets(X.buildPayload(t));
    toast(r === 'confirmed' ? 'Lagret i Google Sheets ✓' : 'Sendt til Google Sheets', 'good');
  } catch (e) {
    toast(e.message, 'bad');
  }
  el.disabled = false;
  el.textContent = 'Send til Google Sheets';
};

actions['copy'] = async (el) => {
  const { t } = curT();
  try {
    await X.copyTSV(exportRows(t, el.dataset.k));
    toast('Kopiert – lim inn i Google Sheets', 'good');
  } catch {
    toast('Kunne ikke kopiere på denne enheten – bruk CSV', 'bad');
  }
};

actions['csv'] = (el) => {
  const { t } = curT();
  X.downloadCSV(`${X.sheetPrefix(t)} ${el.dataset.k}.csv`, exportRows(t, el.dataset.k));
};

actions['del-t'] = (el) => {
  const t = getT(el.dataset.id);
  if (!confirm(`Slette «${t.name}» med alle kamper og statistikk? Dette kan ikke angres.`)) return;
  db.tournaments = db.tournaments.filter((x) => x.id !== t.id);
  save();
  go('#/');
};

/* ================================================================== */
/* Spillere                                                            */
/* ================================================================== */

function addPlayer(name) {
  name = name.trim().replace(/\s+/g, ' ');
  if (!name) return null;
  if (db.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
    toast(`${name} finnes allerede`, 'bad');
    return null;
  }
  const p = { id: L.uid(), name, created: Date.now() };
  db.players.push(p);
  save();
  return p;
}

function careerStats() {
  const map = new Map();
  const tours = new Map();
  for (const t of db.tournaments) {
    for (const m of t.matches) L.addMatchStats(map, m);
    for (const pid of t.playerIds) tours.set(pid, (tours.get(pid) || 0) + 1);
  }
  return { map, tours };
}

function viewPlayers() {
  const { map, tours } = careerStats();
  const players = [...db.players].sort((a, b) => a.name.localeCompare(b.name, 'nb'));
  return `
  <section class="page">
    <div class="page-head"><h1>Spillere <span class="pill">${players.length}</span></h1></div>
    <form class="card row gap" data-form="add-player">
      <input name="name" placeholder="Navn på ny spiller" autocomplete="off" required>
      <button class="btn primary">Legg til</button>
    </form>
    <div class="card scroll-x">
      <table class="tbl">
        <thead><tr><th class="l">Spiller</th><th>Turn.</th><th>Kamper</th><th>Vunnet</th><th>3-pils</th><th>Første 9</th><th>100+</th><th>140+</th><th>180</th><th>Beste leg</th><th>H.utgang</th></tr></thead>
        <tbody>${players.map((p) => {
          const s = map.get(p.id) || L.emptyStats(p.id);
          return `<tr class="link" data-action="open-p" data-id="${p.id}">
            <td class="l"><b>${esc(p.name)}</b></td><td>${tours.get(p.id) || 0}</td><td>${s.played}</td><td>${s.won}</td>
            <td>${num(L.avg3(s.points, s.darts))}</td><td>${num(L.avg3(s.f9Points, s.f9Darts))}</td>
            <td>${dash(s.t100)}</td><td>${dash(s.t140)}</td><td>${dash(s.t180)}</td><td>${s.bestLeg ?? '–'}</td><td>${dash(s.highFinish)}</td></tr>`;
        }).join('') || '<tr><td colspan="11" class="muted">Ingen spillere ennå.</td></tr>'}</tbody>
      </table>
    </div>
  </section>`;
}

actions['open-p'] = (el) => go(`#/p/${el.dataset.id}`);

function viewPlayer(p) {
  const rows = db.tournaments
    .filter((t) => t.playerIds.includes(p.id))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .map((t) => {
      const s = L.statsFor(t.matches).get(p.id) || L.emptyStats(p.id);
      const fs = L.finalStandings(t);
      const place = fs ? fs.indexOf(p.id) + 1 : null;
      return { t, s, place };
    });
  const { map } = careerStats();
  const s = map.get(p.id) || L.emptyStats(p.id);
  const kpi = (l, v) => `<div class="kpi"><span>${l}</span><b>${v}</b></div>`;
  return `
  <section class="page">
    <a class="btn ghost" href="#/players">← Spillere</a>
    <div class="page-head">
      <h1>${esc(p.name)}</h1>
      <span class="row gap">
        <button class="btn sm" data-action="rename-p" data-id="${p.id}">Endre navn</button>
        <button class="btn sm ghost" data-action="del-p" data-id="${p.id}">Slett</button>
      </span>
    </div>
    <div class="kpis">
      ${kpi('3-pils snitt', num(L.avg3(s.points, s.darts)))}
      ${kpi('Første 9', num(L.avg3(s.f9Points, s.f9Darts)))}
      ${kpi('Kamper', `${s.won}/${s.played}`)}
      ${kpi('100+', s.t100)}${kpi('140+', s.t140)}${kpi('180', s.t180)}
      ${kpi('Beste leg', s.bestLeg ?? '–')}${kpi('Høyeste utgang', s.highFinish || '–')}
    </div>
    <div class="card scroll-x">
      <h2>Turneringer</h2>
      <table class="tbl">
        <thead><tr><th class="l">Turnering</th><th>Dato</th><th>Plass</th><th>K</th><th>V</th><th>3-pils</th><th>F9</th><th>100+</th><th>140+</th><th>180</th><th>Beste leg</th><th>H.utgang</th></tr></thead>
        <tbody>${rows.map(({ t, s: x, place }) => `
          <tr class="link" data-action="go" data-href="#/t/${t.id}"><td class="l">${esc(t.name)}</td><td>${fmtDate(t.date)}</td><td>${place || '–'}</td><td>${x.played}</td><td>${x.won}</td>
          <td>${num(L.avg3(x.points, x.darts))}</td><td>${num(L.avg3(x.f9Points, x.f9Darts))}</td><td>${dash(x.t100)}</td><td>${dash(x.t140)}</td><td>${dash(x.t180)}</td><td>${x.bestLeg ?? '–'}</td><td>${dash(x.highFinish)}</td></tr>`).join('') || '<tr><td colspan="12" class="muted">Ikke spilt noen turneringer ennå.</td></tr>'}
        </tbody>
      </table>
    </div>
  </section>`;
}

actions['go'] = (el) => go(el.dataset.href);

actions['rename-p'] = (el) => {
  const p = getP(el.dataset.id);
  const name = prompt('Nytt navn', p.name);
  if (!name || !name.trim()) return;
  if (db.players.some((x) => x.id !== p.id && x.name.toLowerCase() === name.trim().toLowerCase())) return toast('Navnet finnes allerede', 'bad');
  p.name = name.trim();
  save();
  render();
};

actions['del-p'] = (el) => {
  const p = getP(el.dataset.id);
  if (db.tournaments.some((t) => t.playerIds.includes(p.id))) {
    return toast('Spilleren er med i en turnering og kan ikke slettes', 'bad');
  }
  if (!confirm(`Slette ${p.name}?`)) return;
  db.players = db.players.filter((x) => x.id !== p.id);
  save();
  go('#/players');
};

/* ================================================================== */
/* Innstillinger                                                       */
/* ================================================================== */

function viewSettings() {
  return `
  <section class="page narrow">
    <h1>Innstillinger</h1>
    ${syncSection()}
    <form class="card" data-form="settings">
      <h2>Google Sheets</h2>
      <p class="muted">Lim inn nettadressen til Apps Script-webappen (slutter på <code>/exec</code>). Se README i GitHub-repoet for oppsett – det tar ca. 5 minutter.</p>
      <label>Web app-URL<input name="sheetsUrl" value="${esc(db.settings.sheetsUrl)}" placeholder="https://script.google.com/macros/s/…/exec"></label>
      <label>Hemmelig nøkkel (valgfritt, må matche SECRET i skriptet)<input name="secret" value="${esc(db.settings.secret)}"></label>
      <label class="checkline"><input type="checkbox" name="publishResults" ${db.settings.publishResults ? 'checked' : ''}>
        <span>Publiser resultater på klubbens nettside<small>Navn, plasseringer og statistikk fra internturneringene blir synlige for alle. Krever at synk er slått på.</small></span></label>
      <div class="row gap">
        <button class="btn primary">Lagre</button>
        <button type="button" class="btn ghost" data-action="test-sheets">Send test</button>
        <button type="button" class="btn ghost" data-action="send-alltime">Send totalstatistikk</button>
      </div>
    </form>
    <div class="card">
      <h2>Sikkerhetskopi</h2>
      <p class="muted">All data lagres kun på dette nettbrettet. Ta jevnlig sikkerhetskopi – og bruk den til å flytte data til en annen enhet.</p>
      <div class="row gap wrap">
        <button class="btn" data-action="backup">Last ned sikkerhetskopi</button>
        <label class="btn ghost">Gjenopprett fra fil<input type="file" accept=".json,application/json" id="restore" hidden></label>
        <button class="btn ghost danger" data-action="reset">Slett alle data</button>
      </div>
    </div>
  </section>`;
}

actions['test-sheets'] = async () => {
  try {
    const r = await X.sendToSheets({
      secret: db.settings.secret,
      sheets: [{ name: 'Test', rows: [['Tilkobling OK', new Date().toLocaleString('nb-NO')]] }],
    });
    toast(r === 'confirmed' ? 'Tilkobling OK ✓ – sjekk fanen «Test»' : 'Sendt – sjekk fanen «Test» i regnearket', 'good');
  } catch (e) {
    toast(e.message, 'bad');
  }
};

actions['send-alltime'] = async () => {
  try {
    await X.sendToSheets({ secret: db.settings.secret, sheets: [{ name: 'Totalt – alle turneringer', rows: X.allTimeRows() }] });
    toast('Totalstatistikk sendt', 'good');
  } catch (e) {
    toast(e.message, 'bad');
  }
};

actions['backup'] = () => X.download(`adk-sikkerhetskopi-${today()}.json`, JSON.stringify(db, null, 1));

actions['reset'] = () => {
  if (!confirm('Slette ALLE spillere og turneringer på denne enheten?')) return;
  if (prompt('Skriv SLETT for å bekrefte') !== 'SLETT') return;
  resetDb();
  go('#/');
};

/* ================================================================== */
/* Brett – flere nettbrett                                             */
/* ================================================================== */

function stageLabel(t, m) {
  return m.stage === 'group'
    ? `Gruppe ${m.group} · Runde ${m.round}`
    : `Monrad R${m.round} · ${L.placeLabel(m.places, m.round === t.monrad?.rounds)}`;
}

function liveLine(t, m) {
  const ls = L.liveScore(t, m);
  if (!ls) return '';
  const side = (i) => `<span class="${ls.toThrow === i ? 'throwing' : ''}">${esc(pname(L.playerAt(m, i)))} <b>${ls.rem[i]}</b></span>`;
  return `<div class="liveline">${side(0)}<span class="legs">${ls.legs[0]} – ${ls.legs[1]}</span>${side(1)}</div>`;
}

function waitingText(t) {
  if (t.groups.length && !t.monrad && L.groupStageDone(t) && t.config.playoff === 'monrad') {
    return `<p>Gruppespillet er ferdig.</p><button class="btn primary" data-action="start-monrad" data-t="${t.id}">Trekk Monrad</button>`;
  }
  return '<p class="muted">Ingen ledige kamper akkurat nå – spillerne står i andre kamper. Siden oppdateres automatisk.</p>';
}

function viewBoard() {
  const b = S.getBoard();
  if (!b) {
    return `<section class="page narrow"><div class="card empty"><p>Dette nettbrettet er ikke satt opp som et brett.</p><a class="btn primary" href="#/settings">Velg brett</a></div></section>`;
  }
  for (const t of db.tournaments) if (t.monrad) L.resolveMonrad(t);
  const active = db.tournaments.filter((t) => !L.finalStandings(t)).sort((a, c) => (c.date || '').localeCompare(a.date || ''));
  return `
  <section class="page narrow">
    <div class="page-head"><h1>Brett ${b}</h1>${S.syncEnabled() ? '' : '<a class="btn sm ghost" href="#/settings">Synk er av</a>'}</div>
    ${active.length ? active.map((t) => {
      const cur = L.boardMatch(t, b);
      const next = cur ? null : L.nextAvailableMatch(t);
      return `
      <div class="card board-card">
        <p class="eyebrow">${esc(t.name)}</p>
        ${cur ? `
          <p class="muted">${esc(stageLabel(t, cur))} · Best of ${cur.bestOf}</p>
          <h2 class="vs">${esc(pname(cur.p1))} <span>mot</span> ${esc(pname(cur.p2))}</h2>
          ${cur.status === 'live' ? liveLine(t, cur) : ''}
          <div class="row gap">
            <button class="btn primary big" data-action="open-m" data-t="${t.id}" data-m="${cur.id}">${cur.status === 'live' ? 'Fortsett kampen' : 'Start kampen'}</button>
            ${cur.status === 'pending' ? `<button class="btn ghost" data-action="unassign" data-t="${t.id}" data-m="${cur.id}">Gi fra deg</button>` : ''}
          </div>`
        : next ? `
          <p class="muted">Neste ledige kamp · ${esc(stageLabel(t, next))}</p>
          <h2 class="vs">${esc(pname(next.p1))} <span>mot</span> ${esc(pname(next.p2))}</h2>
          <button class="btn primary big" data-action="claim" data-t="${t.id}" data-m="${next.id}">Spill denne kampen på brett ${b}</button>`
        : waitingText(t)}
      </div>`;
    }).join('') : '<div class="card empty"><p>Ingen aktive turneringer.</p><a class="btn primary" href="#/">Turneringer</a></div>'}
  </section>`;
}

function tabBoards(t) {
  const n = Math.max(t.boards || 1, ...t.matches.map((m) => m.board || 0));
  const free = t.matches.filter(L.isPlayable).filter((m) => !m.board).length;
  const live = t.matches.filter((m) => m.status === 'live' && !m.board);
  const boards = Array.from({ length: n }, (_, i) => i + 1).map((b) => {
    const cur = L.boardMatch(t, b);
    return `
    <div class="card boardtile ${cur?.status === 'live' ? 'live' : ''}">
      <div class="row between"><h2>Brett ${b}</h2>${cur ? `<span class="badge ${cur.status === 'live' ? 'live' : ''}">${cur.status === 'live' ? 'Spilles' : 'Klar'}</span>` : '<span class="badge">Ledig</span>'}</div>
      ${cur ? `
        <p class="muted small">${esc(stageLabel(t, cur))} · Bo${cur.bestOf}</p>
        ${cur.status === 'live' ? liveLine(t, cur) : `<p class="vsline">${esc(pname(cur.p1))} <span class="muted">mot</span> ${esc(pname(cur.p2))}</p>`}
        <div class="row gap">
          <button class="btn sm" data-action="open-m" data-t="${t.id}" data-m="${cur.id}">${cur.status === 'live' ? 'Se' : 'Åpne'}</button>
          ${cur.status === 'pending' ? `<button class="btn sm ghost" data-action="unassign" data-t="${t.id}" data-m="${cur.id}">Frigjør</button>` : ''}
        </div>`
      : `<button class="btn sm primary" data-action="assign-next" data-t="${t.id}" data-b="${b}" ${L.finalStandings(t) ? 'disabled' : ''}>Sett opp neste kamp</button>`}
    </div>`;
  });
  return `
  <div class="row between wrap board-head">
    <p class="muted">${free} kamp${free === 1 ? '' : 'er'} klar${free === 1 ? '' : 'e'} til å spilles. Brettene henter selv neste kamp, eller du kan sette dem opp her.</p>
    <span class="row gap"><span class="muted">Antall brett</span>
      <button class="icon" data-action="boards" data-t="${t.id}" data-d="-1">−</button><b>${n}</b>
      <button class="icon" data-action="boards" data-t="${t.id}" data-d="1">+</button></span>
  </div>
  <div class="boardgrid">${boards.join('')}</div>
  ${live.length ? `<div class="card"><h2>Pågår uten brett</h2>${live.map((m) => `<div class="mwrap"><span></span>${matchRow(t, m)}</div>`).join('')}</div>` : ''}
  ${!free && !L.finalStandings(t) ? `<div class="card">${waitingText(t)}</div>` : ''}`;
}

actions['claim'] = async (el) => {
  const t = getT(el.dataset.t);
  const m = t.matches.find((x) => x.id === el.dataset.m);
  el.disabled = true;
  const r = await S.claimMatch(t, m, S.getBoard());
  if (!r.ok) {
    toast(r.error, 'bad');
    render();
    return;
  }
  save();
  go(`#/m/${t.id}/${m.id}`);
};

actions['assign-next'] = async (el) => {
  const t = getT(el.dataset.t);
  const m = L.nextAvailableMatch(t);
  if (!m) return toast('Ingen ledige kamper akkurat nå');
  el.disabled = true;
  const r = await S.claimMatch(t, m, Number(el.dataset.b));
  if (!r.ok) toast(r.error, 'bad');
  else save();
  render();
};

actions['unassign'] = (el) => {
  const t = getT(el.dataset.t);
  const m = t.matches.find((x) => x.id === el.dataset.m);
  if (m.status !== 'pending') return;
  m.board = null;
  save();
  render();
};

actions['boards'] = (el) => {
  const t = getT(el.dataset.t);
  const used = Math.max(0, ...t.matches.filter((m) => m.status !== 'done').map((m) => m.board || 0));
  t.boards = Math.min(12, Math.max(1, used, (t.boards || 1) + Number(el.dataset.d)));
  save();
  render();
};

let activeList = null;
let activeLoading = false;
function loadActive() {
  if (activeLoading) return;
  activeLoading = true;
  S.fetchActiveTournaments()
    .then((l) => (activeList = l))
    .catch(() => (activeList = []))
    .finally(() => {
      activeLoading = false;
      render();
    });
}

function syncSection() {
  const st = S.sync.status;
  const r = S.role();
  const b = S.getBoard();
  const connected = S.syncEnabled() && r !== 'none' && ['online', 'offline', 'connecting'].includes(st);
  const live = { online: 'Tilkoblet ✓', offline: 'Uten nett – endringer sendes når nettet er tilbake.', connecting: 'Kobler til…' }[st] || '';
  let body;
  if (connected && r === 'member') {
    body = `<p><b>Hovednettbrett.</b> ${live} Her lager du turneringer, og PIN-en for hver turnering står øverst i turneringen.</p>
      <button class="btn ghost sm" data-action="disconnect">Koble fra dette nettbrettet</button>`;
  } else if (connected && r === 'guest') {
    const t = getT(S.guestTid());
    body = `<p><b>Brett-nettbrett</b> i <b>${t ? esc(t.name) : 'turneringen'}</b>. ${live}</p>
      <div class="row gap wrap"><button class="btn sm" data-action="switch-t">Bytt turnering</button>
      <button class="btn ghost sm" data-action="disconnect">Koble fra</button></div>`;
  } else {
    if (activeList === null) loadActive();
    const opts = activeList === null
      ? '<option value="">Henter turneringer…</option>'
      : activeList.length
        ? activeList.map((t) => `<option value="${esc(t.id)}">${esc(t.name)} · ${fmtDate(t.date)}</option>`).join('')
        : '<option value="">Ingen aktive turneringer</option>';
    body = `
      ${S.sync.error ? `<p class="warnbox">${esc(S.sync.error)}</p>` : ''}
      <h3>Bli med i en turnering</h3>
      <form class="join-grid" data-form="join-t">
        <label>Turnering<select name="tid" required ${activeList?.length ? '' : 'disabled'}>${opts}</select></label>
        <label>Turnerings-PIN<input name="pin" type="text" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="4 siffer" autocomplete="off" required></label>
        <button class="btn primary" ${activeList?.length ? '' : 'disabled'}>Bli med</button>
      </form>
      <p class="muted small">PIN-en vises på hovednettbrettet, øverst i turneringen. <a href="#/settings" data-action="reload-active">Oppdater listen</a></p>
      <details class="admin-join">
        <summary>Hovednettbrett? Logg inn med admin-PIN</summary>
        <form class="row gap" data-form="connect">
          <input name="pin" type="password" inputmode="numeric" placeholder="Admin-PIN" autocomplete="off" required>
          <button class="btn">Koble til som hovednettbrett</button>
        </form>
        <p class="muted small">Admin-PIN trengs bare på nettbrettet som lager turneringene, og bare første gang.</p>
      </details>`;
  }
  return `
  <div class="card">
    <h2>Flere nettbrett</h2>
    ${body}
    <label class="board-select">Dette nettbrettet er
      <select id="board-select">
        <option value="0" ${!b ? 'selected' : ''}>Hovednettbrett (ikke et fast brett)</option>
        ${Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${b === i + 1 ? 'selected' : ''}>Brett ${i + 1}</option>`).join('')}
      </select>
    </label>
  </div>`;
}

actions['reload-active'] = () => {
  activeList = null;
  render();
};

actions['switch-t'] = () => {
  S.disconnect();
  activeList = null;
  render();
};

actions['disconnect'] = () => {
  if (!confirm('Koble fra? Data på dette nettbrettet blir liggende, men oppdateres ikke lenger fra de andre.')) return;
  S.disconnect();
  activeList = null;
  render();
};

/* ================================================================== */
/* Hendelser                                                           */
/* ================================================================== */

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) {
    e.preventDefault();
    fn(el, e);
  }
});

document.addEventListener('submit', (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if (form.dataset.form === 'add-player') {
    if (addPlayer(data.name)) {
      render();
      $('[data-form="add-player"] input')?.focus();
    }
  } else if (form.dataset.form === 'join-t') {
    const btn = form.querySelector('button');
    btn.disabled = true;
    S.joinTournament(data.tid, data.pin).then((r) => {
      toast(r.ok ? 'Du er med i turneringen ✓' : r.error, r.ok ? 'good' : 'bad');
      if (r.ok) go(S.getBoard() ? '#/board' : `#/t/${data.tid}`);
      else render();
    });
  } else if (form.dataset.form === 'connect') {
    const btn = form.querySelector('button');
    btn.disabled = true;
    S.connect(data.pin).then((r) => {
      toast(r.ok ? 'Tilkoblet ✓' : r.error, r.ok ? 'good' : 'bad');
      render();
    });
  } else if (form.dataset.form === 'settings') {
    db.settings.sheetsUrl = data.sheetsUrl.trim();
    db.settings.secret = data.secret.trim();
    db.settings.publishResults = data.publishResults === 'on';
    save();
    toast('Lagret', 'good');
  }
});

function bindValue(el) {
  if (!draft) return;
  let v = el.value;
  if (el.dataset.type === 'num') v = Number(v);
  const path = el.dataset.bind.split('.');
  if (path.length === 2) draft[path[0]][Number(path[1])] = v;
  else draft[path[0]] = v;
  if (el.dataset.touch) draft[el.dataset.touch] = true;
}

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'pick-search') {
    const q = el.value.trim().toLowerCase();
    for (const c of $$('#pick-list .chip')) c.hidden = q && !c.dataset.name.includes(q);
    return;
  }
  if (el.matches('input[data-bind]')) bindValue(el);
  if (el.matches('input[data-g-name]')) Gm.onSetupChange(el);
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (Gm.onSetupChange(el)) return;
  if (el.matches('select[data-bind]')) {
    bindValue(el);
    draftChanged();
    render();
  }
  if (el.id === 'board-select') {
    S.setBoard(Number(el.value));
    toast(Number(el.value) ? `Dette nettbrettet er nå Brett ${el.value}` : 'Dette er hovednettbrettet', 'good');
    render();
  }
  if (el.id === 'restore' && el.files[0]) {
    el.files[0].text().then((txt) => {
      try {
        const data = JSON.parse(txt);
        if (!confirm(`Erstatte data på denne enheten med sikkerhetskopien (${data.players?.length ?? 0} spillere, ${data.tournaments?.length ?? 0} turneringer)?`)) return;
        replaceDb(data);
        toast('Gjenopprettet', 'good');
        go('#/');
      } catch (err) {
        toast(err.message, 'bad');
      }
    });
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'pick-search') {
    e.preventDefault();
    const first = $$('#pick-list .chip').find((c) => !c.hidden);
    if (first) actions.pick(first);
    else actions['pick-add']();
    return;
  }
  if (e.key === 'Escape') closeModal();
  if (Gm.gamesKey(e)) return;
  scorerKey(e);
});

window.addEventListener('hashchange', () => {
  closeModal();
  render();
  window.scrollTo(0, 0);
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

if (S.getBoard() && (!location.hash || location.hash === '#/')) location.replace('#/board');
render();
S.startSync().then(render);
