// Felles UI-hjelpere.
import { db } from './store.js';
import { BYE } from './logic.js';

export const actions = {};
export const ui = { render: () => {} };

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export function pname(id) {
  if (id === BYE) return 'Walkover';
  if (!id) return '…';
  if (id.startsWith('bot:')) return `Bot nivå ${id.slice(4)}`;
  if (id.startsWith('guest:')) return id.slice(6) || 'Gjest';
  const p = db.players.find((x) => x.id === id);
  return p ? p.name : 'Ukjent spiller';
}

export const num = (n, d = 2) => (n ? n.toFixed(d).replace('.', ',') : '–');
export const dash = (n) => (n == null || n === 0 ? '–' : n);

let toastTimer;
export function toast(msg, kind = '') {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    document.body.appendChild(el);
  }
  el.className = 'show ' + kind;
  el.textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = ''), 2200);
}

export function modal(html, { dismissable = true } = {}) {
  closeModal();
  const wrap = document.createElement('div');
  wrap.id = 'modal';
  wrap.innerHTML = `<div class="modal-card">${html}</div>`;
  if (dismissable) wrap.addEventListener('click', (e) => e.target === wrap && closeModal());
  document.body.appendChild(wrap);
  const f = wrap.querySelector('[autofocus]');
  if (f) f.focus();
}

export function closeModal() {
  const m = $('#modal');
  if (m) m.remove();
}

export const go = (hash) => {
  if (location.hash === hash) ui.render();
  else location.hash = hash;
};

export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-');
  return `${d}.${m}.${y}`;
}
