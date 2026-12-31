/**
 * A failed render: a document's page whose drawing reports an error. A
 * document the producer could not draw at all still gets a page, with
 * the error that stopped it, so this check stops that too. A page that
 * names its text for agents has one, with words in it, that `llms.txt`
 * lists.
 */
import type { Check, Finding } from '../check.ts';
import { pageBundle, textOf } from '../check.ts';

interface Drawn {
  readonly diagnostics?: readonly { readonly severity?: string; readonly message?: string }[];
}

/** How a page names its own text. */
const TEXT_LINK = /<link rel="alternate" type="text\/markdown"/;

export const renderCheck: Check = {
  id: 'render',
  description: 'A document that did not draw',
  async run(files) {
    const out: Finding[] = [];
    const texts = new Map(files.map((f) => [f.filename, f]));
    const index = texts.get('llms.txt');
    const listed = index && textOf(index);
    for (const f of files) {
      const text = textOf(f);
      const json = text === undefined ? undefined : pageBundle(text);
      if (json === undefined) continue;
      const drawn = JSON.parse(json) as Drawn;
      for (const d of drawn.diagnostics ?? []) if (d.severity === 'error') out.push({ check: 'render', path: f.filename, message: d.message ?? 'an error' });
      if (!TEXT_LINK.test(text!)) continue;
      const beside = f.filename.replace(/\.html$/, '.md');
      const words = texts.get(beside) && textOf(texts.get(beside)!);
      if (!words?.trim()) out.push({ check: 'render', path: beside, message: 'the page has no text for agents' });
      else if (!listed?.includes(`/${beside.split('/').map(encodeURIComponent).join('/')})`)) out.push({ check: 'render', path: beside, message: 'llms.txt does not list it' });
    }
    return out;
  },
};
