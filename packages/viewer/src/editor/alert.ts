/**
 * The hub's one-line alert (VAN-5067 point 3), drawn without React: a tone,
 * its icon and words, and, where it leads somewhere, a press on the whole
 * line. Detail under it shows open; a close takes the alert away.
 */
import { icon } from '../icons.ts';

export interface AlertParts {
  /** Where the line leads: a press on it. */
  readonly press?: () => void;
  /** Its one act, at the end of the line. */
  readonly act?: HTMLElement;
  /** Detail under the line. */
  readonly more?: HTMLElement;
  /** Whether it has a close. */
  readonly closable?: boolean;
}

export function alertEl(tone: 'info' | 'warn' | 'bad', words: readonly (string | HTMLElement)[], parts: AlertParts = {}): HTMLDivElement {
  const box = document.createElement('div');
  box.className = `alert ${tone}${parts.more ? ' open' : ''}`;
  box.setAttribute('role', tone === 'info' ? 'note' : 'status');
  const line = document.createElement(parts.press ? 'button' : 'div');
  line.className = 'alert-line';
  if (parts.press) {
    line.setAttribute('type', 'button');
    line.addEventListener('click', parts.press);
  }
  const text = document.createElement('span');
  text.className = 'alert-t';
  text.append(...words);
  text.title = text.textContent ?? '';
  line.append(icon(tone === 'info' ? 'info' : 'warn', 14), text);
  if (parts.act) {
    const act = document.createElement('span');
    act.className = 'alert-act';
    act.append(parts.act);
    line.append(act);
  }
  if (parts.closable) {
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'ib alert-x';
    x.title = 'Close';
    x.setAttribute('aria-label', 'Close');
    x.append(icon('close', 13));
    x.addEventListener('click', () => box.remove());
    line.append(x);
  }
  box.append(line);
  if (parts.more) {
    parts.more.classList.add('alert-body');
    box.append(parts.more);
  }
  return box;
}
