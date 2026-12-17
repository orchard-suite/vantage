/** The alert over the stage that lists a document's errors, with a close; nothing when there are none. */
import type { Bundle } from './bundle.ts';
import { h } from './dom.ts';
import { alertEl } from './editor/alert.ts';

export function showDiagnostics(diagnostics: Bundle['diagnostics'], area: HTMLElement): void {
  const errors = diagnostics.filter((d) => d.severity === 'error');
  if (!errors.length) return;
  const list = h('ul');
  for (const x of errors) list.appendChild(h('li', undefined, `${x.line ? `Line ${x.line}: ` : ''}${x.message}`));
  const more = h('div');
  more.append(list);
  const d = alertEl('bad', [errors.length === 1 ? 'This document has an error' : `This document has ${errors.length} errors`], { more, closable: true });
  d.classList.add('v-diag');
  area.appendChild(d);
}
