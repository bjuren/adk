// Datamotstander: simulerer piler med 10 ferdighetsnivåer.
import { checkoutRoute } from './logic.js';

export const BOARD_ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

// t = treffer trippel når den sikter på trippel, d = treffer dobbel, s = treffer single,
// near = bommer, men treffer single i samme felt, out = bommer helt av skiva
const LEVELS = [
  { t: 0.03, d: 0.08, s: 0.40, near: 0.30, out: 0.20 },
  { t: 0.05, d: 0.10, s: 0.46, near: 0.38, out: 0.16 },
  { t: 0.07, d: 0.12, s: 0.52, near: 0.46, out: 0.12 },
  { t: 0.10, d: 0.14, s: 0.57, near: 0.53, out: 0.10 },
  { t: 0.13, d: 0.17, s: 0.62, near: 0.60, out: 0.08 },
  { t: 0.17, d: 0.20, s: 0.67, near: 0.66, out: 0.06 },
  { t: 0.22, d: 0.24, s: 0.72, near: 0.71, out: 0.05 },
  { t: 0.28, d: 0.28, s: 0.77, near: 0.76, out: 0.04 },
  { t: 0.35, d: 0.33, s: 0.83, near: 0.80, out: 0.03 },
  { t: 0.44, d: 0.40, s: 0.88, near: 0.84, out: 0.02 },
];
export const BOT_AVG = [24, 30, 36, 43, 50, 55, 65, 72, 82, 94]; // omtrentlig 3-pils snitt (kalibrert)
export const botName = (lvl) => `Bot nivå ${lvl}`;

const rnd = Math.random;
const neighbor = (n) => {
  const i = BOARD_ORDER.indexOf(n);
  return BOARD_ORDER[(i + (rnd() < 0.5 ? 1 : 19)) % 20];
};

export const dartValue = (d) => (d.n ? d.n * d.m : 0);
export function dartLabel(d) {
  if (!d.n) return '0';
  if (d.n === 25) return d.m === 2 ? 'Bull' : '25';
  return d.m === 3 ? `T${d.n}` : d.m === 2 ? `D${d.n}` : `${d.n}`;
}
export function parseLabel(l) {
  if (l === 'Bull') return { n: 25, m: 2 };
  if (l === '25') return { n: 25, m: 1 };
  const m = l[0] === 'T' ? 3 : l[0] === 'D' ? 2 : 1;
  return { n: Number(m === 1 ? l : l.slice(1)), m };
}

/** Kaster én pil mot aim ({n, m}) og returnerer hvor den traff. */
export function throwDart(level, aim) {
  const P = LEVELS[Math.max(1, Math.min(10, level)) - 1];
  const r = rnd();
  if (aim.n === 25) {
    const pBull = aim.m === 2 ? P.d * 0.7 : P.d * 0.35;
    const p25 = 0.15 + P.s * 0.35;
    if (r < pBull) return { n: 25, m: 2 };
    if (r < pBull + p25) return { n: 25, m: 1 };
    if (rnd() < P.out) return { n: 0, m: 0 };
    return { n: 1 + Math.floor(rnd() * 20), m: 1 };
  }
  const pHit = aim.m === 3 ? P.t : aim.m === 2 ? P.d : P.s;
  if (r < pHit) return { ...aim };
  const r2 = rnd();
  if (aim.m === 2) {
    if (r2 < 0.45) return { n: 0, m: 0 }; // utenfor dobbelringen
    if (r2 < 0.85) return { n: aim.n, m: 1 };
    return { n: neighbor(aim.n), m: rnd() < 0.3 ? 2 : 1 };
  }
  if (r2 < P.near) return { n: aim.n, m: 1 };
  if (r2 < P.near + (1 - P.near) * (1 - P.out)) {
    const n = rnd() < 0.65 ? neighbor(aim.n) : 1 + Math.floor(rnd() * 20);
    return { n, m: rnd() < 0.05 ? 3 : 1 };
  }
  return { n: 0, m: 0 };
}

/** En X01-runde for boten. Returnerer {darts, total, bust, checkout, dartsUsed}. */
export function botX01Visit(level, rem) {
  const darts = [];
  let total = 0;
  for (let i = 0; i < 3; i++) {
    const cur = rem - total;
    const route = checkoutRoute(cur);
    let aim;
    if (route) aim = parseLabel(route[0]);
    else aim = cur >= 62 ? { n: 20, m: 3 } : { n: Math.max(1, Math.min(20, cur - 40)), m: 1 }; // legg opp til en dobbel
    const d = throwDart(level, aim);
    darts.push(d);
    const v = dartValue(d);
    const left = cur - v;
    if (left < 0 || left === 1 || (left === 0 && d.m !== 2)) return { darts, total: 0, bust: true };
    if (left === 0) return { darts, total: total + v, checkout: true, dartsUsed: i + 1 };
    total += v;
  }
  return { darts, total };
}

/** Cricket: velg mål for boten. marks[p][n] = 0..3, pts[p] = poeng. */
export function botCricketAim(state, me) {
  const nums = [20, 19, 18, 17, 16, 15, 25];
  const mine = state.marks[me];
  const others = state.marks.map((_, i) => i).filter((i) => i !== me);
  const maxOther = Math.max(...others.map((i) => state.pts[i]));
  // Ligger boten bak på poeng: score på et tall den har lukket og motstanderen ikke har.
  if (state.pts[me] <= maxOther) {
    const scoreOn = nums.find((n) => mine[n] >= 3 && others.some((i) => state.marks[i][n] < 3));
    const openLeft = nums.filter((n) => mine[n] < 3).length;
    if (scoreOn && (state.pts[me] < maxOther || openLeft === 0)) return scoreOn === 25 ? { n: 25, m: 2 } : { n: scoreOn, m: 3 };
  }
  const target = nums.find((n) => mine[n] < 3) ?? 20;
  return target === 25 ? { n: 25, m: 2 } : { n: target, m: 3 };
}
