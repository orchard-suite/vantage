/**
 * A failed render: a document's page whose drawing reports an error. A
 * document the producer could not draw at all still gets a page, with
 * the error that stopped it, so this check stops that too.
 */
import type { Check, Finding } from '../check.ts';
import { pageBundle, textOf } from '../check.ts';

interface Drawn {
  readonly diagnostics?: readonly { readonly severity?: string; readonly message?: string }[];
}

export const renderCheck: Check = {
  id: 'render',
  description: 'A document that did not draw',
  async run(files) {
    const out: Finding[] = [];
    for (const f of files) {
      const text = textOf(f);
      const json = text === undefined ? undefined : pageBundle(text);
      if (json === undefined) continue;
      const drawn = JSON.parse(json) as Drawn;
      for (const d of drawn.diagnostics ?? []) if (d.severity === 'error') out.push({ check: 'render', path: f.filename, message: d.message ?? 'an error' });
    }
    return out;
  },
};
