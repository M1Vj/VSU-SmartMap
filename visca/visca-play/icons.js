const shapes = {
  coin:'<circle cx="12" cy="12" r="10" fill="#ffa42e" stroke="#c26620"/><circle cx="12" cy="11" r="8" fill="#ffdc47" stroke="#fff098"/><path d="m12 5 2 4 4 .6-3 3 .7 4.4-3.7-2-3.7 2 .7-4.4-3-3L10 9Z" fill="#e48518" stroke="none"/>',
  gear:'<path d="m9 5 .8-3h4.4l.8 3 2 .9 2.8-1.1 2 3.6-2 2v3.2l2 2-2 3.6-2.8-1.1-2 .9-.8 3H9.8L9 19l-2-.9-2.8 1.1-2-3.6 2-2v-3.2l-2-2 2-3.6L7 6Z"/><circle cx="12" cy="12" r="3"/>',
  pin:'<path d="M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
  people:'<circle cx="9" cy="8" r="4"/><path d="M2 20a7 6 0 1 1 14 0Zm14-15q6 3 1 6m1 4q4 1 4 5h-3"/>',
  sound:'<path d="M3 9v6h4l6 5V4L7 9Zm13-1q4 4 0 8m3-11q6 7 0 14"/>',
  muted:'<path d="M3 9v6h4l6 5V4L7 9Zm14 1 5 5m0-5-5 5"/>',
  pad:'<path fill="#fff8dc" d="M6 5h12C22 5 25 19 20 19q-2 0-5-4H9q-3 4-5 4C-1 19 2 5 6 5Z"/><path d="M5 10h5M7.5 7.5v5M15 11h.1M18 9h.1"/>',
  wave:'<path fill="#ffce67" d="m6 14-3-4q-2-3 1-3l5 5-5-8q1-3 3-1l5 7-3-7q1-3 3-1l4 8-1-5q1-3 3 0l2 8q1 8-7 9-5 0-10-5-2-3 1-3l4 2Z"/><path d="m20 2 2 4M2 19l3 3"/>',
  jump:'<path d="M5 12 12 5l7 7m-7-6v12m-7 3h14"/>',
  expand:'<path d="M14 4h6v6M10 20H4v-6m0 6 6-6m4-4 6-6"/>',
  book:'<path fill="#32b7a2" d="M5 2h13a2 2 0 0 1 2 2v16H6q-3 0-3-3V5q0-3 2-3Z"/><path fill="#fff4d3" d="M6 16h14v5H6a2.5 2.5 0 0 1 0-5Z"/><path d="M9 7h6m-6 4h3" stroke="#fff5bc"/>',
  chat:'<path d="M4 18C-3 9 5 3 12 3c6 0 10 4 10 9s-5 10-13 8l-5 2Z"/><path d="M8 12h.1m3.9 0h.1m3.9 0h.1" stroke-width="3"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>', next:'<path d="m9 5 7 7-7 7"/>',
  check:'<path d="m4 12 5 5L20 6"/>',
};
export const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">'+shapes[key]+'</svg>';
export function paintIcons(host){
  for (const el of host.querySelectorAll('[data-icon]')) el.innerHTML=icon(el.dataset.icon);
}
