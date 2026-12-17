/** The hub's one-line alert (VAN-5067 point 3), drawn without React: a tone, its words, and, where it leads somewhere, a press on the whole line. */
export function alertEl(tone: 'info' | 'warn' | 'bad', words: readonly (string | HTMLElement)[], press?: () => void): HTMLDivElement {
  const box = document.createElement('div');
  box.className = `alert ${tone}`;
  box.setAttribute('role', tone === 'info' ? 'note' : 'status');
  const line = document.createElement(press ? 'button' : 'div');
  line.className = 'alert-line';
  if (press) {
    line.setAttribute('type', 'button');
    line.addEventListener('click', press);
  }
  const text = document.createElement('span');
  text.className = 'alert-t';
  text.append(...words);
  text.title = text.textContent ?? '';
  line.append(text);
  box.append(line);
  return box;
}
