// Eksport til Google Sheets (via Apps Script), CSV og utklippstavle.
import * as L from './logic.js';
import { db } from './store.js';
import { pname } from './ui.js';

const r2 = (n) => Math.round(n * 100) / 100;

export const STAT_HEADER = [
  'Spiller', 'Kamper', 'Kamper vunnet', 'Legs vunnet', 'Legs tapt', '3-pils snitt', 'Første 9 snitt',
  '100+', '140+', '180', 'Beste leg (piler)', 'Høyeste utgang', 'Piler kastet', 'Poeng totalt',
];

export function statRow(pid, s) {
  return [
    pname(pid), s.played, s.won, s.legsWon, s.legsLost, r2(L.avg3(s.points, s.darts)), r2(L.avg3(s.f9Points, s.f9Darts)),
    s.t100, s.t140, s.t180, s.bestLeg ?? '', s.highFinish || '', s.darts, s.points,
  ];
}

export function tournamentStatRows(t) {
  const st = L.statsFor(t.matches);
  const placing = L.finalStandings(t) || [];
  const rows = t.playerIds.map((pid) => {
    const s = st.get(pid) || L.emptyStats(pid);
    const place = placing.indexOf(pid);
    return [place >= 0 ? place + 1 : '', ...statRow(pid, s)];
  });
  rows.sort((a, b) => (a[0] || 999) - (b[0] || 999) || b[6] - a[6]);
  return [['Plass', ...STAT_HEADER], ...rows];
}

export function matchRows(t) {
  const st = (m, pid) => L.statsFor([m]).get(pid) || L.emptyStats(pid);
  const rows = t.matches
    .filter((m) => m.status === 'done')
    .map((m) => {
      const lw = L.legsWon(m);
      const a = st(m, m.p1);
      const b = st(m, m.p2);
      const fase = m.stage === 'group' ? `Gruppe ${m.group}` : `Monrad R${m.round} (${L.placeLabel(m.places, m.round === t.monrad?.rounds)})`;
      return [
        fase, m.round, pname(m.p1), lw[0], lw[1], pname(m.p2), pname(L.winnerId(m)), m.bestOf,
        m.manual ? '' : r2(L.avg3(a.points, a.darts)), m.manual ? '' : r2(L.avg3(b.points, b.darts)),
        m.manual ? 'Manuelt' : '',
      ];
    });
  return [['Fase', 'Runde', 'Spiller 1', 'Legs 1', 'Legs 2', 'Spiller 2', 'Vinner', 'Best of', 'Snitt 1', 'Snitt 2', 'Merknad'], ...rows];
}

export function groupRows(t) {
  const rows = [['Gruppe', 'Plass', 'Spiller', 'Kamper', 'Vunnet', 'Tapt', 'Legs +', 'Legs −', 'Differanse', 'Poeng', '3-pils snitt']];
  for (const g of t.groups) {
    for (const r of L.groupStandings(t, g.name)) {
      rows.push([g.name, r.rank, pname(r.pid), r.played, r.won, r.lost, r.legsFor, r.legsAgainst, r.diff, r.pts, r2(r.avg)]);
    }
  }
  return rows;
}

export function placingRows(t) {
  const placing = L.finalStandings(t) || [];
  return [['Plass', 'Spiller'], ...placing.map((pid, i) => [i + 1, pname(pid)])];
}

export function allTimeRows() {
  const map = new Map();
  const tours = new Map();
  for (const t of db.tournaments) {
    for (const m of t.matches) L.addMatchStats(map, m);
    for (const pid of t.playerIds) tours.set(pid, (tours.get(pid) || 0) + 1);
  }
  const rows = db.players.map((p) => {
    const s = map.get(p.id) || L.emptyStats(p.id);
    return [...statRow(p.id, s), tours.get(p.id) || 0];
  });
  rows.sort((a, b) => b[5] - a[5]);
  return [[...STAT_HEADER, 'Turneringer'], ...rows];
}

const clean = (s) => s.replace(/[\[\]*?/\\:]/g, ' ').replace(/\s+/g, ' ').trim();

export function sheetPrefix(t) {
  return clean(`${t.date} ${t.name}`).slice(0, 70);
}

export function buildPayload(t) {
  const pre = sheetPrefix(t);
  const sheets = [
    { name: `${pre} – Statistikk`, rows: tournamentStatRows(t) },
    { name: `${pre} – Kamper`, rows: matchRows(t) },
  ];
  if (t.groups.length) sheets.push({ name: `${pre} – Grupper`, rows: groupRows(t) });
  if ((L.finalStandings(t) || []).length) sheets.push({ name: `${pre} – Plassering`, rows: placingRows(t) });
  sheets.push({ name: 'Totalt – alle turneringer', rows: allTimeRows() });
  const placing = L.finalStandings(t) || [];
  return {
    secret: db.settings.secret || '',
    sheets,
    overview: {
      key: t.id,
      header: ['Dato', 'Turnering', 'Spillere', 'Vinner', 'Status', 'Sist eksportert'],
      row: [t.date, t.name, t.playerIds.length, placing[0] ? pname(placing[0]) : '', placing.length ? 'Ferdig' : 'Pågår', new Date().toLocaleString('nb-NO')],
    },
  };
}

export async function sendToSheets(payload) {
  const url = db.settings.sheetsUrl;
  if (!url) throw new Error('Legg inn Google Sheets-adressen under Innstillinger først.');
  const body = JSON.stringify(payload);
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body });
    const data = await res.json();
    if (!data.ok) throw new Error(data.error || 'Ukjent feil fra Google Sheets');
    return 'confirmed';
  } catch (e) {
    if (e.message && !/fetch|network|JSON|Unexpected/i.test(e.message)) throw e;
    // Noen nettlesere blokkerer svaret (CORS) – send uten å lese svaret.
    await fetch(url, { method: 'POST', mode: 'no-cors', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body });
    return 'sent';
  }
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function downloadCSV(filename, rows) {
  // Semikolon + komma som desimaltegn passer norsk Excel; Google Sheets gjenkjenner også dette.
  const text = rows.map((r) => r.map((v) => csvCell(typeof v === 'number' ? String(v).replace('.', ',') : v)).join(';')).join('\n');
  download(filename, '﻿' + text, 'text/csv;charset=utf-8');
}

export function download(filename, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 500);
}

export async function copyTSV(rows) {
  const text = rows.map((r) => r.map((v) => (typeof v === 'number' ? String(v).replace('.', ',') : String(v ?? '').replace(/\t|\n/g, ' '))).join('\t')).join('\n');
  await navigator.clipboard.writeText(text);
}
