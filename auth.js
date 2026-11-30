// Écrans d'accès : connexion / inscription / lien magique, création ou adhésion à un groupe, choix du groupe.
import { humanError } from './supabase.js';
import { esc, icon, refreshIcons, toast, formValues } from './js/ui.js';
import { sunrise } from './js/effects.js';

const brandPanel = (defaults) => `
  <div class="auth-brand">
    <div class="brand big">${logoAnimated()}<span>Fafe Trip</span></div>
    <p class="auth-tag">Le budget du voyage, ensemble.</p>
    <ul class="auth-facts">
      <li>${icon('users')}<b>${defaults.trip.participants}</b><span>voyageurs</span></li>
      <li>${icon('moon')}<b>14</b><span>nuits à Fafe</span></li>
      <li>${icon('wallet')}<b>${defaults.trip.budgetPerPersonCents / 100} €</b><span>max par personne</span></li>
    </ul>
    <img class="auth-art" src="assets/images/route.svg" alt="" aria-hidden="true">
  </div>`;

function logoAnimated() {
  return `<svg class="logo" viewBox="0 0 64 64" width="44" height="44" aria-hidden="true"><rect width="64" height="64" rx="16" fill="#0A62D8"/><circle data-sun cx="44" cy="22" r="8" fill="#F2A33A"/><path d="M8 44 Q20 36 32 44 T56 44 V56 H8 Z" fill="#7FA2F5" opacity=".55"/><path d="M14 46 L26 24 L33 34 L37 29 L48 46 Z" fill="#fff"/><path d="M26 24 L29.5 29.5 L27 31 L24.5 28 Z" fill="#DCE6FF"/></svg>`;
}

export function logo() {
  return '<img class="logo" src="assets/icons/icon.svg" alt="" width="28" height="28">';
}

function screen(root, inner, defaults) {
  root.innerHTML = `<div class="auth">${brandPanel(defaults)}<div class="auth-panel">${inner}</div></div>`;
  refreshIcons(root);
  sunrise(root);
  return root.querySelector('.auth-panel');
}

/** Connexion Supabase (ou bascule vers le mode local). */
export function showAuthScreen(root, { client, defaults, remoteAvailable, error, onLocal }) {
  let tab = 'signin';
  const draw = () => {
    const panel = screen(root, `
      <div class="auth-card">
        <h1>${tab === 'signup' ? 'Créer un compte' : 'Connexion'}</h1>
        ${error ? `<div class="banner bad">${icon('alert-circle')}<span>${esc(error)}</span></div>` : ''}
        ${remoteAvailable ? `
          <div class="seg auth-seg"><button class="seg-opt ${tab === 'signin' ? 'on' : ''}" data-t="signin">Connexion</button><button class="seg-opt ${tab === 'signup' ? 'on' : ''}" data-t="signup">Inscription</button></div>
          <form class="form" data-auth>
            <label class="field"><span>E-mail</span><input class="input" type="email" name="email" autocomplete="email" required></label>
            <label class="field"><span>Mot de passe</span><input class="input" type="password" name="password" minlength="8" autocomplete="${tab === 'signup' ? 'new-password' : 'current-password'}" required></label>
            <button class="btn btn-primary btn-block">${tab === 'signup' ? 'Créer mon compte' : 'Se connecter'}</button>
          </form>
          <button class="link-btn" data-magic>${icon('mail')}Recevoir un lien de connexion par e-mail</button>
          <div class="sep"><span>ou</span></div>` : `
          <div class="banner info">${icon('cloud-off')}<span>Synchronisation non configurée (config.js). Les données resteront sur cet appareil.</span></div>`}
        <button class="btn btn-block ${remoteAvailable ? 'btn-ghost' : 'btn-primary'}" data-local>Utiliser sur cet appareil (sans compte)</button>
        <p class="muted small center">${icon('lock')} Mode local : non synchronisé avec le groupe.</p>
      </div>`, defaults);

    panel.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.t; error = null; draw(); }));
    panel.querySelector('[data-local]').addEventListener('click', onLocal);
    const form = panel.querySelector('[data-auth]');
    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = formValues(form);
      const btn = form.querySelector('button');
      btn.disabled = true;
      try {
        if (tab === 'signup') {
          const { data, error: err } = await client.auth.signUp({ email: v.email.trim(), password: v.password, options: { emailRedirectTo: location.origin + location.pathname } });
          if (err) throw humanError(err);
          if (!data.session) toast('Compte créé : confirmez via le lien reçu par e-mail.', 'success');
        } else {
          const { error: err } = await client.auth.signInWithPassword({ email: v.email.trim(), password: v.password });
          if (err) throw humanError(err);
        }
      } catch (err) {
        toast(err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    });
    panel.querySelector('[data-magic]').addEventListener('click', async () => {
      const email = form.querySelector('[name=email]').value.trim();
      if (!email || !form.querySelector('[name=email]').checkValidity()) { toast('Saisissez votre e-mail', 'error'); return; }
      const { error: err } = await client.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
      if (err) toast(humanError(err).message, 'error');
      else toast('Lien envoyé : ouvrez-le depuis cet appareil.', 'success');
    });
  };
  draw();
}

/** Création d'un groupe ou adhésion par code. */
export function showOnboarding(root, { adapter, defaults, pendingCode, onCreated, onJoined, onBack }) {
  const remote = adapter.mode === 'remote';
  let preview = null;
  let tab = pendingCode && remote ? 'join' : 'create';
  const draw = () => {
    const panel = screen(root, `
      <div class="auth-card">
        <h1>${tab === 'join' ? 'Rejoindre le groupe' : 'Créer le groupe'}</h1>
        ${remote ? `<div class="seg auth-seg"><button class="seg-opt ${tab === 'create' ? 'on' : ''}" data-t="create">${icon('plus')}Créer</button><button class="seg-opt ${tab === 'join' ? 'on' : ''}" data-t="join">${icon('ticket')}Rejoindre</button></div>` : ''}
        ${tab === 'create' ? `
          <form class="form" data-create>
            <label class="field"><span>Nom du groupe</span><input class="input" name="name" required maxlength="80" value="Fafe Trip ${defaults.trip.year}"></label>
            <label class="field"><span>Votre prénom</span><input class="input" name="display" required maxlength="40" autocomplete="given-name"></label>
            <div class="grid-2 tight">
              <label class="field"><span>Année du voyage</span><input class="input num" type="number" name="year" min="2024" max="2100" value="${defaults.trip.year}" required></label>
              <label class="field"><span>Participants</span><input class="input num" type="number" name="slots" min="2" max="60" value="${defaults.trip.participants}" required></label>
            </div>
            <button class="btn btn-primary btn-block">Créer le groupe</button>
            <p class="muted small">Des places « Participant N » sont créées ; chacun réclame la sienne avec le code du groupe.</p>
          </form>` : `
          <form class="form" data-preview>
            <label class="field"><span>Code du groupe</span><input class="input code-input" name="code" required maxlength="14" value="${esc(pendingCode || '')}" autocomplete="off" autocapitalize="characters" placeholder="XXXXX-XXXXX"></label>
            ${preview ? '' : '<button class="btn btn-primary btn-block">Vérifier le code</button>'}
          </form>
          ${preview ? `
          <form class="form" data-join>
            <p><b>${esc(preview.name)}</b> · choisissez votre place :</p>
            ${preview.slots.length ? `<div class="pick-grid">${preview.slots.map((s, i) => `<label class="pick"><input type="radio" name="slot" value="${s.member_id}" ${i === 0 ? 'checked' : ''}><span class="slot">${s.slot}</span><span>${esc(s.display_name)}</span></label>`).join('')}</div>
            <label class="field"><span>Votre prénom</span><input class="input" name="display" required maxlength="40" autocomplete="given-name"></label>
            <button class="btn btn-primary btn-block">Rejoindre</button>` : '<div class="banner warn"><span>Toutes les places sont prises. Demandez à un admin d\'en ajouter.</span></div>'}
          </form>` : ''}`}
        ${onBack ? `<button class="link-btn" data-back>${icon('arrow-left')}Retour</button>` : ''}
      </div>`, defaults);

    panel.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.t; preview = null; draw(); }));
    const back = panel.querySelector('[data-back]');
    if (back) back.addEventListener('click', onBack);
    const create = panel.querySelector('[data-create]');
    if (create) create.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = formValues(create);
      const btn = create.querySelector('button');
      btn.disabled = true;
      try {
        const year = Number(v.year);
        const slots = Number(v.slots);
        if (!(year >= 2024 && year <= 2100)) throw new Error('Année invalide');
        if (!(slots >= 2 && slots <= 60)) throw new Error('Nombre de participants invalide');
        const gid = await adapter.rpc('create_group', { p_name: v.name.trim(), p_display_name: v.display.trim(), p_slots: slots });
        await onCreated(gid, { year });
      } catch (err) {
        toast(err.message, 'error');
        btn.disabled = false;
      }
    });
    const prev = panel.querySelector('[data-preview]');
    if (prev) {
      const input = prev.querySelector('[name=code]');
      input.addEventListener('input', () => { if (preview) { preview = null; draw(); } });
      prev.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const rows = await adapter.rpc('preview_group', { p_code: input.value });
          if (!rows || !rows.length) {
            const err = new Error('Code valide mais aucune place libre');
            err.full = true;
            throw err;
          }
          preview = { code: input.value, name: rows[0].group_name, slots: rows.map((r) => ({ member_id: r.member_id, slot: r.slot, display_name: r.display_name })) };
          draw();
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }
    const join = panel.querySelector('[data-join]');
    if (join) join.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = formValues(join);
      try {
        const gid = await adapter.rpc('join_group', { p_code: preview.code, p_member_id: v.slot, p_display_name: v.display.trim() });
        sessionStorage.removeItem('fafe:join');
        await onJoined(gid);
      } catch (err) {
        toast(err.message, 'error');
        if (/prise/.test(err.message)) { preview = null; draw(); }
      }
    });
  };
  draw();
}

/** Choix parmi plusieurs groupes. */
export function showGroupPicker(root, { groups, defaults, onPick, onNew, onSignOut }) {
  const panel = screen(root, `
    <div class="auth-card">
      <h1>Vos groupes</h1>
      <ul class="list">${groups.map((g) => `<li><button class="list-row clickable btn-block" data-g="${g.id}">${icon('users')}<b class="grow">${esc(g.name)}</b>${icon('chevron-right')}</button></li>`).join('')}</ul>
      <button class="btn btn-block" data-new>Créer ou rejoindre un groupe</button>
      ${onSignOut ? `<button class="link-btn" data-out>${icon('log-out')}Se déconnecter</button>` : ''}
    </div>`, defaults);
  panel.querySelectorAll('[data-g]').forEach((b) => b.addEventListener('click', () => onPick(b.dataset.g)));
  panel.querySelector('[data-new]').addEventListener('click', onNew);
  const out = panel.querySelector('[data-out]');
  if (out) out.addEventListener('click', onSignOut);
}
