// Synkronisering mellom nettbrett via Firebase Firestore.
// Lokale data (localStorage) er fortsatt hovedkilden for visningen; denne modulen
// sender endringer opp og legger inn endringer fra andre nettbrett.
import { db, saveLocal, onSave, getT } from './store.js';
import * as L from './logic.js';
import { ui, toast } from './ui.js';

export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyAVYvZAfzwkzA6ZL6512idSybPeTZy7P-U',
  authDomain: 'adk-dart.firebaseapp.com',
  projectId: 'adk-dart',
  storageBucket: 'adk-dart.firebasestorage.app',
  messagingSenderId: '341594451890',
  appId: '1:341594451890:web:72ca3268743b022559feab',
};

const CLUB = 'adk';
const COLLECTIONS = ['players', 'tournaments', 'matches', 'meta'];
const K_ENABLED = 'adk-sync-enabled';
const K_JOINED = 'adk-sync-joined';
const K_SYNCED = 'adk-sync-keys';
const K_BOARD = 'adk-board';

export const sync = { status: 'off', error: '', uid: null }; // off | connecting | needPin | online | offline | error

let F = null; // firebase-modulen
let fs = null;
let ready = false;
let paused = 0;
let unsubs = [];
const last = new Map(); // nøkkel -> stabil JSON av siste kjente skyversjon
const orphanMatches = new Map(); // tid -> Map(mid -> data)

/* ---------- Brett for dette nettbrettet ---------- */
export const getBoard = () => Number(localStorage.getItem(K_BOARD) || 0);
export const setBoard = (n) => localStorage.setItem(K_BOARD, String(n || 0));
export function getDeviceId() {
  let id = localStorage.getItem('adk-device');
  if (!id) localStorage.setItem('adk-device', (id = L.uid()));
  return id;
}
export const syncEnabled = () => localStorage.getItem(K_ENABLED) === '1';
export const isLive = () => ready;

/* ---------- Hjelpere ---------- */
export function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  }
  return JSON.stringify(v ?? null);
}
const clean = (v) => JSON.parse(JSON.stringify(v));
const ref = (key) => {
  const [col, id] = key.split('/');
  return F.doc(fs, 'clubs', CLUB, col, id);
};
const memberRef = () => F.doc(fs, 'clubs', CLUB, 'members', sync.uid);

function collect() {
  const out = new Map();
  for (const p of db.players) out.set(`players/${p.id}`, p);
  for (const t of db.tournaments) {
    const { matches, ...meta } = t;
    out.set(`tournaments/${t.id}`, meta);
    for (const m of matches) out.set(`matches/${m.id}`, { ...m, tid: t.id });
  }
  out.set('meta/settings', { sheetsUrl: db.settings.sheetsUrl || '', secret: db.settings.secret || '', publishResults: !!db.settings.publishResults });
  return out;
}

function persistKeys() {
  try {
    localStorage.setItem(K_SYNCED, JSON.stringify([...last.keys()]));
  } catch {
    /* full lagring */
  }
}

function setStatus(s, err = '') {
  if (sync.status === s && sync.error === err) return;
  sync.status = s;
  sync.error = err;
  const dot = document.getElementById('sync-dot');
  if (dot) dot.outerHTML = syncBadge();
}

export function syncBadge() {
  const map = {
    online: ['on', 'Synk'],
    offline: ['wait', 'Offline'],
    connecting: ['wait', 'Kobler til…'],
    needPin: ['err', 'PIN mangler'],
    error: ['err', 'Synk-feil'],
  };
  const [cls, label] = map[sync.status] || ['', ''];
  if (!cls) return '<span id="sync-dot"></span>';
  const b = getBoard();
  return `<a id="sync-dot" class="sync ${cls}" href="#/settings" title="${sync.error || ''}"><i></i>${label}${b ? ` · Brett ${b}` : ''}</a>`;
}

/* ---------- Sende endringer ---------- */
function push() {
  if (!ready || paused) return;
  const cur = collect();
  const ops = [];
  for (const [k, v] of cur) {
    const s = stable(v);
    const prev = last.get(k);
    if (prev === s) continue;
    if (prev === undefined) {
      ops.push({ k, type: 'set', data: clean(v) });
    } else {
      const pv = JSON.parse(prev);
      const data = clean(v);
      const fields = [...new Set([...Object.keys(data), ...Object.keys(pv)])].filter((f) => stable(data[f]) !== stable(pv[f]));
      for (const f of fields) if (data[f] === undefined) data[f] = null;
      if (fields.length) ops.push({ k, type: 'merge', data, fields });
    }
    last.set(k, s);
  }
  for (const k of [...last.keys()]) {
    if (!cur.has(k)) {
      ops.push({ k, type: 'delete' });
      last.delete(k);
    }
  }
  if (!ops.length) return;
  persistKeys();
  for (let i = 0; i < ops.length; i += 450) {
    const batch = F.writeBatch(fs);
    for (const op of ops.slice(i, i + 450)) {
      if (op.type === 'delete') batch.delete(ref(op.k));
      else if (op.type === 'set') batch.set(ref(op.k), op.data);
      else batch.set(ref(op.k), op.data, { mergeFields: op.fields });
    }
    batch.commit().catch((e) => {
      console.error(e);
      setStatus('error', e.message);
      toast('Synk-feil: ' + (e.code === 'permission-denied' ? 'ingen tilgang (PIN?)' : e.message), 'bad');
    });
  }
}

/* ---------- Offentlige resultater (klubbens nettside) ---------- */
let lastSummary = null;
let pubTimer;
const STAT_KEYS = ['played', 'won', 'legsWon', 'legsLost', 'points', 'darts', 'f9Points', 'f9Darts', 't100', 't140', 't180', 'bestLeg', 'highFinish'];

/** Sammendrag som nettsiden leser: kun navn, plasseringer og statistikk fra ferdige kamper. */
export function buildSummary() {
  const name = (id) => db.players.find((p) => p.id === id)?.name || 'Ukjent';
  return {
    v: 1,
    tournaments: db.tournaments
      .map((t) => {
        const st = L.statsFor(t.matches);
        const fs = L.finalStandings(t);
        return {
          id: t.id,
          name: t.name,
          date: t.date,
          finished: !!fs,
          players: t.playerIds.length,
          standings: (fs || []).map(name),
          stats: [...st.values()].map((s) => ({ name: name(s.pid), ...Object.fromEntries(STAT_KEYS.map((k) => [k, s[k] ?? null])) })),
        };
      })
      .filter((t) => t.stats.length),
  };
}

function schedulePublish() {
  if (!ready) return;
  clearTimeout(pubTimer);
  pubTimer = setTimeout(publish, 3000);
}

async function publish() {
  if (!ready) return;
  const pubRef = F.doc(fs, 'clubs', CLUB, 'public', 'summary');
  try {
    if (!db.settings.publishResults) {
      if (lastSummary !== 'OFF') {
        lastSummary = 'OFF';
        await F.deleteDoc(pubRef);
      }
      return;
    }
    const body = buildSummary();
    const s = stable(body);
    if (s === lastSummary) return;
    lastSummary = s;
    await F.setDoc(pubRef, { json: JSON.stringify({ ...body, updated: new Date().toISOString() }), updated: F.serverTimestamp() });
  } catch (e) {
    console.error('Publisering av resultater feilet', e);
    lastSummary = null;
  }
}

/* ---------- Motta endringer ---------- */
function sortMatches(t) {
  const st = (m) => (m.stage === 'group' ? 0 : 1);
  t.matches.sort((a, b) => st(a) - st(b) || a.round - b.round || (a.places?.[0] ?? 0) - (b.places?.[0] ?? 0) || (a.order ?? 0) - (b.order ?? 0));
}

function upsertMatch(t, data) {
  const i = t.matches.findIndex((m) => m.id === data.id);
  if (i >= 0) t.matches[i] = data;
  else t.matches.push(data);
}

function applyRemote(col, id, data) {
  const key = `${col}/${id}`;
  if (col === 'players') {
    const i = db.players.findIndex((p) => p.id === id);
    if (i >= 0) db.players[i] = data;
    else db.players.push(data);
  } else if (col === 'tournaments') {
    const t = getT(id);
    if (t) {
      for (const k of Object.keys(t)) if (k !== 'matches' && !(k in data)) delete t[k];
      Object.assign(t, data);
    } else {
      const fresh = { ...data, matches: [] };
      const orphans = orphanMatches.get(id);
      if (orphans) {
        fresh.matches.push(...orphans.values());
        orphanMatches.delete(id);
      }
      sortMatches(fresh);
      db.tournaments.push(fresh);
    }
  } else if (col === 'matches') {
    const t = getT(data.tid);
    if (!t) {
      if (!orphanMatches.has(data.tid)) orphanMatches.set(data.tid, new Map());
      orphanMatches.get(data.tid).set(id, data);
    } else {
      upsertMatch(t, data);
      sortMatches(t);
    }
  } else if (col === 'meta' && id === 'settings') {
    db.settings.sheetsUrl = data.sheetsUrl || '';
    db.settings.secret = data.secret || '';
    db.settings.publishResults = !!data.publishResults;
  }
  last.set(key, stable(data));
}

function removeLocal(key) {
  const [col, id] = key.split('/');
  if (col === 'players') db.players = db.players.filter((p) => p.id !== id);
  if (col === 'tournaments') db.tournaments = db.tournaments.filter((t) => t.id !== id);
  if (col === 'matches') for (const t of db.tournaments) t.matches = t.matches.filter((m) => m.id !== id);
  last.delete(key);
}

let renderTimer;
function scheduleRender() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    const a = document.activeElement;
    if (a && a.matches('input:not([type=file]), textarea, select')) {
      a.addEventListener('blur', scheduleRender, { once: true });
      return;
    }
    ui.render();
  }, 120);
}

function onInitialLoad() {
  // Det som var synkronisert før, men ikke finnes i skyen lenger, er slettet på et annet nettbrett.
  let synced = [];
  try {
    synced = JSON.parse(localStorage.getItem(K_SYNCED) || '[]');
  } catch {
    /* ignorer */
  }
  const cur = collect();
  for (const k of synced) if (cur.has(k) && !last.has(k)) removeLocal(k);
  ready = true;
  saveLocal();
  push(); // laster opp det som bare finnes lokalt (f.eks. første gang)
  schedulePublish();
  persistKeys();
  scheduleRender();
}

function listen() {
  unsubs.forEach((u) => u());
  const loaded = new Set();
  unsubs = COLLECTIONS.map((col) =>
    F.onSnapshot(
      F.collection(fs, 'clubs', CLUB, col),
      { includeMetadataChanges: true },
      (snap) => {
        let changed = false;
        for (const ch of snap.docChanges()) {
          if (ch.doc.metadata.hasPendingWrites) continue; // egne endringer
          const key = `${col}/${ch.doc.id}`;
          if (ch.type === 'removed') {
            if (last.has(key) || !ready) removeLocal(key);
          } else {
            applyRemote(col, ch.doc.id, ch.doc.data());
          }
          changed = true;
        }
        if (!loaded.has(col) && !snap.metadata.fromCache) {
          loaded.add(col);
          if (loaded.size === COLLECTIONS.length) onInitialLoad();
        }
        if (ready) setStatus(snap.metadata.fromCache && !navigator.onLine ? 'offline' : 'online');
        if (changed && ready) {
          saveLocal();
          scheduleRender();
          schedulePublish();
        }
      },
      (err) => {
        console.error(err);
        setStatus('error', err.message);
        if (err.code === 'permission-denied') {
          localStorage.removeItem(K_JOINED);
          setStatus('needPin');
          ui.render();
        }
      },
    ),
  );
  // Uten nett ved oppstart: bruk lokale data og hurtigbufferen til nettet kommer tilbake.
  setTimeout(() => {
    if (!ready && localStorage.getItem(K_JOINED) && !navigator.onLine) {
      ready = true;
      setStatus('offline');
    }
  }, 4000);
}

/* ---------- Oppstart og tilkobling ---------- */
async function init() {
  if (F) return;
  F = await import('./vendor/firebase.js');
  const app = F.initializeApp(FIREBASE_CONFIG);
  fs = F.initializeFirestore(app, {
    localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }),
    ignoreUndefinedProperties: true,
  });
  const auth = F.getAuth(app);
  const user = await new Promise((res) => {
    const stop = F.onAuthStateChanged(auth, (u) => {
      stop();
      res(u);
    });
  });
  sync.uid = (user || (await F.signInAnonymously(auth)).user).uid;
}

export async function startSync() {
  if (!syncEnabled()) return;
  setStatus('connecting');
  try {
    await init();
    if (localStorage.getItem(K_JOINED) === sync.uid) return listen();
    const mem = await F.getDoc(memberRef());
    if (mem.exists()) {
      localStorage.setItem(K_JOINED, sync.uid);
      return listen();
    }
    setStatus('needPin');
  } catch (e) {
    console.error(e);
    setStatus('error', e.message);
  }
  ui.render();
}

export async function connect(pin) {
  localStorage.setItem(K_ENABLED, '1');
  setStatus('connecting');
  try {
    await init();
    await F.setDoc(memberRef(), { pin: String(pin).trim(), joinedAt: F.serverTimestamp(), device: navigator.userAgent.slice(0, 150) });
    localStorage.setItem(K_JOINED, sync.uid);
    listen();
    return { ok: true };
  } catch (e) {
    console.error(e);
    setStatus('needPin', e.message);
    return { ok: false, error: e.code === 'permission-denied' ? 'Feil PIN' : e.message };
  }
}

export function disconnect() {
  unsubs.forEach((u) => u());
  unsubs = [];
  ready = false;
  last.clear();
  localStorage.removeItem(K_ENABLED);
  localStorage.removeItem(K_SYNCED);
  setStatus('off');
}

onSave(() => {
  push();
  schedulePublish();
});

/* ---------- Operasjoner som må være atomiske ---------- */
const offlineError = (e) => ['unavailable', 'failed-precondition', 'deadline-exceeded'].includes(e?.code) || !navigator.onLine;

/**
 * Reserverer en kamp for et brett, og starter den hvis starter er oppgitt.
 * Hindrer at to nettbrett starter samme kamp.
 */
export async function claimMatch(t, m, board, starter = null) {
  const apply = () => {
    if (board) m.board = board;
    if (starter === 0 || starter === 1) {
      L.startMatch(m, starter);
      m.device = getDeviceId();
    }
  };
  if (!ready) {
    apply();
    return { ok: true };
  }
  paused++;
  try {
    await F.runTransaction(fs, async (tx) => {
      const snap = await tx.get(ref(`matches/${m.id}`));
      const d = snap.data();
      if (!d) throw new Error('Kampen finnes ikke lenger');
      if (d.status === 'live' || d.status === 'done') throw new Error(`Kampen er allerede startet${d.board ? ` på brett ${d.board}` : ''}`);
      if (d.board && board && d.board !== board) throw new Error(`Kampen er tildelt brett ${d.board}`);
      const upd = {};
      if (board) upd.board = board;
      if (starter === 0 || starter === 1) {
        upd.status = 'live';
        upd.legs = [{ starter, visits: [], winner: null }];
        upd.device = getDeviceId();
      }
      tx.set(snap.ref, upd, { merge: true });
    });
    apply();
    return { ok: true };
  } catch (e) {
    if (offlineError(e)) {
      apply();
      return { ok: true, offline: true };
    }
    return { ok: false, error: e.message };
  } finally {
    paused--;
  }
}

/** Trekker Monrad – bare ett nettbrett får lov. */
export async function startMonradSafe(t) {
  const before = t.matches.length;
  L.startMonrad(t);
  if (!ready) return { ok: true };
  const created = t.matches.slice(before);
  paused++;
  try {
    await F.runTransaction(fs, async (tx) => {
      const tRef = ref(`tournaments/${t.id}`);
      const snap = await tx.get(tRef);
      if (snap.data()?.monrad) throw new Error('Monrad er allerede trukket på et annet nettbrett');
      tx.set(tRef, clean({ monrad: t.monrad }), { merge: true });
      for (const m of created) tx.set(ref(`matches/${m.id}`), clean({ ...m, tid: t.id }));
    });
    const { matches, ...meta } = t;
    last.set(`tournaments/${t.id}`, stable(meta));
    for (const m of created) last.set(`matches/${m.id}`, stable({ ...m, tid: t.id }));
    persistKeys();
    return { ok: true };
  } catch (e) {
    t.matches.splice(before);
    t.monrad = null;
    return { ok: false, error: offlineError(e) ? 'Monrad kan bare trekkes når nettbrettet er på nett' : e.message };
  } finally {
    paused--;
    push();
  }
}
