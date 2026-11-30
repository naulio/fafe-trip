// Graphiques Chart.js harmonisés avec le thème (clair/sombre).
import { fmt, fmtShort } from './money.js';

const registry = new Set();

export function theme() {
  const cs = getComputedStyle(document.documentElement);
  const v = (n) => cs.getPropertyValue(n).trim();
  return {
    text: v('--text'), muted: v('--muted'), grid: v('--border'), surface: v('--surface'),
    primary: v('--primary'), accent: v('--accent'), success: v('--success'), warning: v('--warning'),
    danger: v('--danger'), planned: v('--planned'), track: v('--track'),
  };
}

export function makeChart(canvas, config) {
  if (!canvas) return null;
  if (!window.Chart) {
    canvas.insertAdjacentHTML('afterend', '<p class="muted small">Graphique indisponible hors ligne.</p>');
    canvas.remove();
    return null;
  }
  const t = theme();
  window.Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  window.Chart.defaults.color = t.muted;
  window.Chart.defaults.borderColor = t.grid;
  const chart = new window.Chart(canvas, config);
  registry.add(chart);
  return chart;
}

export function destroyCharts() {
  registry.forEach((c) => c.destroy());
  registry.clear();
}

const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export function baseOptions(extra = {}) {
  const t = theme();
  return {
    responsive: true,
    maintainAspectRatio: false,
    animation: reduced() ? false : { duration: 500 },
    plugins: {
      legend: { display: false, labels: { boxWidth: 10, boxHeight: 10, usePointStyle: true, color: t.muted } },
      tooltip: {
        backgroundColor: t.text, titleColor: t.surface, bodyColor: t.surface, padding: 10, cornerRadius: 8, displayColors: true,
        callbacks: { label: (ctx) => ` ${ctx.dataset.label ? `${ctx.dataset.label} : ` : ''}${fmt(Math.round((ctx.raw ?? 0) * 100))}` },
      },
    },
    ...extra,
  };
}

/** Axe en euros (les données sont passées en euros). */
export const euroAxis = (extra = {}) => ({
  grid: { color: theme().grid, drawTicks: false },
  border: { display: false },
  ticks: { callback: (v) => fmtShort(Math.round(v * 100)), padding: 6 },
  ...extra,
});

/** Jauge semi-circulaire. */
export function gauge(canvas, ratio, color) {
  const t = theme();
  const r = Math.max(0, Math.min(1, ratio));
  return makeChart(canvas, {
    type: 'doughnut',
    data: { datasets: [{ data: [r, 1 - r], backgroundColor: [color || t.primary, t.track], borderWidth: 0, borderRadius: [8, 0] }] },
    options: { ...baseOptions(), rotation: -90, circumference: 180, cutout: '78%', plugins: { legend: { display: false }, tooltip: { enabled: false } } },
  });
}
