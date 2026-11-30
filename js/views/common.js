// Éléments partagés entre vues : bandeau brouillon, champs liés à un document partagé.
import { hasDraft, canEditDoc, discardDraft, publishDraft, editDoc } from '../store.js';
import { esc, icon, run } from '../ui.js';

export function draftBanner(key) {
  if (hasDraft(key)) {
    return `<div class="banner warn">${icon('pencil-line')}<span>Brouillon personnel, non partagé.</span>
      <button class="btn btn-sm btn-ghost" data-discard="${key}">Revenir à la version du groupe</button>
      ${canEditDoc(key) ? `<button class="btn btn-sm btn-primary" data-publish="${key}">Publier</button>` : ''}</div>`;
  }
  if (!canEditDoc(key)) return `<div class="banner info">${icon('info')}<span>Vos réglages restent un brouillon personnel ; un admin publie la version du groupe.</span></div>`;
  return '';
}

export function bindDraftBanner(el) {
  el.querySelectorAll('[data-discard]').forEach((b) => b.addEventListener('click', () => discardDraft(b.dataset.discard)));
  el.querySelectorAll('[data-publish]').forEach((b) => b.addEventListener('click', () => run(() => publishDraft(b.dataset.publish), 'Publié pour le groupe')));
}

export function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
export function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    if (o[keys[i]] == null || typeof o[keys[i]] !== 'object') o[keys[i]] = {};
    o = o[keys[i]];
  }
  o[keys[keys.length - 1]] = value;
}

/** Valeur affichée d'un champ typé. */
export function fieldValue(type, v) {
  if (v == null) return '';
  if (type === 'cents') return String(Math.round(v) / 100);
  return String(v);
}
/** Conversion saisie → valeur stockée. null si invalide. */
export function parseField(type, raw) {
  const n = Number(String(raw).replace(',', '.').trim());
  if (String(raw).trim() === '' || !Number.isFinite(n) || n < 0) return null;
  if (type === 'cents') return Math.round(n * 100);
  if (type === 'int') return Math.round(n);
  if (type === 'price') return Math.round(n * 1000) / 1000;
  return Math.round(n * 100) / 100;
}

/** Champ numérique lié à un chemin d'un document partagé. */
export function docField({ path, type = 'num', value, label, unit = '', min = 0, step = 'any', cls = '' }) {
  return `<label class="field ${cls}"><span>${esc(label)}</span>
    <div class="input-unit"><input class="input num" type="number" inputmode="decimal" min="${min}" step="${step}" data-path="${path}" data-type="${type}" value="${esc(fieldValue(type, value))}" aria-label="${esc(label)}">${unit ? `<span>${esc(unit)}</span>` : ''}</div></label>`;
}

/** Enregistre les champs [data-path] d'un conteneur dans le document `key`. */
export function bindDocFields(el, key) {
  el.querySelectorAll('[data-path]').forEach((inp) => {
    inp.addEventListener('change', () => {
      const type = inp.dataset.type || 'num';
      if (type === 'text' || type === 'select') {
        const v = type === 'text' ? inp.value.trim().slice(0, 40) : inp.value;
        editDoc(key, (d) => setPath(d, inp.dataset.path, v));
        return;
      }
      const v = parseField(type, inp.value);
      if (v === null) { inp.classList.add('invalid'); return; }
      inp.classList.remove('invalid');
      editDoc(key, (d) => setPath(d, inp.dataset.path, v));
    });
  });
}
