/**
 * A scope's standard as text at `standard/<scope>`: a header with its
 * edition and manifest, then one section per area with a line each, then
 * the packs, the procedure pages, and what changed. `standard/<scope>@<n>`
 * is edition n. It is read with the five verbs like every other thing
 * (VAN-5002) and is never written: change a record's position instead.
 * The estate's settings are text at `standard`.
 */
import { parse, stringify } from 'yaml';
import { sha256 } from '../crypto.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, HttpError } from '../http.ts';
import { lineage, listScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { fieldTitle, resolveProfile, type ProfileField } from '../scopes/profile.ts';
import type { Change, DomainPin, Edition, PackPin, StandardLine } from './model.ts';
import { BOTH, ESTATE, scopeKey, scopeName, splitBinding } from './model.ts';
import { editionOf } from './repo.ts';
import { StandardSettingSchema, standardSetting, type StandardSetting } from './setting.ts';
import { dayOf } from '../day.ts';
import { editionWithheld, readableEdition, standardReader, WITHHELD } from './access.ts';
import { standardNow } from '../scopes/now.ts';

/** The address of the estate's settings and the root of every scope's standard. */
export const STANDARD = 'standard';

const day = (d: Date | null): string | undefined => (d ? dayOf(d) : undefined);

/** Why a line is at the scope it belongs to: the topic that scope handed its workspace, or a topic it names but its workspace does not hold (VAN-3075). */
function topicText(l: StandardLine): string {
  if (l.topic !== undefined) return `, by topic ${l.topic}, handed by ${scopeName(l.from)} to ${l.workspace}`;
  if (l.position.topic !== undefined) return `; names topic ${l.position.topic}, which ${l.workspace} holds nowhere, so it stays on ${scopeName(l.from)}`;
  return '';
}

/** How a line reached the scope: its own, down the tree, or by a facet, and the topic that placed it. */
export function pathText(l: StandardLine): string {
  if (!l.path.length) return `own${topicText(l)}`;
  if (l.program !== undefined) return `through program ${l.program}${l.facet !== undefined ? `, by facet ${l.facet} from ${scopeName(l.from)}` : ''}${topicText(l)}`;
  const chain = l.path.map(scopeName).join(' < ');
  return `${l.facet !== undefined ? `by facet ${l.facet} from ${chain}` : `from ${chain}`}${topicText(l)}`;
}

export function lineText(l: StandardLine, bent = 0): string {
  const x = l.position;
  const extra = [
    x.reach.below ? '' : 'this scope only',
    x.reach.facets.length ? `facets ${x.reach.facets.join(', ')}` : '',
    x.reach.paths.length ? `paths ${x.reach.paths.join(', ')}` : '',
    x.enforced_by.length ? `enforced by ${x.enforced_by.join(', ')}` : '',
    x.checked_by.length ? `checked by ${x.checked_by.join(', ')}` : '',
  ].filter(Boolean);
  return `- ${x.binding} (${x.binds.join(', ')}${x.locked ? ', locked' : ''}): ${x.line} ${l.ref}, ${pathText(l)}${extra.length ? `; ${extra.join('; ')}` : ''}${l.held !== undefined ? `; held back by conflicts/${l.held}` : ''}${bent ? `; bent by ${bent} exception${bent === 1 ? '' : 's'}` : ''}`;
}

/** Who holds a domain and when it applies, in a sentence or two. */
export function domainText(d: DomainPin): string {
  const to = d.owner !== undefined ? `scope ${d.owner}` : `space ${d.workspace}`;
  return `Handed out by ${scopeName(d.scope)} to ${to}${d.steward ? `; steward ${d.steward}` : ''}. ${d.applies ? `It applies ${d.applies.replace(/[.\s]+$/, '')}.` : 'It says nothing yet of when it applies.'} Its lines bind everyone in the domain.`;
}

export function packText(p: PackPin): string {
  if (p.origin === 'source') return `- ${p.pack} brought by source ${p.source}, ${p.on ? 'on' : 'off'}, from ${scopeName(p.from)}`;
  const params = Object.entries(p.parameters);
  return `- ${p.pack} ${p.version} ${p.hash} ${p.origin}, ${p.on ? 'on' : 'off'}, from ${scopeName(p.from)}${params.length ? `; parameters ${params.map(([k, v]) => `${k} ${JSON.stringify(v)}`).join(', ')}` : ''}`;
}

export function changeText(c: Change): string {
  switch (c.what) {
    case 'line':
      return `- ${c.change} ${c.ref}: ${c.line}`;
    case 'pack':
      return `- ${c.change} pack ${c.pack} ${c.version}`;
    case 'page':
      return `- ${c.change} page ${c.page}`;
  }
}

/** The version a reader holds: the edition's number and the start of its hash. */
export const editionVersion = (e: Pick<Edition, 'version' | 'hash'> | undefined): string => (e ? `${e.version}:${e.hash.slice(7, 19)}` : 'none');

export interface ScopeHead {
  readonly name: string;
  readonly title: string;
  readonly kind: string;
  readonly steward?: string;
  /** The scope that owns it in the tree: its parent, or a workspace's owner in an owner and program binding. */
  readonly owner?: string;
  /** The program an owner and program binding serves. */
  readonly program?: string;
  /** The estate's profile fields (VAN-3017), nearest first: the scope's, or the owner's in a binding. */
  readonly profile?: readonly ProfileField[];
  /** The program's profile, in an owner and program binding. */
  readonly programProfile?: readonly ProfileField[];
}

/** One profile as sections under its heading: a field each, marked when it is inherited. */
function profileText(heading: string, profile: readonly ProfileField[] | undefined): string[] {
  if (!profile?.length) return [];
  return ['', `## ${heading}`, ...profile.flatMap((f) => ['', `### ${fieldTitle(f.field)}`, '', f.value, ...(f.from ? ['', `Inherited from ${f.from}.`] : [])])];
}

/** Who the standard belongs to, before the lines that bind it (VAN-5007): its owner, steward, and profile. */
const headOf = (head: ScopeHead): Record<string, string> => ({ ...(head.owner ? { owner: head.owner } : {}), ...(head.program ? { program: head.program } : {}) });

export function standardText(head: ScopeHead, e: Edition | undefined): string {
  const profile = [...profileText('Profile', head.profile), ...profileText('Program profile', head.programProfile)];
  if (!e) return `---\n${stringify({ standard: head.name, name: head.title, kind: head.kind, ...headOf(head), ...(head.steward ? { steward: head.steward } : {}), edition: 'none' }, { lineWidth: 0 })}---\n${profile.length ? `${profile.join('\n')}\n` : ''}\nNo line reaches ${head.name} yet. A line is the position of an accepted record (guide#standards).\n`;
  const b = e.body;
  const header = {
    standard: head.name,
    name: e.manifest.name,
    kind: e.manifest.kind,
    ...headOf(head),
    ...(e.manifest.steward ? { steward: e.manifest.steward } : {}),
    edition: e.version,
    hash: e.hash,
    ...(e.publishedAt ? { published: day(e.publishedAt) } : {}),
    ...(e.state !== 'published' ? { state: e.state } : {}),
    builds_on: e.manifest.builds_on.map((x) => `${x.scope}@${x.version}`),
    lines: b.lines.length,
    packs: b.packs.length,
    exceptions: b.exceptions.length,
    pages: b.pages.length,
    ...(b.conflicts?.length ? { conflicts: b.conflicts.length } : {}),
  };
  const out = [`---\n${stringify(header, { lineWidth: 0 })}---`, ...profile];
  const bent = (l: StandardLine): number => b.exceptions.filter((x) => x.line_record === l.record).length;
  // Domain lines first, by domain, with who holds it and when it applies; then the house lines by area (VAN-3092).
  for (const d of b.domains ?? []) out.push('', `## Domain ${d.topic}`, '', domainText(d), '', ...b.lines.filter((l) => l.topic === d.topic && l.from === d.scope).map((l) => lineText(l, bent(l))));
  const house = b.lines.filter((l) => l.topic === undefined);
  const areas = [...new Set(house.map((l) => l.area))];
  for (const area of areas) out.push('', `## ${area}`, '', ...house.filter((l) => l.area === area).map((l) => lineText(l, bent(l))));
  if (!b.lines.length) out.push('', 'No line reaches this scope.');
  if (b.packs.length) out.push('', '## Packs', '', ...b.packs.map(packText));
  if (b.pages.length) out.push('', '## Procedures', '', ...b.pages.map((p) => `- ${p.page} (${p.title}): ${p.cites.join(', ')}`));
  if (b.exceptions.length) out.push('', '## Exceptions', '', ...b.exceptions.map((x) => `- exceptions/${x.exception} (${x.id}): ${x.line} bends in ${x.scope}${x.records.length ? ` for ${x.records.join(', ')}` : ''}${x.things.length ? `, things ${x.things.join(', ')}` : ''}${x.rules?.length ? `, rules ${x.rules.join(', ')}` : ''}, until ${x.ends}; granted by ${x.granted_by}; safeguard: ${x.safeguard}`));
  if (b.conflicts?.length) out.push('', '## Conflicts', '', ...b.conflicts.map((c) => `- conflicts/${c.conflict}: ${c.lines.join(' and ')}; ${c.holds === BOTH ? 'both hold, and the work that marks either waits for the ruling' : `${c.holds} holds until the ruling`}`));
  if (e.changes.length) out.push('', `## Changes from edition ${e.version - 1}`, '', ...e.changes.map(changeText));
  if (e.problems.length) out.push('', '## Refused by the machine gate', '', ...e.problems.map((x) => `- ${x}`));
  return `${out.join('\n')}\n`;
}

/** `payments`, `payments@3`, or `estate`: the scope, and the edition when one is named. */
export function parseStandardName(text: string): { name: string; version?: number } {
  const m = /^(.+)@(\d+)$/.exec(text);
  return m ? { name: m[1]!, version: Number(m[2]) } : { name: text };
}

/** A scope's head as the tree has it now; the whole estate is always there. */
export async function scopeHead(ctx: AppContext, p: Principal, name: string): Promise<ScopeHead | undefined> {
  if (name === ESTATE) return { name, title: 'The whole estate', kind: ESTATE };
  const s = (await listScopes(ctx.db, p.orgId, (await scopeSetting(ctx.db, p.orgId)).source)).find((x) => x.id === name);
  return s ? { name, title: s.name, kind: s.kind, ...(s.steward ? { steward: s.steward } : {}), ...(s.parent ? { owner: s.parent } : {}) } : undefined;
}

/** The profile a standard opens with: the scope's, or an owner and program binding's owner and program, each as the tree has it now. */
async function withProfile(ctx: AppContext, p: Principal, head: ScopeHead): Promise<ScopeHead> {
  const fields = (await scopeSetting(ctx.db, p.orgId)).profile;
  const of = async (id: string): Promise<ProfileField[]> => resolveProfile(await lineage(ctx.db, p.orgId, id), fields);
  const pair = splitBinding(scopeKey(head.name));
  if (!pair) return head.name === ESTATE ? head : { ...head, profile: await of(head.name) };
  return { ...head, ...(pair.owner ? { owner: pair.owner, profile: await of(pair.owner) } : {}), program: pair.program, programProfile: await of(pair.program) };
}

/** One scope's standard as the reader may read it (VAN-3093), the newest edition or the one named: its text and the edition behind it. Every door that shows a standard calls this. */
export async function standardRead(ctx: AppContext, p: Principal, address: string): Promise<{ thing: { address: string; version: string; text: string }; edition: Edition | undefined }> {
  const { name, version } = parseStandardName(await standardNow(ctx.db, p.orgId, address));
  const whole = await editionOf(ctx.db, p.orgId, scopeKey(name), version);
  const found = (await scopeHead(ctx, p, name)) ?? (whole ? { name, title: whole.manifest.name, kind: whole.manifest.kind } : undefined);
  if (!found) throw new HttpError(404, `no scope ${name}; vantage_outline scopes lists them, and standard/estate is the whole estate`);
  if (version !== undefined && !whole) throw new HttpError(404, `${name} has no edition ${version}; vantage_outline ${STANDARD}/${name} lists its editions`);
  const r = await standardReader(ctx.db, p);
  const e = whole && readableEdition(r, whole);
  const text = standardText(await withProfile(ctx, p, found), e) + (whole && editionWithheld(r, whole) ? `\n${WITHHELD}\n` : '');
  return { thing: { address: `${STANDARD}/${version !== undefined ? address : name}`, version: editionVersion(whole), text }, edition: e };
}

/** The text and version of one scope's standard as the reader may read it. */
export const standardThing = async (ctx: AppContext, p: Principal, address: string): Promise<{ address: string; version: string; text: string }> => (await standardRead(ctx, p, address)).thing;

export function settingsText(s: StandardSetting): string {
  return stringify(s, { lineWidth: 0 });
}

export async function settingsThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const text = settingsText(await standardSetting(ctx.db, p.orgId));
  return { address: STANDARD, version: (await sha256(text)).slice(0, 16), text };
}

export function parseSettingsText(text: string): StandardSetting {
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`the standard's settings are not YAML: ${(err as Error).message}`);
  }
  const r = StandardSettingSchema.safeParse(raw);
  if (!r.success) throw badRequest(`the standard's settings do not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'text'}: ${i.message}`).join('; ')}`);
  return r.data;
}
