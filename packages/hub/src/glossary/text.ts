/**
 * The glossary as text an agent reads (VAN-3099): `glossary` lists every
 * term the reader sees, by scope; `glossary/<workspace>` every term that
 * reaches that workspace, nearest first; `#<word>` one word, the nearest
 * definition first and then every other scope's. Read only: a term is
 * written by writing or patching its glossary page (VAN-5002).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { sha256 } from '../crypto.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { namedLines, namedList } from '../identity/linked.ts';
import { termsNamedIn } from './named.ts';
import { termsNamed, visibleTerms, type Term } from './reach.ts';

/** The address of the glossary, from a workspace or from nowhere. */
export const glossaryAddress = (workspace: string | undefined): string => (workspace ? `glossary/${workspace}` : 'glossary');

async function termsAt(ctx: AppContext, p: Principal, workspace: string | undefined): Promise<Term[]> {
  return visibleTerms(ctx, p, workspace ? await workspaceAt(ctx, p, workspace, 'viewer') : undefined);
}

const names = (t: Term): string => (t.aliases.length ? `${t.name} (${t.aliases.join(', ')})` : t.name);

/** One term in a line: its names, its scope, its steward, and where to read or patch it. */
function termLine(t: Term): string {
  return `${names(t)}  at ${t.scopeText}${t.defined ? '' : '  not yet defined'}${t.steward ? `  steward ${t.steward_address ?? t.steward}` : ''}  ${t.address}  ${t.url}`;
}

/** One term in full, as Markdown under its own heading. */
function termText(t: Term, level = '##'): string {
  const fields = [`- Scope: ${t.scopeText}`, ...(t.aliases.length ? [`- Other names: ${t.aliases.join(', ')}`] : []), ...(t.steward ? [`- Steward: ${t.steward}`] : []), ...(t.source ? [`- Source: ${t.source}`] : []), ...(t.status ? [`- Status: ${t.status}`] : []), `- Page: ${t.address}`, `- Link: ${t.url}`];
  return [`${level} ${t.name}`, '', t.definition || (t.defined ? '(no definition written)' : '(not yet defined)'), '', ...fields].join('\n');
}

export async function glossaryOutline(ctx: AppContext, p: Principal, workspace: string | undefined): Promise<string[]> {
  const terms = await termsAt(ctx, p, workspace);
  const here = glossaryAddress(workspace);
  const head = `${here}: ${terms.length} term${terms.length === 1 ? '' : 's'}${workspace ? ` reach ${workspace}, nearest scope first` : ' you may see, widest scope first'}; read one word with vantage_read ${here}#<word>`;
  if (!terms.length) return [head, `None yet. A glossary is a doc view with glossary: true, one term per ## heading (guide#glossary).`];
  const out = [head];
  let scope = '';
  for (const t of terms) {
    if (t.scope !== scope) {
      scope = t.scope;
      out.push(`${t.scopeText}:`);
    }
    out.push(`  ${termLine(t)}`);
  }
  return out;
}

export async function glossaryThing(ctx: AppContext, p: Principal, workspace: string | undefined): Promise<{ address: string; version: string; text: string }> {
  const terms = await termsAt(ctx, p, workspace);
  const address = glossaryAddress(workspace);
  const text = [`# Glossary${workspace ? ` from ${workspace}` : ''}`, '', `Nearest scope first. Change a term at its page; read one word at ${address}#<word>.`, '', ...terms.map((t) => `${termText(t)}\n`)].join('\n');
  return { address, version: (await sha256(text)).slice(0, 16), text };
}

/** One word: the nearest definition first, then each other scope's; or what to try when nothing answers to it. */
export async function glossaryWord(ctx: AppContext, p: Principal, workspace: string | undefined, word: string): Promise<string> {
  const all = await termsAt(ctx, p, workspace);
  const hits = termsNamed(all, decodeURIComponent(word));
  const address = glossaryAddress(workspace);
  if (!hits.length) return `No term you may see answers to "${word}"${workspace ? ` from ${workspace}` : ''}. vantage_outline ${address} lists the ${all.length} that do; a new term is a ## heading on a glossary page (guide#glossary).`;
  const [nearest, ...rest] = hits;
  const named = namedLines(await namedList(ctx, p, (await termsNamedIn(ctx, p, [nearest!]))[0]!));
  const out = [`${termText(nearest!, '#')}`, '', `## Named in`, '', ...(named.length ? named.map((l) => `- ${l}`) : ['No page or journal passage you may open names it yet.'])];
  if (rest.length) out.push('', `## Also defined at ${rest.length} other scope${rest.length === 1 ? '' : 's'}`, '', ...rest.map((t) => `${termText(t, '###')}\n`));
  return out.join('\n');
}
