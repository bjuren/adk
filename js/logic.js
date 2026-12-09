// Ren turneringslogikk – ingen DOM her, slik at den kan testes i Node.

export const BYE = 'BYE';

/** Firesifret PIN for en turnering (1000–9999). */
export const genPin = () => String(1000 + Math.floor(Math.random() * 9000));

export const uid = () =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ------------------------------------------------------------------ */
/* Score-regler                                                        */
/* ------------------------------------------------------------------ */

const IMPOSSIBLE_SCORES = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);
const BOGEY = new Set([159, 162, 163, 165, 166, 168, 169]);
const NO_TWO_DART = new Set([99, 102, 103, 105, 106, 108, 109]);

export const isValidScore = (s) =>
  Number.isInteger(s) && s >= 0 && s <= 180 && !IMPOSSIBLE_SCORES.has(s);

export const canCheckout = (rem) => rem >= 2 && rem <= 170 && !BOGEY.has(rem);

export function minCheckoutDarts(rem) {
  if (!canCheckout(rem)) return null;
  if ((rem <= 40 && rem % 2 === 0) || rem === 50) return 1;
  if (rem <= 110 && !NO_TWO_DART.has(rem)) return 2;
  return 3;
}

/* Utgangsforslag ---------------------------------------------------- */

const DARTS = [];
for (let v = 1; v <= 20; v++) {
  DARTS.push({ l: `T${v}`, v: v * 3, setup: v >= 16 ? 20 - v : 6 + (20 - v) * 0.3 });
  DARTS.push({ l: `${v}`, v, setup: 3 + (20 - v) * 0.2 });
  DARTS.push({ l: `D${v}`, v: v * 2, setup: 10 });
}
DARTS.push({ l: '25', v: 25, setup: 7 });
DARTS.push({ l: 'Bull', v: 50, setup: 9 });

const FINISH_PREF = { 20: 0, 16: 1, 18: 2, 12: 3, 10: 4, 8: 5, 14: 6, 6: 7, 4: 8, 2: 9 };
const OUTS = DARTS.filter((d) => d.l.startsWith('D') || d.l === 'Bull').map((d) => ({
  ...d,
  fin: d.l === 'Bull' ? 12 : FINISH_PREF[d.v / 2] ?? (d.v === 2 ? 20 : 10 + (20 - d.v / 2) * 0.1),
}));

const dartValue = (l) => DARTS.find((d) => d.l === l).v;
const routeCache = new Map();
export function checkoutRoute(rem) {
  if (!canCheckout(rem)) return null;
  if (routeCache.has(rem)) return routeCache.get(rem);
  let best = null;
  const consider = (route, cost) => {
    if (!best || cost < best.cost) best = { route, cost };
  };
  for (const o of OUTS) if (o.v === rem) consider([o.l], o.fin);
  if (!best) {
    for (const a of DARTS)
      for (const o of OUTS) if (a.v + o.v === rem) consider([a.l, o.l], a.setup + o.fin);
  }
  if (!best) {
    for (const a of DARTS)
      for (const b of DARTS)
        for (const o of OUTS)
          if (a.v + b.v + o.v === rem) consider([a.l, b.l, o.l], a.setup + b.setup + o.fin);
  }
  // Høyeste setup-pil først (T20 før T19 osv.)
  const r = best
    ? [...best.route.slice(0, -1).sort((a, b) => dartValue(b) - dartValue(a)), best.route[best.route.length - 1]]
    : null;
  routeCache.set(rem, r);
  return r;
}

/* ------------------------------------------------------------------ */
/* Kamper og legs                                                      */
/* ------------------------------------------------------------------ */

export function newMatch(fields) {
  return {
    id: uid(),
    legs: [],
    status: 'pending', // pending | live | done | bye
    winner: null, // 0 | 1
    manual: null, // [legsP1, legsP2] når resultat er tastet manuelt
    ...fields,
  };
}

export const legsToWin = (bestOf) => Math.ceil(bestOf / 2);

export function legsWon(m) {
  if (m.manual) return [...m.manual];
  const w = [0, 0];
  for (const l of m.legs) if (l.winner === 0 || l.winner === 1) w[l.winner]++;
  return w;
}

export const playerAt = (m, i) => (i === 0 ? m.p1 : m.p2);
export const winnerId = (m) => (m.winner === 0 || m.winner === 1 ? playerAt(m, m.winner) : null);
export const loserId = (m) => (m.winner === 0 || m.winner === 1 ? playerAt(m, 1 - m.winner) : null);
export const isFinished = (m) => m.status === 'done' || m.status === 'bye';

export function currentLeg(m) {
  const l = m.legs[m.legs.length - 1];
  return l && l.winner == null ? l : null;
}

export function toThrow(m, leg) {
  if (!leg.visits.length) return leg.starter;
  return 1 - leg.visits[leg.visits.length - 1].p;
}

export function remaining(startScore, leg, p) {
  let r = startScore;
  for (const v of leg.visits) if (v.p === p) r -= v.score;
  return r;
}

export function startMatch(m, starter) {
  m.legs = [{ starter, visits: [], winner: null }];
  m.status = 'live';
}

/**
 * Registrer en runde (3 piler). Returnerer {type: 'visit'|'bust'|'leg'|'match'|'invalid'|'needDarts'}
 * checkoutDarts må oppgis når scoren sjekker ut.
 */
export function submitVisit(m, startScore, score, checkoutDarts) {
  const leg = currentLeg(m);
  if (!leg || m.status !== 'live') return { type: 'invalid' };
  if (!isValidScore(score)) return { type: 'invalid' };
  const p = toThrow(m, leg);
  const rem = remaining(startScore, leg, p);
  const bust = score > rem || rem - score === 1 || (score === rem && !canCheckout(rem));
  if (bust) {
    leg.visits.push({ p, score: 0, darts: 3, bust: true, attempted: score });
    return { type: 'bust', p };
  }
  if (score === rem) {
    const min = minCheckoutDarts(rem);
    if (!checkoutDarts) return { type: 'needDarts', min };
    const d = Math.max(min, Math.min(3, checkoutDarts));
    leg.visits.push({ p, score, darts: d, checkout: true });
    leg.winner = p;
    const w = legsWon(m);
    if (w[p] >= legsToWin(m.bestOf)) {
      m.winner = p;
      m.status = 'done';
      return { type: 'match', p };
    }
    m.legs.push({ starter: 1 - leg.starter, visits: [], winner: null });
    return { type: 'leg', p };
  }
  leg.visits.push({ p, score, darts: 3 });
  return { type: 'visit', p };
}

export function undoVisit(m) {
  if (m.manual) {
    m.manual = null;
    m.winner = null;
    m.status = 'pending';
    return true;
  }
  let leg = m.legs[m.legs.length - 1];
  if (!leg) return false;
  if (!leg.visits.length && m.legs.length > 1) {
    m.legs.pop();
    leg = m.legs[m.legs.length - 1];
  }
  if (!leg.visits.length) {
    m.legs = [];
    m.status = 'pending';
    return true;
  }
  const v = leg.visits.pop();
  if (v.checkout) {
    leg.winner = null;
    m.winner = null;
    m.status = 'live';
  }
  return true;
}

export function setManualResult(m, a, b) {
  const need = legsToWin(m.bestOf);
  if (a === b || Math.max(a, b) !== need || Math.min(a, b) >= need || a < 0 || b < 0) return false;
  m.manual = [a, b];
  m.legs = [];
  m.winner = a > b ? 0 : 1;
  m.status = 'done';
  return true;
}

/* ------------------------------------------------------------------ */
/* Statistikk                                                          */
/* ------------------------------------------------------------------ */

export function emptyStats(pid) {
  return {
    pid, played: 0, won: 0, legsWon: 0, legsLost: 0, points: 0, darts: 0,
    f9Points: 0, f9Darts: 0, t100: 0, t140: 0, t180: 0, bestLeg: null, highFinish: 0, checkouts: 0,
  };
}

export const avg3 = (points, darts) => (darts ? (points / darts) * 3 : 0);

export function addMatchStats(map, m) {
  if (m.status !== 'done' || m.p1 === BYE || m.p2 === BYE) return;
  const ids = [m.p1, m.p2];
  const get = (pid) => map.get(pid) || map.set(pid, emptyStats(pid)).get(pid);
  const lw = legsWon(m);
  ids.forEach((pid, i) => {
    const s = get(pid);
    s.played++;
    if (m.winner === i) s.won++;
    s.legsWon += lw[i];
    s.legsLost += lw[1 - i];
  });
  for (const leg of m.legs) {
    const count = [0, 0];
    const legDarts = [0, 0];
    for (const v of leg.visits) {
      const s = get(ids[v.p]);
      s.points += v.score;
      s.darts += v.darts;
      legDarts[v.p] += v.darts;
      if (count[v.p] < 3) {
        s.f9Points += v.score;
        s.f9Darts += v.darts;
      }
      count[v.p]++;
      if (!v.bust) {
        if (v.score === 180) s.t180++;
        else if (v.score >= 140) s.t140++;
        else if (v.score >= 100) s.t100++;
      }
      if (v.checkout) {
        s.checkouts++;
        s.highFinish = Math.max(s.highFinish, v.score);
      }
    }
    if (leg.winner === 0 || leg.winner === 1) {
      const s = get(ids[leg.winner]);
      const d = legDarts[leg.winner];
      if (s.bestLeg == null || d < s.bestLeg) s.bestLeg = d;
    }
  }
}

export function statsFor(matches) {
  const map = new Map();
  for (const m of matches) addMatchStats(map, m);
  return map;
}

/* ------------------------------------------------------------------ */
/* Grupper                                                             */
/* ------------------------------------------------------------------ */

export function distributeGroups(playerIds, numGroups, method) {
  const ids = method === 'random' ? shuffle(playerIds) : [...playerIds];
  const groups = Array.from({ length: numGroups }, (_, i) => ({
    name: String.fromCharCode(65 + i),
    playerIds: [],
  }));
  ids.forEach((pid, i) => {
    const row = Math.floor(i / numGroups);
    const col = i % numGroups;
    const g = row % 2 === 0 ? col : numGroups - 1 - col; // slangeseeding
    groups[g].playerIds.push(pid);
  });
  return groups;
}

export function roundRobin(ids) {
  const list = [...ids];
  if (list.length % 2) list.push(null);
  const n = list.length;
  const rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i];
      const b = list[n - 1 - i];
      if (a && b) pairs.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(pairs);
    list.splice(1, 0, list.pop());
  }
  return rounds;
}

export function createGroupMatches(groups, bestOf) {
  const perGroup = groups.map((g) => ({ g, rounds: roundRobin(g.playerIds) }));
  const maxRounds = Math.max(0, ...perGroup.map((x) => x.rounds.length));
  const matches = [];
  let order = 1;
  for (let r = 0; r < maxRounds; r++) {
    for (const { g, rounds } of perGroup) {
      for (const [a, b] of rounds[r] || []) {
        matches.push(newMatch({ stage: 'group', group: g.name, round: r + 1, order: order++, p1: a, p2: b, bestOf }));
      }
    }
  }
  return matches;
}

function groupRows(t, group) {
  const rows = new Map(
    group.playerIds.map((pid) => [pid, { pid, group: group.name, played: 0, won: 0, lost: 0, legsFor: 0, legsAgainst: 0, points: 0, darts: 0 }]),
  );
  const ms = t.matches.filter((m) => m.stage === 'group' && m.group === group.name && m.status === 'done');
  for (const m of ms) {
    const lw = legsWon(m);
    [m.p1, m.p2].forEach((pid, i) => {
      const r = rows.get(pid);
      if (!r) return;
      r.played++;
      if (m.winner === i) r.won++;
      else r.lost++;
      r.legsFor += lw[i];
      r.legsAgainst += lw[1 - i];
    });
    for (const leg of m.legs)
      for (const v of leg.visits) {
        const r = rows.get(v.p === 0 ? m.p1 : m.p2);
        if (r) {
          r.points += v.score;
          r.darts += v.darts;
        }
      }
  }
  return { rows: [...rows.values()], ms };
}

export function groupStandings(t, groupName) {
  const group = t.groups.find((g) => g.name === groupName);
  if (!group) return [];
  const { rows, ms } = groupRows(t, group);
  for (const r of rows) {
    r.pts = r.won * 2;
    r.diff = r.legsFor - r.legsAgainst;
    r.avg = avg3(r.points, r.darts);
  }
  const h2h = (a, b) => {
    const m = ms.find((x) => (x.p1 === a.pid && x.p2 === b.pid) || (x.p1 === b.pid && x.p2 === a.pid));
    if (!m) return 0;
    return winnerId(m) === a.pid ? -1 : 1;
  };
  rows.sort((a, b) => b.pts - a.pts || b.diff - a.diff || b.legsFor - a.legsFor || h2h(a, b) || b.avg - a.avg);
  rows.forEach((r, i) => (r.rank = i + 1));
  return rows;
}

const ratio = (a, b) => (b ? a / b : 0);
const crossGroupCompare = (a, b) =>
  ratio(b.won, b.played) - ratio(a.won, a.played) ||
  ratio(b.diff, b.played) - ratio(a.diff, a.played) ||
  b.avg - a.avg;

/** Rangerer spillere på tvers av grupper: alle gruppevinnere først, så alle toere osv. */
export function rankAcrossGroups(t) {
  const tiers = [];
  for (const g of t.groups) {
    groupStandings(t, g.name).forEach((r, i) => (tiers[i] ||= []).push(r));
  }
  return tiers.map((tier) => tier.sort(crossGroupCompare));
}

export function qualifiedCount(numPlayers, numGroups, advance) {
  if (!numGroups || !advance) return numPlayers;
  const base = Math.floor(numPlayers / numGroups);
  const extra = numPlayers % numGroups;
  let n = 0;
  for (let g = 0; g < numGroups; g++) n += Math.min(advance, base + (g < extra ? 1 : 0));
  return n;
}

/* ------------------------------------------------------------------ */
/* Monrad (plasseringssluttspill – alle spiller alle runder)           */
/* ------------------------------------------------------------------ */

export function nextPow2(n) {
  let s = 1;
  while (s < n) s *= 2;
  return s;
}

export function seedOrder(size) {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export const monradRounds = (entrants) => Math.log2(nextPow2(Math.max(2, entrants)));

/**
 * entrants: [{pid, group, rank}] i seedingrekkefølge.
 * Runde 1 trekkes etter seeding (1 mot siste osv.) eller tilfeldig, og spillere fra
 * samme gruppe holdes fra hverandre i runde 1 når det er mulig.
 * Vinnere møter vinnere og tapere møter tapere helt til alle plasser er avgjort.
 */
export function buildMonrad(entrants, legsPerRound, random) {
  const list = random ? shuffle(entrants) : [...entrants];
  const S = nextPow2(Math.max(2, list.length));
  const rounds = Math.log2(S);
  const slots = seedOrder(S).map((s) => list[s - 1] || null);
  const pairs = [];
  for (let k = 0; k < S / 2; k++) pairs.push([slots[2 * k], slots[2 * k + 1]]);

  const clash = (a, b) => a && b && a.group && a.group === b.group;
  for (const strict of [true, false]) {
    for (let i = 0; i < pairs.length; i++) {
      const [a, b] = pairs[i];
      if (!clash(a, b)) continue;
      for (let j = 0; j < pairs.length; j++) {
        if (j === i) continue;
        const [c, d] = pairs[j];
        if (!d) continue;
        if (strict && !random && d.rank !== b.rank) continue;
        if (!clash(a, d) && !clash(c, b)) {
          pairs[i][1] = d;
          pairs[j][1] = b;
          break;
        }
      }
    }
  }

  const matches = [];
  const bo = (r) => legsPerRound[r - 1] || legsPerRound[legsPerRound.length - 1] || 3;
  let segments = [{ from: 1, to: S, ids: [] }];
  pairs.forEach(([a, b], k) => {
    const m = newMatch({ stage: 'monrad', round: 1, order: k, p1: a ? a.pid : BYE, p2: b ? b.pid : BYE, bestOf: bo(1), places: [1, S] });
    matches.push(m);
    segments[0].ids.push(m.id);
  });
  for (let r = 2; r <= rounds; r++) {
    const next = [];
    let order = 0;
    for (const seg of segments) {
      const mid = seg.from + (seg.to - seg.from + 1) / 2;
      const W = { from: seg.from, to: mid - 1, ids: [] };
      const L = { from: mid, to: seg.to, ids: [] };
      for (const [target, take] of [[W, 'w'], [L, 'l']]) {
        for (let k = 0; k < seg.ids.length / 2; k++) {
          const m = newMatch({
            stage: 'monrad', round: r, order: order++, p1: null, p2: null, bestOf: bo(r),
            places: [target.from, target.to],
            feeders: [{ m: seg.ids[2 * k], take }, { m: seg.ids[2 * k + 1], take }],
          });
          matches.push(m);
          target.ids.push(m.id);
        }
        next.push(target);
      }
    }
    segments = next;
  }
  return { size: S, rounds, matches };
}

/** Fyller inn spillere fra ferdige kamper og avgjør walkover automatisk. */
export function resolveMonrad(t) {
  const byId = new Map(t.matches.map((m) => [m.id, m]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const m of t.matches) {
      if (m.stage !== 'monrad' || isFinished(m)) continue;
      if (m.feeders) {
        ['p1', 'p2'].forEach((key, i) => {
          if (m[key]) return;
          const f = byId.get(m.feeders[i].m);
          if (f && isFinished(f)) {
            m[key] = m.feeders[i].take === 'w' ? winnerId(f) : loserId(f);
            changed = true;
          }
        });
      }
      if (m.p1 && m.p2 && (m.p1 === BYE || m.p2 === BYE)) {
        m.status = 'bye';
        m.winner = m.p1 === BYE ? 1 : 0;
        changed = true;
      }
    }
  }
}

function collectDependents(t, matchId, out = new Set()) {
  for (const m of t.matches) {
    if (m.feeders && m.feeders.some((f) => f.m === matchId) && !out.has(m.id)) {
      out.add(m.id);
      collectDependents(t, m.id, out);
    }
  }
  return out;
}

/** Kan en ferdig kamp endres uten å ødelegge senere kamper? */
export function canEditMatch(t, m) {
  if (m.stage === 'group') return !t.monrad;
  for (const id of collectDependents(t, m.id)) {
    const d = t.matches.find((x) => x.id === id);
    if (d.status === 'live' || d.status === 'done') return false;
  }
  return true;
}

/** Nullstiller avhengige kamper før en kamp endres. */
export function resetDependents(t, m) {
  for (const id of collectDependents(t, m.id)) {
    const d = t.matches.find((x) => x.id === id);
    d.p1 = null;
    d.p2 = null;
    d.status = 'pending';
    d.winner = null;
    d.legs = [];
  }
}

/* ------------------------------------------------------------------ */
/* Sluttresultat                                                       */
/* ------------------------------------------------------------------ */

export function finalStandings(t) {
  const out = [];
  if (t.monrad) {
    const finals = t.matches
      .filter((m) => m.stage === 'monrad' && m.round === t.monrad.rounds)
      .sort((a, b) => a.places[0] - b.places[0]);
    for (const m of finals) {
      if (!isFinished(m)) return null;
      for (const pid of [winnerId(m), loserId(m)]) if (pid && pid !== BYE) out.push(pid);
    }
    for (const pid of t.monrad.eliminated || []) out.push(pid);
    return out;
  }
  if (t.config?.playoff === 'monrad') return null; // Monrad er ikke trukket ennå
  if (t.groups.length) {
    if (t.matches.some((m) => m.stage === 'group' && m.status !== 'done')) return null;
    for (const tier of rankAcrossGroups(t)) for (const r of tier) out.push(r.pid);
    return out;
  }
  return null;
}

export function groupStageDone(t) {
  return t.matches.filter((m) => m.stage === 'group').every((m) => m.status === 'done');
}

/** Bygger Monrad etter gruppespillet (eller direkte hvis ingen grupper). */
export function startMonrad(t) {
  let entrants;
  let eliminated = [];
  if (t.groups.length) {
    const tiers = rankAcrossGroups(t);
    const adv = t.config.advance || tiers.length;
    entrants = tiers.slice(0, adv).flat().map((r) => ({ pid: r.pid, group: r.group, rank: r.rank }));
    eliminated = tiers.slice(adv).flat().map((r) => r.pid);
  } else {
    entrants = t.playerIds.map((pid, i) => ({ pid, group: null, rank: i + 1 }));
  }
  const random = t.config.monradDraw === 'random';
  const { size, rounds, matches } = buildMonrad(entrants, t.config.monradLegs, random);
  t.monrad = { size, rounds, eliminated, entrants: entrants.map((e) => e.pid) };
  t.matches.push(...matches);
  resolveMonrad(t);
}

export function placeLabel(places, isLastRound) {
  const [a, b] = places;
  if (isLastRound) {
    if (a === 1) return 'Finale';
    if (a === 3) return 'Bronsefinale';
    return `Om ${a}. plass`;
  }
  return `Plass ${a}–${b}`;
}

/* ------------------------------------------------------------------ */
/* Brett (flere nettbrett)                                             */
/* ------------------------------------------------------------------ */

/** Spillere som står i en pågående kamp eller er satt opp på et brett. */
export function busyPlayers(t) {
  const s = new Set();
  for (const m of t.matches) {
    if (m.status === 'live' || (m.board && m.status === 'pending')) {
      s.add(m.p1);
      s.add(m.p2);
    }
  }
  return s;
}

export const isPlayable = (m) => m.status === 'pending' && m.p1 && m.p2 && m.p1 !== BYE && m.p2 !== BYE;

/** Neste kamp som kan spilles nå (ingen av spillerne er opptatt). */
export function nextAvailableMatch(t, exclude = new Set()) {
  const busy = busyPlayers(t);
  const cands = t.matches.filter((m) => isPlayable(m) && !m.board && !exclude.has(m.id) && !busy.has(m.p1) && !busy.has(m.p2));
  const st = (m) => (m.stage === 'group' ? 0 : 1);
  cands.sort((a, b) => st(a) - st(b) || a.round - b.round || (a.places?.[0] ?? 0) - (b.places?.[0] ?? 0) || (a.order ?? 0) - (b.order ?? 0));
  return cands[0] || null;
}

/** Kampen som står på (eller er satt opp på) et brett. */
export const boardMatch = (t, board) =>
  t.matches.find((m) => m.board === board && (m.status === 'live' || m.status === 'pending'));

export function liveScore(t, m) {
  const leg = currentLeg(m);
  if (!leg) return null;
  return { rem: [remaining(t.startScore, leg, 0), remaining(t.startScore, leg, 1)], toThrow: toThrow(m, leg), legs: legsWon(m) };
}
