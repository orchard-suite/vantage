/** The titles and texts of the items a proposal would make, as the hub keeps them: each is read as a new item's is, and one the hub rewords is reworded in the proposal, so the person who accepts it reads the words the item gets (VAN-3150). */
import { parseDocument } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { withSwaps } from '../writing/body-door.ts';
import { keepTitles } from '../writing/title.ts';
import { blockIn, inBlock } from './proposal.ts';
import { bothRead, plainBodies } from './put-words.ts';

/** The proposal's body with its new items' words as the hub keeps them, and what it says of each it reworded. */
export async function keepProposedTitles(ctx: AppContext, p: Principal, body: string): Promise<{ readonly body: string; readonly said: string }> {
  const at = (blockIn(body)?.changes ?? []).flatMap((c, i): { path: (string | number)[]; title: string; body?: string | undefined }[] => {
    if (c.do === 'create') return [{ path: ['changes', i, 'title'], title: c.title, body: c.body }];
    return c.do === 'split' ? c.into.map((x, n) => ({ path: ['changes', i, 'into', n, 'title'], title: x.title, body: x.body })) : [];
  });
  if (!at.length) return { body, said: '' };
  const [kept, texts] = await bothRead(
    keepTitles(ctx, p, at.map((x) => x.title), 'change', at.map((x) => x.body)),
    plainBodies(ctx, p, at),
  );
  const said = `${kept.said}${texts.map((t) => t.said).join('')}`;
  const changed = at.flatMap((x, i) => [
    ...(kept.titles[i] !== undefined && kept.titles[i] !== x.title ? [{ path: x.path, text: kept.titles[i]! }] : []),
    ...(texts[i]!.swaps.length ? [{ path: [...x.path.slice(0, -1), 'body'], text: withSwaps(x.body ?? '', texts[i]!.swaps) }] : []),
  ]);
  if (!changed.length) return { body, said };
  return {
    body: inBlock(body, (yaml) => {
      const doc = parseDocument(yaml);
      for (const c of changed) doc.setIn(c.path, c.text);
      return doc.toString({ lineWidth: 0 }).trimEnd();
    }),
    said,
  };
}
