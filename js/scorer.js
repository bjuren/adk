// Scoring på nettbrett – inspirert av DartConnect.
import * as L from './logic.js';
import { db, save, getT } from './store.js';
import { actions, ui, esc, pname, num, toast, modal, closeModal, go, $ } from './ui.js';
import { claimMatch, getBoard, getDeviceId } from './sync.js';
import * as B from './bot.js';
import { localX01Done, rematchX01 } from './games.js';

let input = '';
let activeMatchId = null;
let wakeLock = null;

const QUICK = [26, 41, 45, 60, 81, 85, 100, 140, 180];

function ctx() {
  const [, , tid, mid] = location.hash.split('/');
  const t = tid === 'local' ? db.play?.active?.t : getT(tid);
  const m = t && t.matches.find((x) => x.id === mid);
  return { t, m };
}

function matchTitle(t, m) {
  if (t.local) return `Lokal kamp · Best of ${m.bestOf} · ${t.startScore}`;
  const stage = m.stage === 'group'
    ? `Gruppe ${m.group} · Runde ${m.round}`
    : `Monrad runde ${m.round} · ${L.placeLabel(m.places, m.round === t.monrad?.rounds)}`;
  return `${m.board ? `Brett ${m.board} · ` : ''}${stage} · Best of ${m.bestOf} · ${t.startScore}`;
}

async function keepAwake() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => (wakeLock = null));
    }
  } catch {
    /* ikke støttet */
  }
}

export function viewMatch(t, m) {
  if (activeMatchId !== m.id) {
    activeMatchId = m.id;
    input = '';
  }
  if (m.status === 'done' || m.status === 'bye') return viewSummary(t, m);
  if (m.status === 'pending' || !m.legs.length) return viewStart(t, m);
  if (m.device && m.device !== getDeviceId()) return viewSpectate(t, m);
  keepAwake();
  if (t.local) setTimeout(maybeBot, 0);
  return viewScorer(t, m);
}

/* ---------- Kamp som scores på et annet nettbrett ---------- */
function viewSpectate(t, m) {
  const leg = L.currentLeg(m);
  const lw = L.legsWon(m);
  const side = (i) => `
    <div class="sc-player ${leg && L.toThrow(m, leg) === i ? 'active' : ''}">
      <div class="sc-name">${esc(pname(L.playerAt(m, i)))}</div>
      <div class="sc-legs">${Array.from({ length: L.legsToWin(m.bestOf) }, (_, k) => `<i class="${k < lw[i] ? 'on' : ''}"></i>`).join('')}</div>
      <div class="sc-rem">${leg ? L.remaining(t.startScore, leg, i) : '–'}</div>
    </div>`;
  return `
  <section class="page narrow">
    <button class="btn ghost" data-action="sc-back">← Tilbake</button>
    <p class="eyebrow">${esc(matchTitle(t, m))}</p>
    <p class="warnbox">Denne kampen scores på ${m.board ? `brett ${m.board}` : 'et annet nettbrett'}. Stillingen oppdateres automatisk her.</p>
    <div class="sc-players spectate">${side(0)}${side(1)}</div>
    <button class="btn ghost" data-action="sc-takeover">Ta over scoringen på dette nettbrettet</button>
  </section>`;
}

actions['sc-takeover'] = () => {
  const { m } = ctx();
  if (!confirm('Ta over scoringen? Det andre nettbrettet må slutte å taste for denne kampen.')) return;
  m.device = getDeviceId();
  const b = getBoard();
  if (b) m.board = b;
  persist();
};

/* ---------- Start: hvem kaster først ---------- */
function viewStart(t, m) {
  if (!m.p1 || !m.p2) {
    return `<section class="page"><p class="muted">Motstanderne i denne kampen er ikke klare ennå.</p>
      <button class="btn" data-action="sc-back">← Tilbake</button></section>`;
  }
  const need = L.legsToWin(m.bestOf);
  return `
  <section class="page narrow">
    <button class="btn ghost" data-action="sc-back">← Tilbake</button>
    <p class="eyebrow">${esc(matchTitle(t, m))}</p>
    <h1 class="vs">${esc(pname(m.p1))} <span>mot</span> ${esc(pname(m.p2))}</h1>
    <h2>Hvem kaster først? <span class="muted">(bull-up)</span></h2>
    <div class="start-grid">
      <button class="btn big primary" data-action="sc-start" data-p="0">${esc(pname(m.p1))}</button>
      <button class="btn big primary" data-action="sc-start" data-p="1">${esc(pname(m.p2))}</button>
    </div>
    ${t.local ? '' : `<details class="card manual">
      <summary>Registrer resultat manuelt (uten statistikk)</summary>
      <p class="muted">Først til ${need} legs.</p>
      <div class="manual-row">
        <label>${esc(pname(m.p1))}<input type="number" min="0" max="${need}" id="man-a" inputmode="numeric"></label>
        <label>${esc(pname(m.p2))}<input type="number" min="0" max="${need}" id="man-b" inputmode="numeric"></label>
        <button class="btn" data-action="sc-manual">Lagre</button>
      </div>
    </details>`}
  </section>`;
}

/* ---------- Selve scoringen ---------- */
function viewScorer(t, m) {
  const leg = L.currentLeg(m);
  const p = L.toThrow(m, leg);
  const lw = L.legsWon(m);
  const st = L.statsFor([{ ...m, status: 'done' }]);
  const panel = (i) => {
    const pid = L.playerAt(m, i);
    const rem = L.remaining(t.startScore, leg, i);
    const s = st.get(pid) || L.emptyStats(pid);
    const myVisits = leg.visits.filter((v) => v.p === i);
    const legDarts = myVisits.reduce((a, v) => a + v.darts, 0);
    const route = L.checkoutRoute(rem);
    const last = myVisits.slice(-6).reverse();
    return `
    <div class="sc-player ${p === i ? 'active' : ''}">
      <div class="sc-name">${leg.starter === i ? '<span class="dot" title="Startet leg"></span>' : ''}${esc(pname(pid))}</div>
      <div class="sc-legs">${Array.from({ length: L.legsToWin(m.bestOf) }, (_, k) => `<i class="${k < lw[i] ? 'on' : ''}"></i>`).join('')}</div>
      <div class="sc-rem">${rem}</div>
      <div class="sc-route">${route ? route.join(' · ') : '&nbsp;'}</div>
      <div class="sc-meta"><span>Snitt <b>${num(L.avg3(s.points, s.darts))}</b></span><span>Piler <b>${legDarts}</b></span></div>
      <div class="sc-hist">${last.map((v) => `<span class="${v.bust ? 'bust' : v.score >= 100 ? 'ton' : ''}">${v.bust ? 'BUST' : v.score}</span>`).join('')}</div>
    </div>`;
  };
  return `
  <section class="scorer">
    <header class="sc-top">
      <button class="btn ghost" data-action="sc-back">←</button>
      <div class="sc-title">${esc(matchTitle(t, m))} · Leg ${m.legs.length}</div>
      <button class="btn ghost" data-action="sc-undo">↶ Angre</button>
    </header>
    <div class="sc-players">${panel(0)}${panel(1)}</div>
    <div class="sc-entry">
      <div class="sc-display"><span class="who">${esc(pname(L.playerAt(m, p)))}</span><span id="sc-display">${botToThrow(t, m) ? '<span class="spinner"></span>' : input || '0'}</span></div>
    </div>
    <div class="sc-pad">
      <div class="sc-quick">
        ${QUICK.map((q) => `<button data-action="sc-score" data-v="${q}">${q}</button>`).join('')}
        <button class="warn" data-action="sc-score" data-v="0">Ingen</button>
        <button class="ok" data-action="sc-checkout">Utgang</button>
        <button class="warn" data-action="sc-bust">Bust</button>
      </div>
      <div class="sc-keys">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((d) => `<button data-action="sc-key" data-k="${d}">${d}</button>`).join('')}
        <button data-action="sc-key" data-k="back">⌫</button>
        <button data-action="sc-key" data-k="0">0</button>
        <button class="ok" data-action="sc-enter">OK</button>
      </div>
    </div>
  </section>`;
}

/* ---------- Oppsummering etter kamp ---------- */
function viewSummary(t, m) {
  const lw = L.legsWon(m);
  const st = L.statsFor([m]);
  const rows = [
    ['3-pils snitt', (s) => num(L.avg3(s.points, s.darts))],
    ['Første 9 snitt', (s) => num(L.avg3(s.f9Points, s.f9Darts))],
    ['100+', (s) => s.t100],
    ['140+', (s) => s.t140],
    ['180', (s) => s.t180],
    ['Høyeste utgang', (s) => s.highFinish || '–'],
    ['Beste leg (piler)', (s) => s.bestLeg ?? '–'],
    ['Piler kastet', (s) => s.darts],
  ];
  const s1 = st.get(m.p1) || L.emptyStats(m.p1);
  const s2 = st.get(m.p2) || L.emptyStats(m.p2);
  const editable = m.status === 'done' && L.canEditMatch(t, m);
  return `
  <section class="page narrow">
    <button class="btn ghost" data-action="sc-back">← Tilbake</button>
    <p class="eyebrow">${esc(matchTitle(t, m))}</p>
    <div class="result-head">
      <div class="${m.winner === 0 ? 'win' : ''}">${esc(pname(m.p1))}</div>
      <div class="score">${m.status === 'bye' ? 'WO' : `${lw[0]} – ${lw[1]}`}</div>
      <div class="${m.winner === 1 ? 'win' : ''}">${esc(pname(m.p2))}</div>
    </div>
    ${m.manual ? '<p class="muted center">Resultatet er registrert manuelt – ingen statistikk.</p>' : ''}
    ${m.status === 'done' && !m.manual ? `
    <table class="tbl compare">
      ${rows.map(([label, f]) => `<tr><td>${f(s1)}</td><th>${label}</th><td>${f(s2)}</td></tr>`).join('')}
    </table>
    <h3>Legs</h3>
    <table class="tbl">
      <thead><tr><th>Leg</th><th>Startet</th><th>Vinner</th><th>Piler</th><th>Utgang</th></tr></thead>
      <tbody>${m.legs.filter((l) => l.winner != null).map((l, i) => {
        const co = l.visits[l.visits.length - 1];
        const darts = l.visits.filter((v) => v.p === l.winner).reduce((a, v) => a + v.darts, 0);
        return `<tr><td>${i + 1}</td><td>${esc(pname(L.playerAt(m, l.starter)))}</td><td>${esc(pname(L.playerAt(m, l.winner)))}</td><td>${darts}</td><td>${co.score}</td></tr>`;
      }).join('')}</tbody>
    </table>` : ''}
    <div class="row gap">
      ${t.local ? '<button class="btn primary" data-action="sc-rematch">Omkamp</button><button class="btn" data-action="g-close">Til menyen</button>' : '<button class="btn primary" data-action="sc-back">Ferdig</button>'}
      ${editable ? '<button class="btn ghost" data-action="sc-reopen">Åpne kampen igjen (angre siste)</button>' : ''}
    </div>
  </section>`;
}

/* ---------- Handlinger ---------- */
function persist() {
  save();
  ui.render();
}

function afterResult(t, m, res) {
  if (res.type === 'bust') toast('BUST!', 'bad');
  if (res.type === 'leg') toast(`Leg til ${pname(L.playerAt(m, res.p))}`, 'good');
  if (res.type === 'match') {
    save();
    const lw = L.legsWon(m);
    modal(`
      <h2>${esc(pname(L.playerAt(m, res.p)))} vinner!</h2>
      <p class="big-score">${lw[0]} – ${lw[1]}</p>
      <div class="row gap">
        <button class="btn primary" data-action="sc-confirm">Bekreft resultat</button>
        <button class="btn ghost" data-action="sc-undo">Angre siste kast</button>
      </div>`, { dismissable: false });
    return;
  }
  persist();
}

const botToThrow = (t, m) => {
  const leg = t?.local && L.currentLeg(m);
  return !!leg && String(L.playerAt(m, L.toThrow(m, leg))).startsWith('bot:');
};

function submit(score) {
  const { t, m } = ctx();
  if (!m || m.status !== 'live') return;
  if (botToThrow(t, m)) return toast('Vent – boten kaster');
  input = '';
  if (!L.isValidScore(score)) {
    toast(`${score} er ikke en gyldig score`, 'bad');
    ui.render();
    return;
  }
  const res = L.submitVisit(m, t.startScore, score);
  if (res.type === 'needDarts') {
    if (res.min === 3) return afterResult(t, m, L.submitVisit(m, t.startScore, score, 3));
    modal(`
      <h2>Utgang ${score}!</h2>
      <p>Hvor mange piler ble brukt?</p>
      <div class="row gap darts-choice">
        ${[1, 2, 3].map((d) => `<button class="btn big ${d < res.min ? '' : 'primary'}" ${d < res.min ? 'disabled' : ''} data-action="sc-darts" data-d="${d}" data-s="${score}">${d}</button>`).join('')}
      </div>
      <button class="btn ghost" data-action="sc-cancel">Avbryt</button>`);
    return;
  }
  afterResult(t, m, res);
}

actions['sc-back'] = () => {
  const { t } = ctx();
  closeModal();
  go(t?.local ? '#/play' : getBoard() ? '#/board' : t ? `#/t/${t.id}` : '#/');
};

actions['sc-rematch'] = () => rematchX01();

actions['sc-start'] = async (el) => {
  const { t, m } = ctx();
  if (t.local) {
    L.startMatch(m, Number(el.dataset.p));
    return persist();
  }
  for (const b of document.querySelectorAll('[data-action=sc-start]')) b.disabled = true;
  const r = await claimMatch(t, m, m.board || getBoard(), Number(el.dataset.p));
  if (!r.ok) {
    toast(r.error, 'bad');
    ui.render();
    return;
  }
  persist();
};

actions['sc-manual'] = () => {
  const { t, m } = ctx();
  const a = Number($('#man-a').value);
  const b = Number($('#man-b').value);
  if (!L.setManualResult(m, a, b)) {
    toast(`Ugyldig resultat – én spiller må ha ${L.legsToWin(m.bestOf)} legs`, 'bad');
    return;
  }
  if (t.monrad) L.resolveMonrad(t);
  save();
  go(`#/t/${t.id}`);
};

actions['sc-key'] = (el) => {
  const k = el.dataset.k;
  if (k === 'back') input = input.slice(0, -1);
  else if (input.length < 3) input = (input + k).replace(/^0+(?=\d)/, '');
  const d = $('#sc-display');
  if (d) d.textContent = input || '0';
};

actions['sc-enter'] = () => submit(Number(input || 0));
actions['sc-score'] = (el) => submit(Number(el.dataset.v));

actions['sc-checkout'] = () => {
  const { t, m } = ctx();
  const leg = L.currentLeg(m);
  if (!leg || botToThrow(t, m)) return;
  submit(L.remaining(t.startScore, leg, L.toThrow(m, leg)));
};

actions['sc-bust'] = () => {
  const { t, m } = ctx();
  const leg = L.currentLeg(m);
  if (!leg || botToThrow(t, m)) return;
  leg.visits.push({ p: L.toThrow(m, leg), score: 0, darts: 3, bust: true });
  input = '';
  toast('BUST!', 'bad');
  persist();
};

actions['sc-darts'] = (el) => {
  const { t, m } = ctx();
  closeModal();
  afterResult(t, m, L.submitVisit(m, t.startScore, Number(el.dataset.s), Number(el.dataset.d)));
};

actions['sc-cancel'] = () => {
  closeModal();
  ui.render();
};

const lastVisitBy = (m) => {
  for (let i = m.legs.length - 1; i >= 0; i--) {
    const v = m.legs[i].visits[m.legs[i].visits.length - 1];
    if (v) return L.playerAt(m, v.p);
  }
  return null;
};

actions['sc-undo'] = () => {
  const { t, m } = ctx();
  closeModal();
  input = '';
  botToken = null;
  // Mot bot: angre botens runder også, til siste runde som et menneske tastet er fjernet.
  let guard = 10;
  while (t.local && guard-- && String(lastVisitBy(m)).startsWith('bot:')) L.undoVisit(m);
  if (L.undoVisit(m)) persist();
};

/* ---------- Bot i lokal X01 ---------- */
let botToken = null;
function maybeBot() {
  const { t, m } = ctx();
  if (!t?.local || !m || m.status !== 'live' || $('#modal')) return;
  const leg = L.currentLeg(m);
  if (!leg) return;
  const p = L.toThrow(m, leg);
  const pid = L.playerAt(m, p);
  if (!String(pid).startsWith('bot:')) return;
  const token = `${m.id}:${m.legs.length}:${leg.visits.length}`;
  if (botToken === token) return;
  botToken = token;
  setTimeout(() => {
    const cur = ctx();
    const leg2 = cur.m && L.currentLeg(cur.m);
    if (cur.m !== m || !leg2 || `${m.id}:${m.legs.length}:${leg2.visits.length}` !== token || $('#modal')) {
      botToken = null;
      return;
    }
    const level = Number(pid.slice(4));
    const rem = L.remaining(t.startScore, leg2, p);
    const r = B.botX01Visit(level, rem);
    const shown = r.darts.map(B.dartLabel).join(' · ');
    if (r.bust) {
      leg2.visits.push({ p, score: 0, darts: 3, bust: true });
      toast(`${pname(pid)}: ${shown} – BUST`, 'bad');
      return persist();
    }
    toast(`${pname(pid)}: ${shown} = ${r.total}`);
    afterResult(t, m, r.checkout ? L.submitVisit(m, t.startScore, r.total, r.dartsUsed) : L.submitVisit(m, t.startScore, r.total));
  }, 1100);
}

actions['sc-confirm'] = () => {
  const { t, m } = ctx();
  closeModal();
  if (t.local) {
    localX01Done(t, m);
    save();
    return ui.render();
  }
  if (t.monrad) L.resolveMonrad(t);
  save();
  go(getBoard() ? '#/board' : `#/t/${t.id}`);
};

actions['sc-reopen'] = () => {
  const { t, m } = ctx();
  if (!L.canEditMatch(t, m)) return toast('Kan ikke endres – neste runde er startet', 'bad');
  if (!confirm('Åpne kampen igjen? Siste kast angres, og kamper som avhenger av resultatet nullstilles.')) return;
  L.resetDependents(t, m);
  L.undoVisit(m);
  m.device = getDeviceId();
  persist();
};

/** Tastatur (f.eks. Bluetooth-tastatur på nettbrett) */
export function scorerKey(e) {
  if (!location.hash.startsWith('#/m/') || $('#modal')) return;
  if (e.target.matches('input, textarea, select')) return;
  if (/^\d$/.test(e.key)) actions['sc-key']({ dataset: { k: e.key } });
  else if (e.key === 'Backspace') actions['sc-key']({ dataset: { k: 'back' } });
  else if (e.key === 'Enter') actions['sc-enter']();
  else return;
  e.preventDefault();
}

export { db };
