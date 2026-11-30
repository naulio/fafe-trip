// Utilitaires d'interface : échappement, icônes, toasts, modales, confirmations, champs.
import { fmt, pct } from './money.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const icon = (name, cls = '') => `<i data-lucide="${name}" class="ic ${cls}" aria-hidden="true"></i>`;
export function refreshIcons(root = document) {
  if (window.lucide && window.lucide.createIcons) window.lucide.createIcons({ attrs: { 'stroke-width': 1.9 }, nameAttr: 'data-lucide', root });
}
export const tip = (text) => `<span class="tip" tabindex="0" role="note" aria-label="${esc(text)}" data-tip="${esc(text)}">${icon('info')}</span>`;

/** Centimes → valeur de champ « 12,5 ». */
export const centsToInput = (c) => (c == null ? '' : String(Math.round(c) / 100).replace('.', ','));

// ---------- Toasts ----------
export function toast(message, type = 'info') {
  let host = document.getElementById('toasts');
  if (!host) {
    host = document.createElement('div');
    host.id = 'toasts';
    host.setAttribute('role', 'status');
    host.setAttribute('aria-live', 'polite');
    document.body.appendChild(host);
  }
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const ic = { success: 'check-circle-2', error: 'alert-circle', warning: 'alert-triangle', info: 'info' }[type] || 'info';
  el.innerHTML = `${icon(ic)}<span>${esc(message)}</span>`;
  host.appendChild(el);
  refreshIcons(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); }, type === 'error' ? 5200 : 3200);
}

/** Exécute une action asynchrone avec retour visuel. */
export async function run(fn, success) {
  try {
    await fn();
    if (success) toast(success, 'success');
    return true;
  } catch (e) {
    console.error(e);
    toast(e.message || 'Erreur', 'error');
    return false;
  }
}

// ---------- Modales ----------
let modalStack = 0;
export function openModal({ title, body, wide = false, onMount }) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `
    <div class="modal-backdrop" data-close></div>
    <div class="modal ${wide ? 'modal-wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="mt-${modalStack}">
      <div class="modal-head">
        <h2 id="mt-${modalStack}">${esc(title)}</h2>
        <button class="icon-btn" data-close aria-label="Fermer">${icon('x')}</button>
      </div>
      <div class="modal-body">${body}</div>
    </div>`;
  modalStack++;
  const prevFocus = document.activeElement;
  document.body.appendChild(wrap);
  document.body.classList.add('modal-open');
  const close = () => {
    wrap.classList.remove('show');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => {
      wrap.remove();
      modalStack--;
      if (!modalStack) document.body.classList.remove('modal-open');
      if (prevFocus && prevFocus.focus) prevFocus.focus();
    }, 180);
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  refreshIcons(wrap);
  requestAnimationFrame(() => wrap.classList.add('show'));
  const first = wrap.querySelector('input:not([type=hidden]):not([type=checkbox]), select, textarea');
  if (first && window.matchMedia('(pointer: fine)').matches) setTimeout(() => first.focus(), 60);
  if (onMount) onMount(wrap.querySelector('.modal'), close);
  return close;
}

export function confirmDialog({ title = 'Confirmer', text, confirmLabel = 'Confirmer', danger = false, requireText = null }) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const close = openModal({
      title,
      body: `
        <p class="muted">${esc(text)}</p>
        ${requireText ? `<label class="field"><span>Tapez <b>${esc(requireText)}</b> pour confirmer</span><input class="input" data-req autocomplete="off"></label>` : ''}
        <div class="modal-actions">
          <button class="btn btn-ghost" data-cancel>Annuler</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok ${requireText ? 'disabled' : ''}>${esc(confirmLabel)}</button>
        </div>`,
      onMount(el) {
        const ok = el.querySelector('[data-ok]');
        const req = el.querySelector('[data-req]');
        if (req) req.addEventListener('input', () => { ok.disabled = req.value.trim().toUpperCase() !== requireText.toUpperCase(); });
        ok.addEventListener('click', () => { finish(true); close(); });
        el.querySelector('[data-cancel]').addEventListener('click', () => { finish(false); close(); });
        el.closest('.modal-wrap').addEventListener('click', (e) => { if (e.target.closest('[data-close]')) finish(false); });
      },
    });
  });
}

// ---------- Composants ----------
const AVATAR_COLORS = ['#2251C9', '#D9822B', '#2F7D5B', '#C2477A', '#7A5AC8', '#B8892A', '#3A8FA8', '#D2463C', '#5B6B82', '#4F7A28', '#A3562E', '#6366F1', '#0F766E'];
export function avatar(member, size = '') {
  if (!member) return `<span class="avatar ${size}">?</span>`;
  const name = member.display_name || '?';
  const parts = name.trim().split(/\s+/);
  const last = parts[parts.length - 1];
  const initials = (/^\d+$/.test(last) && parts.length > 1 ? `${parts[0][0]}${last}` : parts.map((p) => p[0]).join('')).slice(0, 3).toUpperCase();
  const color = member.color || AVATAR_COLORS[(Math.max(1, member.slot || 1) - 1) % AVATAR_COLORS.length];
  return `<span class="avatar ${size}" style="--av:${color}" title="${esc(name)}">${esc(initials)}</span>`;
}

/** Barre à 3 segments : confirmé (plein), prévu (hachuré), objectif. */
export function progressBar({ confirmed = 0, planned = 0, goal = 0, slim = false }) {
  const base = Math.max(goal, confirmed + planned, 1);
  const c = pct(confirmed, base) * 100;
  const p = pct(planned, base) * 100;
  const g = goal > 0 ? pct(goal, base) * 100 : 100;
  return `<div class="pbar ${slim ? 'slim' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="${goal}" aria-valuenow="${confirmed}" aria-label="${fmt(confirmed)} sur ${fmt(goal)}">
    <span class="pbar-c" style="width:${c}%"></span><span class="pbar-p" style="left:${c}%;width:${Math.min(p, 100 - c)}%"></span>
    ${g < 100 ? `<span class="pbar-goal" style="left:${g}%"></span>` : ''}
  </div>`;
}

export function segmented(name, options, value, attrs = '') {
  return `<div class="seg" role="radiogroup" ${attrs}>${options.map((o) => `
    <label class="seg-opt ${o.value === value ? 'on' : ''}"><input type="radio" name="${name}" value="${esc(o.value)}" ${o.value === value ? 'checked' : ''}>${o.icon ? icon(o.icon) : ''}<span>${esc(o.label)}</span></label>`).join('')}</div>`;
}

export const empty = (ic, text, action = '') => `<div class="empty">${icon(ic)}<p>${esc(text)}</p>${action}</div>`;

export function kpi({ label, value, sub = '', tone = '', hint = '' }) {
  return `<div class="kpi ${tone}">
    <div class="kpi-label"><span>${esc(label)}</span>${hint ? tip(hint) : ''}</div>
    <div class="kpi-value">${value}</div>
    ${sub ? `<div class="kpi-sub">${sub}</div>` : ''}
  </div>`;
}

/** Lecture typée d'un formulaire. */
export function formValues(form) {
  const fd = new FormData(form);
  const out = {};
  for (const [k, v] of fd.entries()) {
    if (k in out) out[k] = [].concat(out[k], v);
    else out[k] = v;
  }
  return out;
}

export function download(filename, content, mime) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Stepper +/- autour d'un champ numérique. */
export function stepper({ name, value, min = 0, max = 9999, step = 1, suffix = '', attrs = '' }) {
  return `<div class="stepper" data-stepper>
    <button type="button" class="icon-btn sm" data-step="-${step}" aria-label="Moins">${icon('minus')}</button>
    <input class="input num" type="number" name="${name}" value="${esc(value)}" min="${min}" max="${max}" step="${step}" ${attrs}>
    ${suffix ? `<span class="suffix">${esc(suffix)}</span>` : ''}
    <button type="button" class="icon-btn sm" data-step="${step}" aria-label="Plus">${icon('plus')}</button>
  </div>`;
}
export function bindSteppers(root) {
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    const input = b.closest('[data-stepper]').querySelector('input');
    const step = Number(b.dataset.step);
    const v = (Number(input.value) || 0) + step;
    const min = input.min === '' ? -Infinity : Number(input.min);
    const max = input.max === '' ? Infinity : Number(input.max);
    input.value = String(Math.round(Math.min(max, Math.max(min, v)) * 1000) / 1000);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
}

export const relTime = (ts) => {
  if (!ts) return 'jamais';
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 10) return 'à l\'instant';
  if (s < 60) return `il y a ${s} s`;
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  return new Date(ts).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
};

/** Active l'état visuel des contrôles segmentés dans un conteneur. */
export function bindSeg(root) {
  root.addEventListener('change', (e) => {
    if (e.target.type !== 'radio') return;
    const seg = e.target.closest('.seg');
    if (!seg) return;
    seg.querySelectorAll('.seg-opt').forEach((o) => o.classList.toggle('on', o.querySelector('input').checked));
  });
}
