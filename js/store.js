// Lagring i nettleseren (localStorage) på nettbrettet.
const KEY = 'adk-dart-v1';

const blank = () => ({
  version: 1,
  players: [],
  tournaments: [],
  settings: { sheetsUrl: '', secret: '', publishResults: false },
  play: { active: null, history: [] }, // lokale kamper og trening – synkroniseres ikke
});

function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.players)) return { ...blank(), ...d, settings: { ...blank().settings, ...d.settings } };
  } catch {
    /* tom eller ødelagt lagring */
  }
  return blank();
}

export const db = load();

const saveHooks = [];
export const onSave = (fn) => saveHooks.push(fn);

/** Lagrer lokalt og sender endringer til skyen (hvis synk er på). */
export function save() {
  saveLocal();
  for (const h of saveHooks) h();
}

/** Lagrer kun lokalt (brukes når endringer kommer fra skyen). */
export function saveLocal() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch (e) {
    alert('Kunne ikke lagre data på enheten: ' + e.message);
  }
}

export function replaceDb(data) {
  if (!data || !Array.isArray(data.players) || !Array.isArray(data.tournaments)) {
    throw new Error('Filen ser ikke ut som en ADK-sikkerhetskopi.');
  }
  for (const k of Object.keys(db)) delete db[k];
  Object.assign(db, blank(), data, { settings: { ...blank().settings, ...data.settings } });
  save();
}

export function resetDb() {
  replaceDb(blank());
}

export const getT = (id) => db.tournaments.find((t) => t.id === id);
export const getP = (id) => db.players.find((p) => p.id === id);
