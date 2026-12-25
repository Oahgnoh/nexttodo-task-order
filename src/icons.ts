import symbols from './symbols.svg?raw';

export { symbols };
// Same order as quadrantNames, including the unassigned tray.
export const quadrantIcons = ['bolt', 'plan', 'chat', 'pause', 'inbox'];
export const icon = (id: string, cls = '') =>
  `<svg class="io${cls ? ` ${cls}` : ''}" aria-hidden="true"><use href="#${id}"/></svg>`;
