// Spill utenom turnering: lokal kamp (X01, Cricket, Killer – mot hverandre eller bot) og treningsspill.
// Hvert spill (unntatt X01) lagres som en liste med hendelser; stillingen regnes ut på nytt fra dem.
// Da blir «Angre» enkelt og alt tåler at appen lukkes midt i et spill.
import * as L from './logic.js';
import * as B from './bot.js';
import { db, save, getP } from './store.js';
import { actions, ui, esc, num, toast, closeModal, go, $, today, fmtDate } from './ui.js';

/* ================================================================== */
/* Katalog                                                             */
/* ================================================================== */

export const GAMES = {
  x01: { name: 'X01', group: 'match', min: 2, max: 2, desc: '301, 501 eller 701 med double out. Samme scoring som i turnering.' },
  cricket: { name: 'Cricket', group: 'match', min: 2, max: 4, desc: 'Lukk 20–15 og bull. Treff på lukkede tall gir poeng så lenge motstanderen har dem åpne.' },
  killer: { name: 'Killer', group: 'match', min: 2, max: 8, desc: 'Alle får et tall. Treff din egen dobbel for å bli killer, og ta liv fra de andre med deres dobler.' },
  'p-121': { name: '121 checkout', group: 'practice', desc: 'Sjekk ut 121 på 9 piler. Klarer du det, går du opp én. Bommer du, går du ned én (aldri under 121).' },
  'p-atc': { name: 'Around the clock', group: 'practice', desc: 'Treff 1 til 20 og bull i rekkefølge. Så få piler som mulig.' },
  'p-bobs': { name: "Bob's 27", group: 'practice', desc: 'Start med 27 poeng. Tre piler på hver dobbel fra D1 til bull. Treff gir poeng, bom trekker fra. Under null er spillet over.' },
  'p-doubles': { name: 'Doubles training', group: 'practice', desc: 'Tre piler på hver dobbel. Mål: høyest mulig treffprosent.' },
  'p-halve': { name: 'Halve it', group: 'practice', desc: 'Score på målet i hver runde. Bommer du alle tre pilene, halveres poengsummen.' },
  'p-random': { name: 'Random checkout', group: 'practice', desc: 'Tilfeldige utganger. Hvor mange klarer du å sjekke ut?' },
  'p-score': { name: 'Score training', group: 'practice', desc: 'Kast på trippel 20 (eller 19) og se snittet ditt over et fast antall runder.' },
  'p-singles': { name: 'Singles training', group: 'practice', desc: 'Tre piler på hvert tall fra 1 til 20. Single = 1, dobbel = 2, trippel = 3 poeng. Maks 180.' },
};

const CRICKET_NUMS = [20, 19, 18, 17, 16, 15, 25];
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const pctTxt = (a, b) => `${String(pct(a, b)).replace('.', ',')} %`;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

function play() {
  if (!db.play) db.play = { active: null, history: [] };
  return db.play;
}

/** Navn på en deltaker i et spill. */
const who = (p) => (p.bot ? B.botName(p.bot) : p.name);
const isBotTurn = (g, s) => !!g.players[current(g, s)]?.bot;
const current = (g, s) => (ENGINES[g.kind].current ? ENGINES[g.kind].current(s) : 0);

/* ================================================================== */
/* Motorer                                                             */
/* ================================================================== */

function cricketNext(s, g) {
  s.last = { p: s.turn, darts: s.cur };
  s.cur = [];
  s.dart = 0;
  s.turn = (s.turn + 1) % g.players.length;
  if (s.turn === 0) {
    s.round++;
    if (g.cfg.maxRounds && s.round > g.cfg.maxRounds) {
      // Rundegrensen er nådd: flest poeng vinner, deretter flest merker.
      let best = 0;
      s.pts.forEach((p, i) => {
        if (p > s.pts[best] || (p === s.pts[best] && s.totalMarks[i] > s.totalMarks[best])) best = i;
      });
      s.winner = best;
    }
  }
}

function killerNext(s, g) {
  s.last = { p: s.turn, darts: s.cur };
  s.cur = [];
  s.dart = 0;
  const n = g.players.length;
  do s.turn = (s.turn + 1) % n;
  while (s.lives[s.turn] <= 0);
}

const markSym = (k) => ['', '╱', '✕', 'Ⓧ'][Math.min(3, k)];

export const ENGINES = {
  /* ---------------- Cricket ---------------- */
  cricket: {
    init: (g) => ({
      marks: g.players.map(() => Object.fromEntries(CRICKET_NUMS.map((x) => [x, 0]))),
      pts: g.players.map(() => 0),
      totalMarks: g.players.map(() => 0),
      darts: g.players.map(() => 0),
      turn: 0, dart: 0, round: 1, cur: [], last: null, winner: null,
    }),
    current: (s) => s.turn,
    done: (s) => s.winner != null,
    apply(s, ev, g) {
      if (s.winner != null) return;
      if (ev.t === 'next') {
        s.darts[s.turn] += 3 - s.dart;
        return cricketNext(s, g);
      }
      const me = s.turn;
      s.darts[me]++;
      s.cur.push(ev);
      if (CRICKET_NUMS.includes(ev.n) && ev.m > 0) {
        const mk = s.marks[me];
        const close = Math.min(3 - mk[ev.n], ev.m);
        mk[ev.n] += close;
        s.totalMarks[me] += ev.m;
        const extra = ev.m - close;
        if (extra > 0 && s.marks.some((o, i) => i !== me && o[ev.n] < 3)) s.pts[me] += extra * ev.n;
      }
      const others = s.pts.filter((_, i) => i !== me);
      if (CRICKET_NUMS.every((x) => s.marks[me][x] >= 3) && s.pts[me] >= Math.max(...others)) {
        s.winner = me;
        return;
      }
      if (++s.dart >= 3) cricketNext(s, g);
    },
    bot(s, g) {
      const aim = B.botCricketAim(s, s.turn);
      const d = B.throwDart(g.players[s.turn].bot, aim);
      return { t: 'dart', n: d.n, m: d.m };
    },
    view(s, g) {
      const mpr = (i) => num(s.darts[i] ? (s.totalMarks[i] / s.darts[i]) * 3 : 0);
      return `
      <div class="cr-board" style="--cols:${g.players.length}">
        <div class="cr-head"><span></span>${g.players.map((p, i) => `
          <div class="cr-player ${s.turn === i && s.winner == null ? 'active' : ''} ${s.winner === i ? 'won' : ''}">
            <span class="nm">${esc(who(p))}</span><b>${s.pts[i]}</b><small>MPR ${mpr(i)}</small></div>`).join('')}</div>
        ${CRICKET_NUMS.map((n) => {
          const closedAll = s.marks.every((m) => m[n] >= 3);
          return `<div class="cr-row ${closedAll ? 'dead' : ''}"><span class="cr-num">${n === 25 ? 'Bull' : n}</span>${s.marks.map((m) => `<span class="cr-mark m${Math.min(3, m[n])}">${markSym(m[n])}</span>`).join('')}</div>`;
        }).join('')}
      </div>
      ${turnLine(s, g)}`;
    },
    pad(s) {
      const row = (n) => `<div class="cr-pad-row"><span>${n}</span>
        <button data-action="g-ev" data-ev='{"t":"dart","n":${n},"m":1}'>${n}</button>
        <button data-action="g-ev" data-ev='{"t":"dart","n":${n},"m":2}'>D${n}</button>
        <button data-action="g-ev" data-ev='{"t":"dart","n":${n},"m":3}'>T${n}</button></div>`;
      return `<div class="cr-pad">
        ${[20, 19, 18, 17, 16, 15].map(row).join('')}
        <div class="cr-pad-row"><span>Bull</span>
          <button data-action="g-ev" data-ev='{"t":"dart","n":25,"m":1}'>25</button>
          <button data-action="g-ev" data-ev='{"t":"dart","n":25,"m":2}'>Bull</button>
          <button class="warn" data-action="g-ev" data-ev='{"t":"dart","n":0,"m":0}'>Bom</button></div>
        <div class="cr-pad-row wide"><button class="ok" data-action="g-ev" data-ev='{"t":"next"}'>Neste spiller${s.dart ? ` (${3 - s.dart} bom)` : ''}</button></div>
      </div>`;
    },
    result: (s, g) => ({
      winner: who(g.players[s.winner]),
      label: g.players.length === 2
        ? `${who(g.players[s.winner])} vant ${s.pts[s.winner]}–${s.pts[1 - s.winner]} (runde ${s.round})`
        : `${who(g.players[s.winner])} vant · ${g.players.map((p, i) => `${who(p)} ${s.pts[i]}`).join(', ')}`,
    }),
  },

  /* ---------------- Killer ---------------- */
  killer: {
    init: (g) => ({
      lives: g.players.map(() => g.cfg.lives),
      killer: g.players.map(() => false),
      turn: 0, dart: 0, cur: [], last: null, winner: null,
    }),
    current: (s) => s.turn,
    done: (s) => s.winner != null,
    apply(s, ev, g) {
      if (s.winner != null) return;
      if (ev.t === 'next') return killerNext(s, g);
      const me = s.turn;
      s.cur.push(ev);
      const t = ev.target;
      if (t != null && t >= 0) {
        if (t === me) {
          if (!s.killer[me]) s.killer[me] = true;
          else if (g.cfg.selfHit) s.lives[me] = Math.max(0, s.lives[me] - 1);
        } else if (s.killer[me] && s.lives[t] > 0) {
          s.lives[t]--;
        }
      }
      const alive = s.lives.map((l, i) => (l > 0 ? i : -1)).filter((i) => i >= 0);
      if (alive.length <= 1) {
        s.winner = alive.length ? alive[0] : me;
        return;
      }
      if (++s.dart >= 3 || s.lives[me] <= 0) killerNext(s, g);
    },
    bot(s, g) {
      const me = s.turn;
      let target = me;
      if (s.killer[me]) {
        const opp = s.lives.map((l, i) => ({ l, i })).filter((x) => x.i !== me && x.l > 0).sort((a, b) => a.l - b.l);
        target = opp[0].i;
      }
      const aimN = g.cfg.numbers[target];
      const d = B.throwDart(g.players[me].bot, { n: aimN, m: 2 });
      let hit = -1;
      if (d.m === 2) hit = g.cfg.numbers.findIndex((n, i) => n === d.n && s.lives[i] > 0);
      return { t: 'dart', target: hit, label: B.dartLabel(d) };
    },
    view(s, g) {
      return `
      <div class="kl-grid">${g.players.map((p, i) => `
        <div class="kl-card ${s.turn === i && s.winner == null ? 'active' : ''} ${s.lives[i] <= 0 ? 'out' : ''} ${s.winner === i ? 'won' : ''}">
          <div class="kl-num">D${g.cfg.numbers[i]}</div>
          <div class="kl-name">${esc(who(p))}</div>
          <div class="kl-lives">${range(1, g.cfg.lives).map((k) => `<i class="${k <= s.lives[i] ? 'on' : ''}"></i>`).join('')}</div>
          ${s.killer[i] && s.lives[i] > 0 ? '<span class="kl-badge">KILLER</span>' : ''}
        </div>`).join('')}
      </div>
      ${turnLine(s, g, (ev) => (ev.target >= 0 ? `D${g.cfg.numbers[ev.target]}` : ev.label && ev.label !== '0' ? ev.label : 'Bom'))}`;
    },
    pad(s, g) {
      return `<div class="kl-pad">
        ${g.players.map((p, i) => (s.lives[i] > 0 ? `<button data-action="g-ev" data-ev='{"t":"dart","target":${i}}'><b>D${g.cfg.numbers[i]}</b><small>${esc(who(p))}</small></button>` : '')).join('')}
        <button class="warn" data-action="g-ev" data-ev='{"t":"dart","target":-1}'><b>Bom</b><small>annet felt</small></button>
        <button class="ok" data-action="g-ev" data-ev='{"t":"next"}'><b>Neste</b><small>${s.dart ? `${3 - s.dart} pil${3 - s.dart === 1 ? '' : 'er'} igjen` : 'spiller'}</small></button>
      </div>`;
    },
    result: (s, g) => ({ winner: who(g.players[s.winner]), label: `${who(g.players[s.winner])} vant Killer (${g.players.length} spillere)` }),
  },

  /* ---------------- 121 checkout ---------------- */
  'p-121': {
    init: (g) => ({ target: 121, best: 0, i: 0, success: 0, log: [] }),
    done: (s, g) => s.i >= g.cfg.rounds,
    apply(s, ev) {
      s.log.push({ target: s.target, ...ev });
      if (ev.t === 'hit') {
        s.success++;
        s.best = Math.max(s.best, s.target);
        s.target++;
      } else s.target = Math.max(121, s.target - 1);
      s.i++;
    },
    view: (s, g) => `
      <div class="pr-big"><small>Runde ${Math.min(s.i + 1, g.cfg.rounds)} av ${g.cfg.rounds} · 9 piler</small><b>${s.target}</b>
      <span class="route">${(L.checkoutRoute(s.target) || []).join(' · ')}</span></div>
      <div class="pr-stats"><span>Høyeste sjekket <b>${s.best || '–'}</b></span><span>Klart <b>${s.success} av ${s.i}</b></span></div>`,
    pad: (s) => checkoutPad(s.target, 9),
    result: (s) => ({ score: s.best, label: s.best ? `Høyeste utgang: ${s.best}` : 'Ingen utganger', details: `${s.success} av ${s.i} klart` }),
  },

  /* ---------------- Around the clock ---------------- */
  'p-atc': {
    init: () => ({ targets: [...range(1, 20), 25], i: 0, darts: 0, hits: 0 }),
    done: (s) => s.i >= s.targets.length,
    apply(s, ev) {
      s.darts++;
      if (ev.t === 'hit') {
        s.hits++;
        s.i++;
      }
    },
    view(s, g) {
      const t = s.targets[s.i];
      const pre = { any: '', double: 'D', treble: 'T' }[g.cfg.mode];
      const label = t === 25 ? (g.cfg.mode === 'any' ? 'Bull (25 eller 50)' : 'Bull') : `${pre}${t}`;
      return `
      <div class="pr-big"><small>Mål ${s.i + 1} av 21 · pil ${(s.darts % 3) + 1}</small><b>${label}</b></div>
      <div class="pr-track">${s.targets.map((x, i) => `<span class="${i < s.i ? 'ok' : i === s.i ? 'now' : ''}">${x === 25 ? 'B' : x}</span>`).join('')}</div>
      <div class="pr-stats"><span>Piler <b>${s.darts}</b></span><span>Treff <b>${pctTxt(s.hits, s.darts)}</b></span></div>`;
    },
    pad: () => hitMissPad(),
    result: (s) => ({ score: s.darts, lowerBetter: true, label: `${s.darts} piler`, details: `Treffprosent ${pctTxt(s.hits, s.darts)}` }),
  },

  /* ---------------- Bob's 27 ---------------- */
  'p-bobs': {
    init: () => ({ targets: [...range(1, 20), 25], i: 0, score: 27, hits: 0, darts: 0, over: false }),
    done: (s) => s.over || s.i >= s.targets.length,
    apply(s, ev) {
      const t = s.targets[s.i];
      const val = t === 25 ? 50 : t * 2;
      s.darts += 3;
      s.hits += ev.k;
      s.score += ev.k ? val * ev.k : -val;
      s.i++;
      if (s.score <= 0) s.over = true;
    },
    view(s) {
      const t = s.targets[Math.min(s.i, s.targets.length - 1)];
      return `
      <div class="pr-big"><small>${s.i < s.targets.length ? `Dobbel ${s.i + 1} av 21` : 'Ferdig'}</small><b>${t === 25 ? 'Bull' : `D${t}`}</b>
        <span class="route">Treff gir +${t === 25 ? 50 : t * 2} per pil · bom alle gir −${t === 25 ? 50 : t * 2}</span></div>
      <div class="pr-stats"><span>Poeng <b class="${s.score <= 0 ? 'bad' : ''}">${s.score}</b></span><span>Treff <b>${pctTxt(s.hits, s.darts)}</b></span></div>`;
    },
    pad: () => hitsPad(3),
    result: (s) => ({
      score: s.over ? 0 : s.score,
      label: s.over ? `Under null på ${s.targets[s.i - 1] === 25 ? 'bull' : `D${s.targets[s.i - 1]}`}` : `${s.score} poeng`,
      details: `Treffprosent ${pctTxt(s.hits, s.darts)}`,
    }),
  },

  /* ---------------- Doubles training ---------------- */
  'p-doubles': {
    init: (g) => ({ targets: g.cfg.set === 'fav' ? [20, 16, 8, 12, 10, 18, 4, 2] : [...range(1, 20), 25], i: 0, hits: 0, darts: 0, by: {} }),
    done: (s) => s.i >= s.targets.length,
    apply(s, ev, g) {
      s.hits += ev.k;
      s.darts += g.cfg.per;
      s.by[s.targets[s.i]] = ev.k;
      s.i++;
    },
    view(s, g) {
      const t = s.targets[Math.min(s.i, s.targets.length - 1)];
      return `
      <div class="pr-big"><small>Dobbel ${Math.min(s.i + 1, s.targets.length)} av ${s.targets.length} · ${g.cfg.per} piler</small><b>${t === 25 ? 'Bull' : `D${t}`}</b></div>
      <div class="pr-track">${s.targets.map((x, i) => `<span class="${i < s.i ? (s.by[x] ? 'ok' : 'miss') : i === s.i ? 'now' : ''}">${x === 25 ? 'B' : x}</span>`).join('')}</div>
      <div class="pr-stats"><span>Treff <b>${s.hits}</b></span><span>Treffprosent <b>${pctTxt(s.hits, s.darts)}</b></span></div>`;
    },
    pad: (s, g) => hitsPad(g.cfg.per),
    result(s) {
      const entries = Object.entries(s.by).sort((a, b) => b[1] - a[1]);
      const best = entries.filter(([, k]) => k === entries[0]?.[1] && k > 0).map(([t]) => (t === '25' ? 'Bull' : `D${t}`));
      return { score: pct(s.hits, s.darts), label: `${pctTxt(s.hits, s.darts)} (${s.hits} av ${s.darts})`, details: best.length ? `Best: ${best.slice(0, 4).join(', ')}` : '' };
    },
  },

  /* ---------------- Halve it ---------------- */
  'p-halve': {
    targets: [15, 16, 'D', 17, 18, 'T', 19, 20, 'B'],
    init: () => ({ i: 0, score: 0, rounds: [] }),
    done: (s) => s.i >= 9,
    apply(s, ev) {
      s.rounds.push(ev.v);
      s.score = ev.v === 0 ? Math.floor(s.score / 2) : s.score + ev.v;
      s.i++;
    },
    keypad(v, s) {
      const t = ENGINES['p-halve'].targets[s.i];
      if (t === 'D') return v <= 150 && v % 2 === 0 ? { t: 'v', v } : 'Dobler gir et partall, maks 150';
      if (t === 'T') return v <= 180 && v % 3 === 0 ? { t: 'v', v } : 'Tripler gir et tall i 3-gangen, maks 180';
      if (t === 'B') return v <= 150 && v % 25 === 0 ? { t: 'v', v } : 'Bull gir 25 eller 50 per pil, maks 150';
      return v <= t * 9 && v % t === 0 ? { t: 'v', v } : `På ${t} kan du score ${t}, ${t * 2} … ${t * 9}`;
    },
    view(s) {
      const T = ENGINES['p-halve'].targets;
      const name = (t) => (t === 'D' ? 'Valgfri dobbel' : t === 'T' ? 'Valgfri trippel' : t === 'B' ? 'Bull' : t);
      return `
      <div class="pr-big"><small>Runde ${Math.min(s.i + 1, 9)} av 9 · tast poengene du fikk på målet</small><b class="${typeof T[Math.min(s.i, 8)] === 'number' ? '' : 'word'}">${name(T[Math.min(s.i, 8)])}</b></div>
      <div class="pr-track">${T.map((t, i) => `<span class="${i < s.i ? (s.rounds[i] ? 'ok' : 'miss') : i === s.i ? 'now' : ''}">${t}</span>`).join('')}</div>
      <div class="pr-stats"><span>Poeng <b>${s.score}</b></span><span>Halvert <b>${s.rounds.filter((v) => v === 0).length}</b></span></div>`;
    },
    pad: () => keypad([], '0 – halver'),
    result: (s) => ({ score: s.score, label: `${s.score} poeng`, details: `Halvert ${s.rounds.filter((v) => v === 0).length} ganger` }),
  },

  /* ---------------- Random checkout ---------------- */
  'p-random': {
    init: () => ({ i: 0, success: 0, dartsUsed: 0 }),
    done: (s, g) => s.i >= g.cfg.targets.length,
    apply(s, ev, g) {
      if (ev.t === 'hit') {
        s.success++;
        s.dartsUsed += ev.darts;
      } else s.dartsUsed += g.cfg.per;
      s.i++;
    },
    view(s, g) {
      const t = g.cfg.targets[Math.min(s.i, g.cfg.targets.length - 1)];
      return `
      <div class="pr-big"><small>Utgang ${Math.min(s.i + 1, g.cfg.targets.length)} av ${g.cfg.targets.length} · ${g.cfg.per} piler</small><b>${t}</b>
        <span class="route">${(L.checkoutRoute(t) || []).join(' · ')}</span></div>
      <div class="pr-stats"><span>Sjekket ut <b>${s.success} av ${s.i}</b></span><span>Utgangsprosent <b>${pctTxt(s.success, s.i)}</b></span></div>`;
    },
    pad: (s, g) => checkoutPad(g.cfg.targets[s.i], g.cfg.per),
    result: (s, g) => ({ score: s.success, label: `${s.success} av ${g.cfg.targets.length} utganger`, details: `${g.cfg.rangeLabel} · ${g.cfg.per} piler per utgang` }),
  },

  /* ---------------- Score training ---------------- */
  'p-score': {
    init: () => ({ i: 0, total: 0, scores: [] }),
    done: (s, g) => s.i >= g.cfg.visits,
    apply(s, ev) {
      s.total += ev.v;
      s.scores.push(ev.v);
      s.i++;
    },
    keypad: (v) => (L.isValidScore(v) ? { t: 'v', v } : `${v} er ikke en gyldig score`),
    view(s, g) {
      const tons = s.scores.filter((v) => v >= 100).length;
      return `
      <div class="pr-big"><small>Runde ${Math.min(s.i + 1, g.cfg.visits)} av ${g.cfg.visits} · sikt på ${g.cfg.aim}</small><b>${num(s.i ? s.total / s.i : 0)}</b><span class="route">snitt</span></div>
      <div class="pr-stats"><span>Totalt <b>${s.total}</b></span><span>100+ <b>${tons}</b></span><span>Beste <b>${Math.max(0, ...s.scores) || '–'}</b></span></div>
      <div class="pr-hist">${s.scores.slice(-12).reverse().map((v) => `<span class="${v >= 100 ? 'ton' : ''}">${v}</span>`).join('')}</div>`;
    },
    pad: () => keypad([26, 41, 45, 60, 81, 85, 100, 140, 180]),
    result: (s) => ({ score: Math.round((s.total / Math.max(1, s.i)) * 100) / 100, label: `${num(s.total / Math.max(1, s.i))} i snitt`, details: `${s.i} runder · ${s.total} poeng` }),
  },

  /* ---------------- Singles training ---------------- */
  'p-singles': {
    init: () => ({ i: 0, dart: 0, score: 0, hits: 0, by: {} }),
    done: (s) => s.i >= 20,
    apply(s, ev) {
      s.score += ev.m;
      if (ev.m) s.hits++;
      const t = s.i + 1;
      s.by[t] = (s.by[t] || 0) + ev.m;
      if (++s.dart >= 3) {
        s.dart = 0;
        s.i++;
      }
    },
    view: (s) => `
      <div class="pr-big"><small>Tall ${Math.min(s.i + 1, 20)} av 20 · pil ${s.dart + 1} av 3</small><b>${Math.min(s.i + 1, 20)}</b></div>
      <div class="pr-track">${range(1, 20).map((x) => `<span class="${x <= s.i ? (s.by[x] ? 'ok' : 'miss') : x === s.i + 1 ? 'now' : ''}">${x}</span>`).join('')}</div>
      <div class="pr-stats"><span>Poeng <b>${s.score}</b> / 180</span><span>Treff <b>${pctTxt(s.hits, s.i * 3 + s.dart)}</b></span></div>`,
    pad: () => `<div class="pr-pad four">
      <button class="warn" data-action="g-ev" data-ev='{"t":"dart","m":0}'>Bom</button>
      <button data-action="g-ev" data-ev='{"t":"dart","m":1}'>Single<small>1 poeng</small></button>
      <button data-action="g-ev" data-ev='{"t":"dart","m":2}'>Dobbel<small>2 poeng</small></button>
      <button data-action="g-ev" data-ev='{"t":"dart","m":3}'>Trippel<small>3 poeng</small></button></div>`,
    result: (s) => ({ score: s.score, label: `${s.score} av 180`, details: `Treffprosent ${pctTxt(s.hits, 60)}` }),
  },
};

/* ---------- Felles inndata ---------- */
function turnLine(s, g, fmt = (ev) => B.dartLabel(ev)) {
  if (s.winner != null) return '';
  const p = g.players[s.turn];
  const lastTxt = s.last ? `${esc(who(g.players[s.last.p]))}: ${s.last.darts.map(fmt).join(' · ') || '–'}` : '';
  return `<div class="g-turn"><span><b>${esc(who(p))}</b> kaster · pil ${s.dart + 1} av 3 ${s.cur.length ? `· ${s.cur.map(fmt).join(' · ')}` : ''}</span><span class="muted">${lastTxt}</span></div>`;
}

const hitMissPad = () => `<div class="pr-pad two">
  <button class="warn" data-action="g-ev" data-ev='{"t":"miss"}'>Bom</button>
  <button class="ok" data-action="g-ev" data-ev='{"t":"hit"}'>Treff</button></div>`;

const hitsPad = (max) => `<div class="pr-pad" style="--n:${max + 1}">${range(0, max).map((k) => `
  <button class="${k ? '' : 'warn'}" data-action="g-ev" data-ev='{"t":"hits","k":${k}}'><b>${k}</b><small>treff</small></button>`).join('')}</div>`;

function checkoutPad(target, per) {
  const min = L.minCheckoutDarts(target) || 1;
  return `<div class="pr-pad co"><p>Sjekket ut? Velg antall piler:</p>
    <div class="co-row">${range(min, per).map((d) => `<button class="ok" data-action="g-ev" data-ev='{"t":"hit","darts":${d}}'>${d}</button>`).join('')}</div>
    <button class="warn wide" data-action="g-ev" data-ev='{"t":"miss"}'>Ikke ut</button></div>`;
}

let kpInput = '';
function keypad(quick, zeroLabel = 'Ingen') {
  return `<div class="g-keypad">
    <div class="g-display"><span id="g-display">${kpInput || '0'}</span></div>
    ${quick.length ? '' : `<button class="g-zero warn" data-action="g-quick" data-v="0">${zeroLabel}</button>`}
    <div class="sc-pad ${quick.length ? '' : 'noquick'}">
      ${quick.length ? `<div class="sc-quick">
        ${quick.map((q) => `<button data-action="g-quick" data-v="${q}">${q}</button>`).join('')}
        <button class="warn" data-action="g-quick" data-v="0">${zeroLabel}</button>
      </div>` : ''}
      <div class="sc-keys">
        ${range(1, 9).map((d) => `<button data-action="g-key" data-k="${d}">${d}</button>`).join('')}
        <button data-action="g-key" data-k="back">⌫</button>
        <button data-action="g-key" data-k="0">0</button>
        <button class="ok" data-action="g-enter">OK</button>
      </div>
    </div></div>`;
}

/* ================================================================== */
/* Tilstand, historikk og bot                                          */
/* ================================================================== */

export function stateOf(g) {
  const E = ENGINES[g.kind];
  const s = E.init(g);
  for (const ev of g.events) E.apply(s, ev, g);
  return s;
}

function finishIfDone(g, s) {
  const E = ENGINES[g.kind];
  if (g.saved || !E.done(s, g)) return;
  g.saved = true;
  const r = E.result(s, g);
  const P = play();
  const isPractice = GAMES[g.kind].group === 'practice';
  P.history.unshift({
    id: L.uid(), kind: g.kind, date: today(), ts: Date.now(),
    players: g.players.map(who),
    playerId: isPractice ? g.players[0].id || null : null,
    who: isPractice ? who(g.players[0]) : r.winner,
    score: r.score ?? null, lowerBetter: !!r.lowerBetter, label: r.label, details: r.details || '',
    variant: variantOf(g),
    scores: matchScores(g, s),
  });
  P.history = P.history.slice(0, 2000);
}

/** Innstillinger som gjør resultater sammenlignbare (egen tavle per variant). */
function variantOf(g) {
  const c = g.cfg || {};
  switch (g.kind) {
    case 'p-121': return `${c.rounds} runder`;
    case 'p-atc': return { any: 'Alle felt', double: 'Bare dobler', treble: 'Bare tripler' }[c.mode] || '';
    case 'p-doubles': return `${c.set === 'fav' ? 'Favorittdobler' : 'Alle dobler'} · ${c.per} piler`;
    case 'p-random': return `${c.rangeLabel} · ${c.targets?.length} utganger · ${c.per} piler`;
    case 'p-score': return `${c.visits} runder`;
    default: return '';
  }
}

/** Per spiller i Cricket/Killer, til highscore-tavla. */
function matchScores(g, s) {
  if (g.kind === 'cricket') return g.players.map((p, i) => ({ name: who(p), bot: !!p.bot, mpr: s.darts[i] ? (s.totalMarks[i] / s.darts[i]) * 3 : 0 }));
  if (g.kind === 'killer') return g.players.map((p, i) => ({ name: who(p), bot: !!p.bot, won: i === s.winner }));
  return null;
}

let botTimer = null;
function scheduleBot() {
  clearTimeout(botTimer);
  const g = play().active;
  if (!g || g.kind === 'x01' || !location.hash.startsWith('#/play/run')) return;
  const s = stateOf(g);
  if (ENGINES[g.kind].done(s, g) || !isBotTurn(g, s)) return;
  const token = g.events.length;
  botTimer = setTimeout(() => {
    const g2 = play().active;
    if (g2 !== g || g.events.length !== token || !location.hash.startsWith('#/play/run')) return;
    const ev = { ...ENGINES[g.kind].bot(stateOf(g), g), bot: true };
    pushEvent(g, ev);
  }, 650);
}

function pushEvent(g, ev) {
  g.events.push(ev);
  finishIfDone(g, stateOf(g));
  save();
  ui.render();
}

/* ================================================================== */
/* Visninger                                                           */
/* ================================================================== */

const opt = (v, cur, label) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${label}</option>`;

function bestFor(kind) {
  const hs = play().history.filter((h) => h.kind === kind && h.score != null);
  if (!hs.length) return null;
  return hs.reduce((a, b) => (b.lowerBetter ? (b.score < a.score ? b : a) : b.score > a.score ? b : a));
}

export function viewPlayMenu() {
  const P = play();
  const g = P.active;
  const card = (kind) => {
    const G = GAMES[kind];
    const best = G.group === 'practice' ? bestFor(kind) : null;
    return `<a class="card gcard" href="#/play/setup/${kind}">
      <h3>${G.name}</h3><p class="muted">${G.desc}</p>
      ${best ? `<p class="gbest">Rekord: <b>${esc(best.label)}</b> · ${esc(best.who)}</p>` : ''}</a>`;
  };
  const hist = P.history.slice(0, 12);
  return `
  <section class="page">
    <div class="page-head"><h1>Spill</h1><a class="btn primary" href="#/play/highscore">🏆 Highscore</a></div>
    ${g ? `<a class="card highlight row between" href="${g.kind === 'x01' ? `#/m/local/${g.t.matches[0].id}` : '#/play/run'}">
      <span>Pågående: <b>${GAMES[g.kind].name}</b> · ${esc(g.players.map(who).join(' mot '))}</span><span class="btn primary">Fortsett →</span></a>` : ''}
    <h2>Lokal kamp</h2>
    <p class="muted">1 mot 1, flere spillere eller mot bot. Teller ikke i turneringer.</p>
    <div class="cards g3">${Object.keys(GAMES).filter((k) => GAMES[k].group === 'match').map(card).join('')}</div>
    <h2 class="mt">Trening</h2>
    <div class="cards g4">${Object.keys(GAMES).filter((k) => GAMES[k].group === 'practice').map(card).join('')}</div>
    ${hist.length ? `
    <h2 class="mt">Siste spill</h2>
    <div class="card scroll-x"><table class="tbl">
      <thead><tr><th class="l">Dato</th><th class="l">Spill</th><th class="l">Spiller(e)</th><th class="l">Resultat</th></tr></thead>
      <tbody>${hist.map((h) => `<tr><td class="l">${fmtDate(h.date)}</td><td class="l">${GAMES[h.kind]?.name || h.kind}</td><td class="l">${esc(h.players.join(', '))}</td><td class="l">${esc(h.label)}${h.details ? ` <span class="muted small">· ${esc(h.details)}</span>` : ''}</td></tr>`).join('')}</tbody>
    </table></div>` : ''}
  </section>`;
}

/* ---------- Oppsett ---------- */
let setup = null;

function defaultSetup(kind) {
  const G = GAMES[kind];
  const players = G.group === 'practice'
    ? [{ type: db.players[0] ? 'player' : 'guest', id: db.players[0]?.id || '', name: 'Gjest', level: 5 }]
    : [
        { type: db.players[0] ? 'player' : 'guest', id: db.players[0]?.id || '', name: 'Spiller 1', level: 5 },
        { type: 'bot', id: '', name: 'Spiller 2', level: 5 },
      ];
  if (kind === 'killer') players.push({ type: 'bot', id: '', name: 'Spiller 3', level: 4 });
  const opts = {
    x01: { start: 501, bestOf: 3 },
    cricket: { maxRounds: 20 },
    killer: { lives: 3, selfHit: true },
    'p-121': { rounds: 10 },
    'p-atc': { mode: 'any' },
    'p-bobs': {},
    'p-doubles': { set: 'all', per: 3 },
    'p-halve': {},
    'p-random': { range: '41-100', rounds: 10, per: 3 },
    'p-score': { visits: 10, aim: 'T20' },
    'p-singles': {},
  }[kind];
  return { kind, players, opts: { ...opts } };
}

function playerRow(p, i, canRemove, practice) {
  const sorted = [...db.players].sort((a, b) => a.name.localeCompare(b.name, 'nb'));
  const val = p.type === 'player' ? `p:${p.id}` : p.type === 'bot' ? `b:${p.level}` : 'g';
  return `<div class="g-prow">
    <select data-g-player="${i}">
      ${sorted.length ? `<optgroup label="Spillere">${sorted.map((x) => opt(`p:${x.id}`, val, esc(x.name))).join('')}</optgroup>` : ''}
      <optgroup label="Andre">${opt('g', val, 'Gjest (skriv navn)')}
        ${practice ? '' : range(1, 10).map((l) => opt(`b:${l}`, val, `Bot nivå ${l} (≈${B.BOT_AVG[l - 1]} snitt)`)).join('')}</optgroup>
    </select>
    ${p.type === 'guest' ? `<input data-g-name="${i}" value="${esc(p.name)}" placeholder="Navn">` : ''}
    ${canRemove ? `<button class="icon" data-action="g-remove" data-i="${i}" title="Fjern">✕</button>` : ''}
  </div>`;
}

export function viewSetup(kind) {
  const G = GAMES[kind];
  if (!G) return viewPlayMenu();
  if (!setup || setup.kind !== kind) setup = defaultSetup(kind);
  const o = setup.opts;
  const practice = G.group === 'practice';
  const sel = (key, list) => `<select data-g-opt="${key}">${list.map(([v, l]) => opt(v, o[key], l)).join('')}</select>`;
  const options = {
    x01: `<label>Spill${sel('start', [[301, '301'], [501, '501'], [701, '701']])}</label>
          <label>Legs${sel('bestOf', [1, 3, 5, 7, 9, 11, 13].map((v) => [v, `Best of ${v} (først til ${L.legsToWin(v)})`]))}</label>`,
    cricket: `<label>Rundegrense${sel('maxRounds', [[15, '15 runder'], [20, '20 runder'], [25, '25 runder'], [0, 'Ingen']])}</label>`,
    killer: `<label>Liv${sel('lives', [[3, '3 liv'], [5, '5 liv']])}</label>
             <label>Egen dobbel som killer${sel('selfHit', [['true', 'Mister et liv'], ['false', 'Ingenting skjer']])}</label>`,
    'p-121': `<label>Antall runder${sel('rounds', [[10, '10'], [20, '20'], [30, '30']])}</label>`,
    'p-atc': `<label>Treff som teller${sel('mode', [['any', 'Alle felt (single, dobbel, trippel)'], ['double', 'Bare dobler'], ['treble', 'Bare tripler']])}</label>`,
    'p-bobs': '',
    'p-doubles': `<label>Dobler${sel('set', [['all', 'Alle (D1–D20 og bull)'], ['fav', 'Favoritter (D20, D16, D8, D12, D10, D18, D4, D2)']])}</label>
                  <label>Piler per dobbel${sel('per', [[3, '3'], [6, '6'], [9, '9']])}</label>`,
    'p-halve': '',
    'p-random': `<label>Utganger${sel('range', [['2-40', '2–40 (én pil)'], ['41-100', '41–100'], ['101-170', '101–170'], ['2-170', 'Alle (2–170)']])}</label>
                 <label>Antall${sel('rounds', [[10, '10'], [20, '20']])}</label>
                 <label>Piler per utgang${sel('per', [[3, '3 (én runde)'], [6, '6'], [9, '9']])}</label>`,
    'p-score': `<label>Runder${sel('visits', [[10, '10 (30 piler)'], [20, '20 (60 piler)'], [33, '33 (99 piler)']])}</label>
                <label>Sikt på${sel('aim', [['T20', 'Trippel 20'], ['T19', 'Trippel 19']])}</label>`,
    'p-singles': '',
  }[kind];
  return `
  <section class="page narrow">
    <a class="btn ghost" href="#/play">← Spill</a>
    <h1>${G.name}</h1>
    <p class="muted">${G.desc}</p>
    <div class="card">
      <h2>${practice ? 'Spiller' : 'Spillere'}</h2>
      ${setup.players.map((p, i) => playerRow(p, i, !practice && setup.players.length > G.min, practice)).join('')}
      ${!practice && setup.players.length < G.max ? '<button class="btn ghost sm" data-action="g-add">+ Legg til spiller</button>' : ''}
      ${!practice ? '<p class="muted small">Velg en bot som motstander for å spille alene. Spilleren øverst starter.</p>' : ''}
    </div>
    ${options ? `<div class="card"><h2>Innstillinger</h2><div class="form-grid">${options}</div></div>` : ''}
    <button class="btn primary big" data-action="g-start">Start ${G.name}</button>
  </section>`;
}

function toPlayer(p) {
  if (p.type === 'player') {
    const x = getP(p.id);
    return { id: p.id, name: x ? x.name : 'Spiller' };
  }
  if (p.type === 'bot') return { bot: p.level, name: B.botName(p.level) };
  return { name: (p.name || 'Gjest').trim() || 'Gjest' };
}

const x01Id = (p) => (p.bot ? `bot:${p.bot}` : p.id ? p.id : `guest:${p.name}`);

function startGame(kind, players, opts) {
  const P = play();
  const g = { id: L.uid(), kind, created: Date.now(), players, events: [], cfg: {}, saved: false };
  if (kind === 'x01') {
    const m = L.newMatch({ p1: x01Id(players[0]), p2: x01Id(players[1]), bestOf: Number(opts.bestOf), stage: 'local' });
    g.cfg = { start: Number(opts.start), bestOf: Number(opts.bestOf) };
    g.t = { id: 'local', local: true, startScore: Number(opts.start), matches: [m], playerIds: [], groups: [], config: {} };
    P.active = g;
    save();
    return go(`#/m/local/${m.id}`);
  }
  if (kind === 'cricket') g.cfg = { maxRounds: Number(opts.maxRounds) };
  if (kind === 'killer') {
    const nums = L.shuffle(range(1, 20)).slice(0, players.length);
    g.cfg = { lives: Number(opts.lives), selfHit: String(opts.selfHit) === 'true', numbers: nums };
  }
  if (kind === 'p-121') g.cfg = { rounds: Number(opts.rounds) };
  if (kind === 'p-atc') g.cfg = { mode: opts.mode };
  if (kind === 'p-doubles') g.cfg = { set: opts.set, per: Number(opts.per) };
  if (kind === 'p-random') {
    const [a, b] = opts.range.split('-').map(Number);
    const pool = range(a, b).filter((v) => L.canCheckout(v));
    const usable = a === 2 && b === 40 ? pool.filter((v) => v % 2 === 0) : pool; // 2–40: bare utganger på én pil
    g.cfg = { targets: range(1, Number(opts.rounds)).map(() => usable[Math.floor(Math.random() * usable.length)]), per: Number(opts.per), rangeLabel: opts.range.replace('-', '–') };
  }
  if (kind === 'p-score') g.cfg = { visits: Number(opts.visits), aim: opts.aim === 'T19' ? 'trippel 19' : 'trippel 20' };
  P.active = g;
  kpInput = '';
  save();
  go('#/play/run');
}

/* ---------- Spillskjerm ---------- */
export function viewRun() {
  const g = play().active;
  if (!g || g.kind === 'x01') return viewPlayMenu();
  const E = ENGINES[g.kind];
  const s = stateOf(g);
  const done = E.done(s, g);
  const G = GAMES[g.kind];
  const sub = G.group === 'practice' ? esc(who(g.players[0])) : esc(g.players.map(who).join(' · '));
  setTimeout(scheduleBot, 0);
  let bottom;
  if (done) {
    const r = E.result(s, g);
    const best = G.group === 'practice' ? bestFor(g.kind) : null;
    bottom = `<div class="g-result card">
      <h2>${G.group === 'practice' ? 'Ferdig!' : `${esc(r.winner)} vinner!`}</h2>
      <p class="big-score">${esc(r.label)}</p>
      ${r.details ? `<p class="muted">${esc(r.details)}</p>` : ''}
      ${best ? `<p class="gbest">Rekord: <b>${esc(best.label)}</b> · ${esc(best.who)}</p>` : ''}
      <div class="row gap center-row">
        <button class="btn primary big" data-action="g-again">Spill igjen</button>
        <button class="btn ghost" data-action="g-undo">↶ Angre siste</button>
        <a class="btn ghost" href="#/play" data-action="g-close">Til menyen</a>
      </div></div>`;
  } else {
    const bot = isBotTurn(g, s);
    bottom = bot ? `<div class="g-botwait"><span class="spinner"></span>${esc(who(g.players[current(g, s)]))} kaster …</div>` : E.pad(s, g);
  }
  return `
  <section class="g-run ${G.group}">
    <header class="sc-top">
      <a class="btn ghost" href="#/play">←</a>
      <div class="sc-title">${G.name} · ${sub}</div>
      <button class="btn ghost" data-action="g-undo" ${g.events.length ? '' : 'disabled'}>↶ Angre</button>
    </header>
    <div class="g-main">${E.view(s, g)}</div>
    <div class="g-input">${bottom}</div>
  </section>`;
}

/* ================================================================== */
/* Handlinger                                                          */
/* ================================================================== */

actions['g-ev'] = (el) => {
  const g = play().active;
  if (!g) return;
  const s = stateOf(g);
  if (ENGINES[g.kind].done(s, g) || isBotTurn(g, s)) return;
  pushEvent(g, JSON.parse(el.dataset.ev));
};

actions['g-undo'] = () => {
  const g = play().active;
  if (!g || !g.events.length) return;
  clearTimeout(botTimer);
  while (g.events.length && g.events[g.events.length - 1].bot) g.events.pop();
  g.events.pop();
  if (g.saved && !ENGINES[g.kind].done(stateOf(g), g)) {
    g.saved = false;
    play().history.shift();
  }
  kpInput = '';
  save();
  ui.render();
};

actions['g-key'] = (el) => {
  const k = el.dataset.k;
  if (k === 'back') kpInput = kpInput.slice(0, -1);
  else if (kpInput.length < 3) kpInput = (kpInput + k).replace(/^0+(?=\d)/, '');
  const d = $('#g-display');
  if (d) d.textContent = kpInput || '0';
};

function submitNumber(v) {
  const g = play().active;
  if (!g) return;
  const E = ENGINES[g.kind];
  kpInput = '';
  const ev = E.keypad(v, stateOf(g), g);
  if (typeof ev === 'string') {
    toast(ev, 'bad');
    ui.render();
    return;
  }
  pushEvent(g, ev);
}
actions['g-enter'] = () => submitNumber(Number(kpInput || 0));
actions['g-quick'] = (el) => submitNumber(Number(el.dataset.v));

actions['g-again'] = () => {
  const g = play().active;
  if (!g) return;
  const players = g.kind === 'cricket' || g.kind === 'killer' ? [...g.players.slice(1), g.players[0]] : g.players;
  const opts = setup && setup.kind === g.kind ? setup.opts : defaultSetup(g.kind).opts;
  startGame(g.kind, players, opts);
};

actions['g-close'] = () => {
  const g = play().active;
  if (g && (g.saved || !g.events.length)) {
    play().active = null;
    save();
  }
  go('#/play');
};

actions['g-start'] = () => {
  const G = GAMES[setup.kind];
  const players = setup.players.map(toPlayer);
  if (G.group === 'match') {
    const humans = players.filter((p) => !p.bot);
    const ids = humans.filter((p) => p.id).map((p) => p.id);
    if (new Set(ids).size !== ids.length) return toast('Samme spiller er valgt to ganger', 'bad');
    if (players.length < G.min) return toast(`Velg minst ${G.min} spillere`, 'bad');
  }
  const P = play();
  if (P.active && !P.active.saved && (P.active.events?.length || P.active.t?.matches[0].legs.length)) {
    if (!confirm('Du har et spill som ikke er ferdig. Starte et nytt likevel?')) return;
  }
  startGame(setup.kind, players, setup.opts);
};

actions['g-add'] = () => {
  setup.players.push({ type: 'bot', id: '', name: `Spiller ${setup.players.length + 1}`, level: 5 });
  ui.render();
};

actions['g-remove'] = (el) => {
  setup.players.splice(Number(el.dataset.i), 1);
  ui.render();
};

/** Kalles fra app.js for endringer i oppsett-skjemaet. */
export function onSetupChange(el) {
  if (!setup) return false;
  if (el.dataset.gPlayer != null) {
    const p = setup.players[Number(el.dataset.gPlayer)];
    const [type, val] = el.value.split(':');
    if (type === 'p') Object.assign(p, { type: 'player', id: val });
    else if (type === 'b') Object.assign(p, { type: 'bot', level: Number(val) });
    else Object.assign(p, { type: 'guest' });
    ui.render();
    return true;
  }
  if (el.dataset.gOpt) {
    setup.opts[el.dataset.gOpt] = el.value;
    return true;
  }
  if (el.dataset.gName != null) {
    setup.players[Number(el.dataset.gName)].name = el.value;
    return true;
  }
  return false;
}

/** Tastatur for treningsspill med talltastatur. */
export function gamesKey(e) {
  if (!location.hash.startsWith('#/play/run') || $('#modal') || e.target.matches('input, select, textarea')) return false;
  if (!$('#g-display')) return false;
  if (/^\d$/.test(e.key)) actions['g-key']({ dataset: { k: e.key } });
  else if (e.key === 'Backspace') actions['g-key']({ dataset: { k: 'back' } });
  else if (e.key === 'Enter') actions['g-enter']();
  else return false;
  e.preventDefault();
  return true;
}

/* ---------- Lokal X01 (bruker scoreren) ---------- */
export function localX01Done(t, m) {
  const g = play().active;
  if (!g || g.kind !== 'x01' || g.saved) return;
  g.saved = true;
  const lw = L.legsWon(m);
  const name = (i) => who(g.players[i]);
  play().history.unshift({
    id: L.uid(), kind: 'x01', date: today(), ts: Date.now(), players: g.players.map(who),
    who: name(m.winner), score: null, label: `${name(m.winner)} vant ${Math.max(...lw)}–${Math.min(...lw)} (${t.startScore})`,
    variant: '',
    scores: (() => {
      const st = L.statsFor([m]);
      return g.players.map((p, i) => {
        const s = st.get(L.playerAt(m, i));
        return { name: who(p), bot: !!p.bot, avg: s ? L.avg3(s.points, s.darts) : 0, darts: s ? s.darts : 0 };
      });
    })(),
    details: (() => {
      const st = L.statsFor([m]);
      return g.players.map((p, i) => {
        const s = st.get(L.playerAt(m, i));
        return s ? `${who(p)} ${num(L.avg3(s.points, s.darts))}` : '';
      }).filter(Boolean).join(' · ') + ' i snitt';
    })(),
  });
}

export function rematchX01() {
  const g = play().active;
  if (!g || g.kind !== 'x01') return;
  startGame('x01', [g.players[1], g.players[0]], { start: g.cfg.start, bestOf: g.cfg.bestOf });
}

/* ================================================================== */
/* Highscore-tavle                                                     */
/* ================================================================== */

const hsState = { period: 'all', perPlayer: true };
const numComma = (n, d = 1) => n.toFixed(d).replace('.', ',');

const SCORE_FMT = {
  'x01': (v) => `${numComma(v, 2)} snitt`,
  'cricket': (v) => `${numComma(v, 2)} MPR`,
  'killer': (v) => `${v} seier${v === 1 ? '' : 'e'}`,
  'p-121': (v) => `${v}`,
  'p-atc': (v) => `${v} piler`,
  'p-bobs': (v) => `${v} poeng`,
  'p-doubles': (v) => `${numComma(v)} %`,
  'p-halve': (v) => `${v} poeng`,
  'p-random': (v) => `${v} ut`,
  'p-score': (v) => `${numComma(v, 2)} snitt`,
  'p-singles': (v) => `${v} / 180`,
};

const CAT_TITLE = {
  x01: 'X01 – beste snitt i en kamp',
  cricket: 'Cricket – beste MPR i en kamp',
  killer: 'Killer – flest seire',
};

function inPeriod(h) {
  if (hsState.period === 'all') return true;
  const d = h.date || '';
  const now = today();
  if (hsState.period === 'year') return d.slice(0, 4) === now.slice(0, 4);
  return d.slice(0, 7) === now.slice(0, 7);
}

/** Bygger alle tavlene: [{key, kind, title, variant, lowerBetter, rows:[{name, score, date}]}] */
export function buildBoards(history = play().history, { perPlayer = hsState.perPlayer } = {}) {
  const cats = new Map();
  const cat = (key, kind, title, variant, lowerBetter = false) => {
    if (!cats.has(key)) cats.set(key, { key, kind, title, variant, lowerBetter, rows: [] });
    return cats.get(key);
  };
  const killerWins = new Map();
  for (const h of history) {
    if (!inPeriod(h)) continue;
    const G = GAMES[h.kind];
    if (!G) continue;
    if (G.group === 'practice') {
      if (h.score == null || (!h.lowerBetter && h.score <= 0)) continue;
      cat(`${h.kind}|${h.variant || ''}`, h.kind, G.name, h.variant || '', h.lowerBetter).rows.push({ name: h.who, score: h.score, date: h.date });
    } else if (h.kind === 'x01') {
      for (const sc of h.scores || []) if (!sc.bot && sc.avg > 0 && (sc.darts || 9) >= 9) cat('x01', 'x01', CAT_TITLE.x01, '').rows.push({ name: sc.name, score: sc.avg, date: h.date });
    } else if (h.kind === 'cricket') {
      for (const sc of h.scores || []) if (!sc.bot && sc.mpr > 0) cat('cricket', 'cricket', CAT_TITLE.cricket, '').rows.push({ name: sc.name, score: sc.mpr, date: h.date });
    } else if (h.kind === 'killer') {
      const w = (h.scores || []).find((sc) => sc.won && !sc.bot);
      if (w) killerWins.set(w.name, { n: (killerWins.get(w.name)?.n || 0) + 1, date: killerWins.get(w.name)?.date || h.date });
    }
  }
  if (killerWins.size) {
    const c = cat('killer', 'killer', CAT_TITLE.killer, '');
    for (const [name, v] of killerWins) c.rows.push({ name, score: v.n, date: v.date });
  }
  const order = Object.keys(GAMES);
  const boards = [...cats.values()].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || b.rows.length - a.rows.length);
  for (const c of boards) {
    c.rows.sort((a, b) => (c.lowerBetter ? a.score - b.score : b.score - a.score) || a.date.localeCompare(b.date));
    if (perPlayer && c.kind !== 'killer') {
      const seen = new Set();
      c.rows = c.rows.filter((r) => !seen.has(r.name) && seen.add(r.name));
    }
    c.rows = c.rows.slice(0, 10);
  }
  return boards;
}

export function viewHighscore() {
  const boards = buildBoards();
  const chip = (key, val, label) => `<button class="chip ${hsState[key] === val ? 'on' : ''}" data-action="hs-set" data-k="${key}" data-v="${val}">${label}</button>`;
  const medal = ['🥇', '🥈', '🥉'];
  return `
  <section class="page wide">
    <a class="btn ghost" href="#/play">← Spill</a>
    <div class="page-head"><h1>🏆 Highscore</h1></div>
    <div class="hs-filters">
      <div class="row gap wrap">${chip('period', 'all', 'Alle tider')}${chip('period', 'year', 'I år')}${chip('period', 'month', 'Denne måneden')}</div>
      <div class="row gap wrap">${chip('perPlayer', true, 'Beste per spiller')}${chip('perPlayer', false, 'Alle resultater')}</div>
    </div>
    ${boards.length ? `<div class="hs-grid">${boards.map((c) => `
      <div class="card hs-card">
        <h2>${esc(c.title)}</h2>
        <p class="muted small">${c.variant ? esc(c.variant) + ' · ' : ''}${c.lowerBetter ? 'lavest er best' : c.kind === 'killer' ? 'antall seire' : 'høyest er best'}</p>
        <ol class="hs-list">${c.rows.map((r, i) => `
          <li class="${i < 3 ? 'top' : ''}"><span class="pl">${medal[i] || i + 1}</span><span class="nm">${esc(r.name)}</span>
            <b>${SCORE_FMT[c.kind](r.score)}</b><span class="dt">${c.kind === 'killer' ? '' : fmtDate(r.date)}</span></li>`).join('')}
        </ol>
      </div>`).join('')}</div>`
    : '<div class="card empty"><p>Ingen resultater i denne perioden ennå.</p><p class="muted">Spill et treningsspill eller en lokal kamp, så dukker resultatene opp her.</p><a class="btn primary" href="#/play">Til spillene</a></div>'}
    <p class="muted small">Bots er ikke med. Treningsspill med ulike innstillinger, for eksempel «Bare dobler» i Around the clock, har hver sin tavle. Resultatene er lagret på dette nettbrettet.</p>
  </section>`;
}

actions['hs-set'] = (el) => {
  const k = el.dataset.k;
  hsState[k] = k === 'perPlayer' ? el.dataset.v === 'true' : el.dataset.v;
  ui.render();
};
