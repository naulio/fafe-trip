// Organisation — « Qu'est-ce qu'il reste à faire ? »
import { prefs, emit } from '../store.js';
import { icon } from '../ui.js';
import * as checklists from './checklists.js';
import * as planning from './planning.js';
import * as menus from './menus.js';

export const meta = { id: 'organisation', title: 'Organisation', question: 'Qu\'est-ce qu\'il reste à faire ?', icon: 'list-checks' };

const TABS = [
  { id: 'checklists', label: 'Checklists', icon: 'list-checks', mod: checklists },
  { id: 'planning', label: 'Planning', icon: 'calendar-days', mod: planning },
  { id: 'menus', label: 'Menus & courses', icon: 'chef-hat', mod: menus },
];

export function render() {
  const tabId = prefs.get('tab:orga', 'checklists');
  const tab = TABS.find((t) => t.id === tabId) || TABS[0];
  const inner = tab.mod.render();
  return {
    html: `<div class="tabs" role="tablist">${TABS.map((t) => `<button class="tab ${t.id === tab.id ? 'on' : ''}" data-tab="${t.id}" role="tab">${t.label}</button>`).join('')}</div>${inner.html}`,
    mount(el) {
      el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { prefs.set('tab:orga', b.dataset.tab); emit(); }));
      inner.mount(el);
    },
  };
}
