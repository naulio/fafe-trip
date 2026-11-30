// Dashboard — « Où en sommes-nous ? » (un écran : jauge, indicateurs, un graphique au choix, alertes)
import { state, me, prefs, emit } from '../store.js';
import { derive } from '../derive.js';
import { fmt, fmtPct, sum } from '../money.js';
import { formatDateFR } from '../finance.js';
import { esc, icon, kpi, avatar, progressBar, empty } from '../ui.js';
import { makeChart, gauge, baseOptions, euroAxis, theme } from '../charts.js';

export const meta = { id: 'dashboard', title: 'Dashboard', question: 'Où en sommes-nous ?', icon: 'layout-dashboard' };

const eur = (c) => Math.round(c) / 100;
const CHARTS = [
  { id: 'plan', label: 'Prévu / réel' },
  { id: 'split', label: 'Dépenses' },
  { id: 'members', label: 'Participants' },
  { id: 'transport', label: 'Transport' },
];

export function render() {
  const x = derive();
  const m = me();
  const saved = sum(state.funds.filter((f) => f.status === 'confirmed' && f.kind === 'saving').map((f) => f.amount_cents));
  const stillAvailable = x.group.confirmed - x.stats.total;
  const departed = x.daysLeft === 0;
  const alertTone = { success: 'ok', info: 'info', warning: 'warn', danger: 'bad' };
  let chartId = prefs.get('dash:chart', 'plan');
  if (!CHARTS.some((c) => c.id === chartId)) chartId = 'plan';
  const cats = state.defaults.expenseCategories;
  const usedCats = cats.filter((c) => x.stats.byCategory[c.id] > 0);

  const legend = {
    plan: '<span><i class="sw sw-p"></i>Prévu</span><span><i class="sw sw-c"></i>Réel</span>',
    split: usedCats.map((c) => `<span><i class="sw" style="background:${c.color}"></i>${esc(c.label)} · ${fmt(x.stats.byCategory[c.id])}</span>`).join(''),
    members: '<span><i class="sw sw-c"></i>Confirmé</span><span><i class="sw sw-p"></i>Prévu</span><span><i class="sw sw-t"></i>Manquant</span>',
    transport: `<span>${x.cmp.provisional ? `Comparaison provisoire : ${esc(x.cmp.missing.join(', '))}.` : x.cmp.cheaper === 'equal' ? 'Coûts équivalents.' : `${x.cmp.cheaper === 'car' ? 'Voitures' : 'Avion'} moins cher de ${fmt(x.cmp.diffPerPersonCents)} par personne.`}</span>`,
  }[chartId];

  const html = `
  <section class="card hero d-hero">
    <div class="hero-gauge">
      <canvas id="dash-gauge" aria-label="Progression collective"></canvas>
      <div class="gauge-center"><b>${fmtPct(x.group.progress)}</b><span>objectif collectif</span></div>
    </div>
    <div class="hero-stats">
      <div class="hstat">
        <span class="hstat-label"><span class="dot dot-c"></span>Disponible confirmé</span>
        <b class="money-xl" data-count="dash-confirmed" data-cents="${x.group.confirmed}">${fmt(x.group.confirmed)}</b>
        <span class="muted small">dont ${fmt(saved)} économisés · objectif ${fmt(x.group.goal)}</span>
      </div>
      <div class="hstat">
        <span class="hstat-label"><span class="dot dot-p"></span>Prévu</span>
        <b class="money-xl" data-count="dash-planned" data-cents="${x.group.planned}">${fmt(x.group.planned)}</b>
        ${x.group.hypothetical ? `<span class="muted small">+ ${fmt(x.group.hypothetical)} hypothétique, non compté</span>` : '<span class="muted small">pas encore confirmé</span>'}
      </div>
      <div class="hstat">
        <span class="hstat-label"><span class="dot dot-r"></span>Reste à économiser</span>
        <b class="money-xl ${x.group.remaining ? '' : 'text-ok'}" data-count="dash-remaining" data-cents="${x.group.remaining}">${fmt(x.group.remaining)}</b>
        <span class="muted small">${x.group.reachedCount} sur ${x.group.count} à l'objectif</span>
      </div>
    </div>
  </section>

  <div class="kpis d-kpis">
    ${kpi({ label: 'Budget maximal', value: fmt(x.group.budgetMax), sub: `${fmt(x.s.budgetPerPersonCents)} par personne` })}
    ${kpi({ label: 'Dépensé', value: fmt(x.stats.total), sub: `${x.stats.count} dépense${x.stats.count > 1 ? 's' : ''}`, hint: 'Dépenses enregistrées (collectives et personnelles), remboursements exclus.' })}
    ${kpi({ label: 'Encore disponible', value: fmt(stillAvailable), tone: stillAvailable < 0 ? 'bad' : '', sub: 'confirmé moins dépensé' })}
    ${kpi({ label: 'Cagnotte commune', value: fmt(x.pot.confirmed), tone: 'only-desktop', sub: `confirmé sur ${fmt(x.pot.target)}` })}
    ${kpi({ label: departed ? 'Voyage' : 'Avant le départ', value: departed ? 'En cours' : `J-${x.daysLeft}`, tone: 'only-mobile', sub: formatDateFR(x.d.start) })}
  </div>

  <section class="card fill d-charts">
    <header class="card-head">
      <div class="seg" role="tablist" aria-label="Graphique">${CHARTS.map((c) => `<button class="seg-opt ${c.id === chartId ? 'on' : ''}" data-chart="${c.id}" role="tab" aria-selected="${c.id === chartId}">${c.label}</button>`).join('')}</div>
      ${chartId === 'plan' ? `<span class="chip">Scénario ${esc(x.scenario.label || '')}</span>` : ''}
      ${chartId === 'members' ? `<a class="link" href="#/cagnotte">Détail ${icon('chevron-right')}</a>` : ''}
      ${chartId === 'transport' ? `<a class="link" href="#/transport">Comparer ${icon('chevron-right')}</a>` : ''}
    </header>
    ${chartId === 'split' && !x.stats.total
    ? `<div class="chart-box">${empty('receipt', 'Aucune dépense enregistrée pour l\'instant.', '<a class="btn btn-sm" href="#/depenses">Ajouter une dépense</a>')}</div>`
    : '<div class="chart-box"><canvas id="dash-chart"></canvas></div>'}
    <div class="legend">${legend}</div>
  </section>

  <div class="d-side">
    <section class="card fill">
      <header class="card-head"><h3>Alertes</h3><span class="chip">${x.alerts.length}</span></header>
      <div class="scroll">${x.alerts.length ? `<ul class="alerts">${x.alerts.map((a) => `<li class="alert ${alertTone[a.level]}"><span>${esc(a.text)}</span></li>`).join('')}</ul>` : empty('bell-off', 'Aucune alerte.')}</div>
    </section>
    <section class="card">
      <header class="card-head"><h3>Ma situation</h3><a class="link" href="#/budget">Mon budget ${icon('chevron-right')}</a></header>
      ${m && x.myFin ? `
        <div class="me-line">${avatar(m, 'lg')}<div><b>${esc(m.display_name)}</b><span class="muted small">${fmt(x.myFin.confirmed)} sur ${fmt(x.myFin.goal)}</span></div>
          <b class="money-lg ${x.myFin.remaining ? '' : 'text-ok'}">${x.myFin.remaining ? fmt(x.myFin.remaining) : 'Atteint'}</b></div>
        ${progressBar({ confirmed: x.myFin.confirmed, planned: x.myFin.planned, goal: x.myFin.goal })}
        <div class="mini-stats">
          <div><span class="muted small">Par mois</span><b>${x.myNeeds && x.myFin.remaining ? fmt(x.myNeeds.perMonth) : '—'}</b></div>
          <div><span class="muted small">Par semaine</span><b>${x.myNeeds && x.myFin.remaining ? fmt(x.myNeeds.perWeek) : '—'}</b></div>
          <div><span class="muted small">Solde dépenses</span><b class="${x.myBalance > 0 ? 'text-ok' : x.myBalance < 0 ? 'text-bad' : ''}">${fmt(x.myBalance, { sign: true })}</b></div>
        </div>` : empty('user-x', 'Profil introuvable.')}
    </section>
  </div>`;

  function mount(el) {
    const t = theme();
    gauge(el.querySelector('#dash-gauge'), x.group.progress, x.group.progress >= 1 ? t.success : t.primary);
    el.querySelectorAll('[data-chart]').forEach((b) => b.addEventListener('click', () => { prefs.set('dash:chart', b.dataset.chart); emit(); }));
    const canvas = el.querySelector('#dash-chart');
    if (!canvas) return;
    const noGrid = { grid: { display: false }, border: { display: false } };

    if (chartId === 'plan') {
      const planCats = cats.filter((c) => (x.sim.byCategory[c.id] || 0) > 0 || (x.stats.byCategory[c.id] || 0) > 0);
      makeChart(canvas, {
        type: 'bar',
        data: {
          labels: planCats.map((c) => c.label),
          datasets: [
            { label: 'Prévu', data: planCats.map((c) => eur(x.sim.byCategory[c.id] || 0)), backgroundColor: t.planned, borderRadius: 6, maxBarThickness: 26 },
            { label: 'Réel', data: planCats.map((c) => eur(x.stats.byCategory[c.id] || 0)), backgroundColor: t.primary, borderRadius: 6, maxBarThickness: 26 },
          ],
        },
        options: baseOptions({ scales: { y: euroAxis(), x: noGrid } }),
      });
    } else if (chartId === 'split') {
      makeChart(canvas, {
        type: 'doughnut',
        data: { labels: usedCats.map((c) => c.label), datasets: [{ data: usedCats.map((c) => eur(x.stats.byCategory[c.id])), backgroundColor: usedCats.map((c) => c.color), borderWidth: 2, borderColor: t.surface }] },
        options: { ...baseOptions(), cutout: '66%' },
      });
    } else if (chartId === 'members') {
      const rows = x.group.rows;
      makeChart(canvas, {
        type: 'bar',
        data: {
          labels: rows.map((r) => r.member.display_name),
          datasets: [
            { label: 'Confirmé', data: rows.map((r) => eur(Math.min(r.confirmed, r.goal || r.confirmed))), backgroundColor: t.primary, borderRadius: 4, barPercentage: 0.7 },
            { label: 'Prévu', data: rows.map((r) => eur(Math.max(0, Math.min(r.planned, r.goal - r.confirmed)))), backgroundColor: t.planned, borderRadius: 4, barPercentage: 0.7 },
            { label: 'Manquant', data: rows.map((r) => eur(r.remainingAfterPlanned)), backgroundColor: t.track, borderRadius: 4, barPercentage: 0.7 },
          ],
        },
        options: baseOptions({ indexAxis: 'y', scales: { x: { ...euroAxis(), stacked: true }, y: { stacked: true, ...noGrid } } }),
      });
    } else {
      const budgetPP = x.s.budgetPerPersonCents;
      makeChart(canvas, {
        type: 'bar',
        data: {
          labels: ['Voitures', 'Avion + location'],
          datasets: [
            { label: 'Transport', data: [eur(x.car.perPersonCents), eur(x.plane.perPersonCents)], backgroundColor: [t.primary, t.planned], borderRadius: 6, barPercentage: 0.55 },
            { label: `Reste sur ${fmt(budgetPP)}`, data: [eur(Math.max(0, budgetPP - x.car.perPersonCents)), eur(Math.max(0, budgetPP - x.plane.perPersonCents))], backgroundColor: t.track, borderRadius: 6, barPercentage: 0.55 },
          ],
        },
        options: baseOptions({ indexAxis: 'y', scales: { x: { ...euroAxis(), stacked: true }, y: { stacked: true, ...noGrid } } }),
      });
    }
  }

  return { html, mount };
}
