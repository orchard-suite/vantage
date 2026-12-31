/**
 * Sprout's admin pages as text (VAN-5002): `admin/sprout/<page>` is each
 * one, and `admin/sprout` answers what `hub` does, as Markdown an agent reads a
 * section at a time. It is the same model the app draws, so the two never
 * say different things, and it opens to every system role, as the page
 * does (VAN-2034). It changes nothing: each act names the call it makes.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { sha256 } from '../../crypto.ts';
import { requireRoom } from '../../roles.ts';
import { notFound } from '../../http.ts';
import { hubThing } from '../hub-text.ts';
import { SPROUT_NAV } from '../sprout-paths.ts';
import type { Act, Block, Cell, ConsolePage, Part, Section } from './blocks.ts';
import type { Rack } from './blocks-room.ts';
import { at } from './page-kit.ts';
import { planText } from './plan.ts';
import { consolePage } from './pages.ts';

export const CONSOLE_ADDRESS = 'admin/sprout';

function actText(a: Act): string {
  switch (a.kind) {
    case 'link': return `[${a.label}](${a.href})`;
    case 'call': return `${a.label}: ${a.method} ${a.url}`;
    case 'form': return `${a.label}: ${a.form.method} ${a.form.url} {${[...Object.keys(a.form.base ?? {}), ...a.form.fields.map((f) => f.id)].join(', ')}}`;
    case 'switch': return `${a.label}: ${a.on ? 'on' : 'off'}`;
    case 'pick': return `${a.label}: ${a.options.map((o) => (o.on ? `**${o.label}**` : o.label)).join(' / ')}`;
    case 'details': return a.rows.map((r) => `${r.label}: ${r.was === undefined ? '' : `was ${r.was}, `}now ${r.now}`).join('; ');
    case 'pill':
    case 'value':
    case 'words': return a.text;
    case 'chips': return a.chips.map((c) => c.text).join(', ');
    case 'ask': return '';
  }
}
const acts = (all: readonly Act[] = []): string => all.map(actText).filter(Boolean).map((x) => ` (${x})`).join('');
const cell = (c: Cell): string => `${c.href ? `[${c.text}](${c.href})` : c.text}${c.small ? `, ${c.small}` : ''}${acts(c.acts)}`.replace(/\|/g, '/');

/** A node: what it uses, each box on it, and the room left. */
const rackText = (r: Rack): string[] => ['', `### ${r.title}${r.pill ? ` (${r.pill.text})` : ''}`, '', [r.ghost?.lead, ...r.gauges.map((g) => `${g.label}: ${g.says}.`), `${r.heads.join('; ')}.`, r.strong, r.says].filter(Boolean).join(' '), ...r.bricks.map((b) => `- ${b.tip}`)];

function partText(p: Part): string[] {
  switch (p.kind) {
    case 'row': return [`- ${p.href ? `[${p.title}](${p.href})` : p.title}${p.says ? `: ${p.says}` : ''}${acts(p.acts)}`];
    case 'wave': return [`- ${p.title}: ${p.says}${acts(p.acts)}`];
    case 'bar': return [`- ${p.label}: ${p.says}`];
    case 'days': return [p.says, ...p.days.map((d) => `- ${d.label}: ${d.says}`), ...(p.mark ? [`${p.mark.says}, on ${p.days[p.mark.at]?.label ?? 'the first day shown'}`] : [])];
    case 'stack': return [p.says, ...p.bars.map((b) => `- ${b.label}: ${p.names.map((n, i) => `${n} ${b.values[i] ?? 0}`).join('; ')}`)];
    case 'strip': return [`- ${p.label}: ${p.says}${p.days.some((d) => d.tone === 'bad' || d.tone === 'warn') ? ` (${p.days.filter((d) => d.tone === 'bad' || d.tone === 'warn').map((d) => d.says).join('; ')})` : ''}`];
    case 'strip-legend': return [];
    case 'table': return ['', `| ${p.head.map((h) => h.text || ' ').join(' | ')} |`, `|${p.head.map(() => '---').join('|')}|`, ...p.rows.map((r) => `| ${r.map(cell).join(' | ')} |`), ''];
    case 'meter': return [`- ${p.parts.map((x) => `${x.name} ${Math.round(x.pct)}%`).join(', ')}${p.says ? `. ${p.says}` : ''}`];
    case 'words': return [p.text];
    case 'racks': return p.racks.flatMap(rackText);
    case 'boxes': return ['', '| Who | Node | Running for | Agent memory | Highest so far | CPU |', '|---|---|---|---|---|---|', ...p.rows.map((r) => `| ${[`${r.who}, ${r.what}${r.item ? `: [${r.item.text}](${r.item.href})` : ''}`, r.node, r.ran, `${r.memory.says}${r.pill ? ` (${r.pill.text})` : ''}`, r.top, `${r.cpu}${r.cpuSays ? ` (${r.cpuSays})` : ''}`].map((x) => x.replace(/\|/g, '/')).join(' | ')} |`), ''];
    case 'room-day': return [...(p.most ? [p.most.says] : []), ...p.steps.map((s) => `- ${s.says}${s.mark ? ` ${s.mark}.` : ''}`)];
    case 'plan': return planText(p.facts);
    case 'computers': return p.computers.map((c) => `- ${c.name}: ${c.who} ${[...c.gauges.map((g) => `${g.label} ${g.says}`), ...(c.pill ? [c.pill.text] : []), ...(c.says ? [c.says.replace(/\.$/, '')] : []), c.heard].join('. ')}.`);
  }
}

const sectionText = (s: Section): string[] => ['', `## ${s.title || 'More'}`, '', ...(s.says ? [s.says, ''] : []), ...(s.acts?.length ? [acts(s.acts).trim(), ''] : []), ...s.parts.flatMap(partText)];

function blockText(b: Block): string[] {
  switch (b.kind) {
    case 'section': return sectionText(b);
    case 'pair': return b.parts.flatMap(sectionText);
    case 'stats': return ['', ...b.stats.map((s) => `- ${s.label}: ${s.value}. ${s.says}`)];
    case 'cards': return ['', ...b.cards.map((c) => `- [${c.title}](${c.href}): ${c.says}${c.when ? ` ${c.when}` : ''}${c.pill ? ` (${c.pill.text})` : ''}`)];
    case 'person': return ['', `${b.name}: ${b.says}${b.pill ? ` (${b.pill.text})` : ''}`];
    case 'find': return ['', `One person is at ${CONSOLE_ADDRESS}/help/<their id>.`];
    case 'orgcard': return ['', `Version ${b.version}. ${b.card.title}, as answered:`, '', '```json', JSON.stringify(b.answers, null, 2), '```'];
    case 'back': return [];
    case 'note': return ['', b.text];
  }
}

export const consoleText = (m: ConsolePage): string => `${[`# ${m.title}`, ...(m.says ? ['', m.says] : []), ...(acts(m.acts) ? [acts(m.acts).trim()] : []), ...m.blocks.flatMap(blockText)].join('\n').replace(/\n{3,}/g, '\n\n')}\n`;

/** One page of the section at `admin/sprout/<page>`. */
export async function consoleThing(ctx: AppContext, p: Principal, address: string): Promise<{ address: string; version: string; text: string }> {
  requireRoom(p, 'sprout', 'read');
  const [path = '', ...more] = address.slice(CONSOLE_ADDRESS.length).replace(/^\//, '').split('?');
  if (more.length) throw notFound('an address with a question mark; name the page alone');
  if (!path) return { ...(await hubThing(ctx, p)), address };
  const text = consoleText((await consolePage(await at(ctx, p), path)).page);
  return { address, version: (await sha256(text)).slice(0, 16), text };
}

export function consoleOutline(p: Principal): string[] {
  requireRoom(p, 'sprout', 'read');
  return [
    `hub  how Sprout is doing here is in the Control room: who uses it, what it costs, what fails, and what waits on an admin`,
    ...SPROUT_NAV.flatMap(([group, pages]) => pages.map(([id, label, says]) => `${CONSOLE_ADDRESS}/${id}  ${group}: ${label}. ${says}`)),
    `${CONSOLE_ADDRESS}/service/running  what runs on each node now: who is in each box, what it uses and keeps, the room left, and people's own computers`,
    `${CONSOLE_ADDRESS}/service/plan  how many servers a number of people need, which size, and what they cost a month`,
    `${CONSOLE_ADDRESS}/failures/<id>  one problem up close`,
  ];
}
