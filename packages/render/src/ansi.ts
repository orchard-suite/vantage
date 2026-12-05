/**
 * Terminal color codes in pasted output (a Terraform plan, a test run):
 * drawn as the theme's own colors in a code block, and dropped everywhere
 * else, so a reader never sees `[32m`. Only SGR codes (ESC [ ... m) carry
 * a look; every other escape sequence is dropped.
 */

const ESCAPE = /\x1b\[[0-9;?]*[A-Za-z]|\x1b[()][0-9A-Za-z]|\x1b[=>78]|\x1b\]8;[^\x07\x1b]*(?:\x07|\x1b\\)/g;

/** The eight terminal colors, as the palette's path colors (tokens.ts), so they hold in light and dark. */
const COLOR = ['var(--muted)', 'var(--path-red)', 'var(--path-emerald)', 'var(--path-amber)', 'var(--path-blue)', 'var(--path-violet)', 'var(--path-teal)', 'var(--ink)'] as const;

interface Look {
  color?: string;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
}

const PLAIN: Look = { bold: false, dim: false, italic: false, underline: false };

export const hasAnsi = (text: string): boolean => text.includes('\x1b');

/** The text with every escape sequence taken out. */
export function stripAnsi(text: string): string {
  return text.replace(ESCAPE, '').replace(/\x1b/g, '');
}

/** A look after one SGR code's numbers. */
function apply(look: Look, codes: number[]): Look {
  let next = { ...look };
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i]!;
    if (c === 0) next = { ...PLAIN };
    else if (c === 1) next.bold = true;
    else if (c === 2) next.dim = true;
    else if (c === 3) next.italic = true;
    else if (c === 4) next.underline = true;
    else if (c === 22) next = { ...next, bold: false, dim: false };
    else if (c === 23) next.italic = false;
    else if (c === 24) next.underline = false;
    else if (c === 39) delete next.color;
    else if ((c >= 30 && c <= 37) || (c >= 90 && c <= 97)) next.color = COLOR[c % 10]!;
    // 256 and true color pick a shade the theme does not hold: skip their numbers and keep the color it had.
    else if (c === 38 || c === 48) i += codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 1;
  }
  return next;
}

function style(look: Look): string {
  const parts = [
    look.color ? `color:${look.color}` : '',
    look.bold ? 'font-weight:var(--w-strong)' : '',
    look.dim ? 'opacity:.7' : '',
    look.italic ? 'font-style:italic' : '',
    look.underline ? 'text-decoration:underline' : '',
  ].filter(Boolean);
  return parts.join(';');
}

/** Text with color codes as escaped HTML, each run in a span that carries its look. */
export function ansiHtml(text: string, esc: (s: string) => string): string {
  let look: Look = { ...PLAIN };
  let out = '';
  let at = 0;
  const run = (s: string): void => {
    if (!s) return;
    const st = style(look);
    out += st ? `<span style="${st}">${esc(s)}</span>` : esc(s);
  };
  for (const m of text.matchAll(ESCAPE)) {
    run(stripAnsi(text.slice(at, m.index)));
    at = m.index + m[0].length;
    const sgr = /^\x1b\[([0-9;]*)m$/.exec(m[0]);
    if (sgr) look = apply(look, sgr[1] ? sgr[1].split(';').map(Number) : [0]);
  }
  run(stripAnsi(text.slice(at)));
  return out;
}
