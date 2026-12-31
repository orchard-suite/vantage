/**
 * Page templates as text an agent reads (VAN-3046): `page-templates` lists
 * the ones it may use, and `page-templates/<name>` gives one whole, ready to
 * fill: the document to write, the page, and how the page names what it was
 * filled from.
 */
import { SHIPPED_TEMPLATES } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { sha256 } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { templateNamed, templatesOf, type OfferedTemplate } from './page-templates.ts';

const ROOT = 'page-templates';

const named = async (ctx: AppContext, p: Principal, ref: string): Promise<OfferedTemplate> => {
  const t = await templateNamed(ctx, p, ref);
  if (!t) throw new HttpError(404, `no page template ${ref} reaches you; vantage_outline ${ROOT} lists the ones you may use`);
  return t;
};

const head = (t: OfferedTemplate): string => `${ROOT}/${t.ref}  ${t.title}: ${t.line}${t.from ? `  (${t.from.name}, edition ${t.from.edition})` : ''}`;
const sectionLines = (t: OfferedTemplate): string[] => t.sections.map((s) => `  #${s.id}  ${s.heading}${s.required ? '' : ' (may be left out)'}`);

export async function pageTemplatesOutline(ctx: AppContext, p: Principal, ref: string | undefined): Promise<string[]> {
  if (ref !== undefined) {
    const t = await named(ctx, p, ref);
    return [head(t), `For: ${t.audience}`, ...sectionLines(t)];
  }
  const all = await templatesOf(ctx, p);
  return [`${ROOT}: ${all.length} templates a page may start from; read one, with how to fill it, before you write`, ...all.map((t) => `  ${head(t)}`), '', 'A space publishes its own: a document with a template: block and one page, then vantage_styles with its address and publish: "<note>" (guide#page-templates).'];
}

/** The document a page made from a template is saved as. */
const documentText = (t: OfferedTemplate): string => ['title: <what the page is about>', 'views:', '  - id: page', '    kind: doc', '    title: <the same title>', `    template: ${t.ref}`, '    file: pages/page.md'].join('\n');

const FILL = `## How to fill it {#fill}

Read what you were given, all of it in one vantage_read, then write every
section from it. What a source does not say, find out, or say on the page
that nobody knows it yet; never make it up. The page names its evidence:

- A box: name it as \`[[document>box]]\`, so its facts stay the diagram's, and
  keep the picture that draws it beside the page with \`beside: document>view\`.
- A repository: read its files at one commit, and tie each section to the
  files it came from in the document's \`evidence\` (guide#evidence):
  \`- { to: page#section, files: [src/orders/], commit: 4f1c2ab }\`.
- An item: name it as \`[[item:KEY]]\` where you use what it says, and cite the
  records it follows as \`[[decision:REF]]\`.
- Notes: link the page or the day they are kept in under the section you
  took them to, or say whose notes they are and from when.

Keep each heading's anchor. The save answers with a warning that names any
section the template requires and the page lacks, and vantage_validate lists
the ones that still hold only the template's words.`;

export async function pageTemplateThing(ctx: AppContext, p: Principal, ref: string | undefined): Promise<{ address: string; version: string; text: string }> {
  const address = ref === undefined ? ROOT : `${ROOT}/${ref}`;
  const text = ref === undefined ? (await pageTemplatesOutline(ctx, p, undefined)).join('\n') : await templateText(await named(ctx, p, ref));
  return { address, version: (await sha256(text)).slice(0, 16), text };
}

function templateText(t: OfferedTemplate): string {
  const by = Object.hasOwn(SHIPPED_TEMPLATES, t.ref) ? 'Vantage ships it.' : `${t.from!.name} published it, edition ${t.from!.edition}${t.from!.note ? `: ${t.from!.note}` : ''}.`;
  return [`# ${t.title}`, '', `${t.line}. For: ${t.audience}. ${by}`, '', '```yaml', documentText(t), '```', '', 'Its page, pages/page.md, starts as:', '', '````markdown', t.text.trimEnd(), '````', '', FILL].join('\n');
}
