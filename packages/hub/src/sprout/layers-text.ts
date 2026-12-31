/**
 * Sprout's instruction layers as text (VAN-5002), read and changed with the
 * five verbs like every other thing:
 *
 * - `instructions`: the estate's layer. Anyone reads it; an admin writes it.
 *   A saved version is live at once.
 * - `instructions/persona/<name>`: a persona's layer (VAN-5046). Anyone
 *   reads it; an admin writes it, live at once. Its header also gives the
 *   name Sprout goes by under it (`called`), kept with each version of the
 *   text, and says whether it is on and which teams it is open to, which
 *   change no text.
 * - `instructions/domain/<name>`: a layer the estate's shed hands out with
 *   tools (ORC-0080 point 7): a division's, a department's, a team's, or a
 *   role's. An entry of the shed names it, and says who holds it and what
 *   it sits under. Anyone reads the text; an admin writes it, live at once.
 * - `instructions/<workspace>`: a space's or an area's layer. Its readers
 *   read it; its owner and admins write it, and it is live as it is saved.
 * - `instructions/@me`: what a session of the caller's is told, each part
 *   under the layer it came from. Read only: the person's own layer is
 *   their `sprout.instructions` preference, set on their settings page.
 * - `instructions/@me/cards`, `instructions/@me/cards/<card>`: the
 *   caller's Sprout cards (cards/text.ts, VAN-5096).
 *
 * - `instructions/@org/cards`, `instructions/@org/cards/<card>`: the
 *   organization's own cards (cards/org-save.ts), kept with the estate's
 *   layer: a session reads them before its words.
 *
 * A write takes the layer's text, with or without the header a read gives;
 * `restore: <n>` in the header goes back to version n in one act.
 */
import { parse, stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isWorkspaceOwner, type AccessibleWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { sha256 } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { ORG_CARDS_AT, orgCardsThing, saveEstate, writeOrgCards } from '../cards/org-save.ts';
import { cardsThing, writeCards } from '../cards/text.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import type { ChangeResult } from '../text/change.ts';
import { BUILDER_NAME, buildersHere, declaredBuilders, namedBuilders } from './named-builders.ts';
import { sproutKernel } from './instructions.ts';
import { domainLayer, ESTATE, layerVersion, layerVersions, liveDomains, livePersonas, overLayer, personaLayer, saveLayer, workspaceLayer, type LayerKey, type LayerRow } from './layers.ts';
import { PERSONA_CALLED, SPROUT_NAME } from './contract.ts';
import { personStack, type StackPart } from './stack.ts';
import { keepPersona, persona as personaRow, personas, PERSONA_NAME, type PersonaRow } from './personas.ts';
import { sproutSettings } from './settings.ts';
import { can, overrides } from '../roles.ts';

/** A handed layer's name: lowercase words joined by hyphens, as a pack's name is. */
const DOMAIN_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The address of the estate's layer; a workspace's is under it. */
export const INSTRUCTIONS = 'instructions';
/** The caller's own composed instructions. */
export const MINE = '@me';
/** Under the estate's address, where the personas are. */
export const PERSONA = 'persona';
/** Under the estate's address, where the domains are. */
export const DOMAIN = 'domain';

export const instructionsAddress = (workspace: string | undefined): string => (workspace ? `${INSTRUCTIONS}/${workspace}` : INSTRUCTIONS);
export const personaAddress = (name: string): string => `${INSTRUCTIONS}/${PERSONA}/${name}`;
export const domainAddress = (name: string): string => `${INSTRUCTIONS}/${DOMAIN}/${name}`;

/** What an address under `instructions` names. */
type Target = { readonly kind: 'estate' } | { readonly kind: 'mine' } | { readonly kind: 'cards'; readonly card: string | undefined } | { readonly kind: 'org-cards'; readonly card: string | undefined } | { readonly kind: 'persona'; readonly name: string } | { readonly kind: 'domain'; readonly name: string } | { readonly kind: 'workspace'; readonly slug: string };

type LayerTarget = Exclude<Target, { kind: 'mine' | 'cards' | 'org-cards' }>;

function targetOf(rest: string | undefined): Target {
  if (!rest) return { kind: 'estate' };
  if (rest === MINE) return { kind: 'mine' };
  if (rest === `${MINE}/cards` || rest.startsWith(`${MINE}/cards/`)) return { kind: 'cards', card: rest.slice(`${MINE}/cards/`.length) || undefined };
  if (rest === '@org/cards' || rest.startsWith('@org/cards/')) return { kind: 'org-cards', card: rest.slice('@org/cards/'.length) || undefined };
  if (rest.startsWith(`${PERSONA}/`)) {
    const name = rest.slice(PERSONA.length + 1);
    if (!PERSONA_NAME.test(name)) throw badRequest(`${personaAddress(name)}: a persona's name is lowercase words joined by hyphens, such as engineer`);
    return { kind: 'persona', name };
  }
  if (rest.startsWith(`${DOMAIN}/`)) {
    const name = rest.slice(DOMAIN.length + 1);
    if (!DOMAIN_NAME.test(name)) throw badRequest(`${domainAddress(name)}: a domain's name is lowercase words joined by hyphens, as an entry of the shed names its layer, such as engineering`);
    return { kind: 'domain', name };
  }
  return { kind: 'workspace', slug: rest };
}

const when = (d: Date | null): string => (d ? d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '');

/** One version in a line: its number, state, and who wrote it when. */
function versionLine(r: LayerRow): string {
  return `${r.version}: ${r.state}${r.called ? `, called ${r.called}` : ''}, by ${r.author ?? 'the hub'}, ${when(r.created_at)}`;
}

async function layerOf(ctx: AppContext, p: Principal, workspace: string, role: 'viewer' | 'author'): Promise<AccessibleWorkspace> {
  const ws = await workspaceAt(ctx, p, workspace, role);
  if (ws.kind === 'personal') throw badRequest(`${workspace} is a personal space; its owner's own layer is their sprout.instructions preference`);
  return ws;
}

/** The team workspaces of the organization, by id and by slug. */
async function orgTeams(ctx: AppContext, orgId: string): Promise<{ id: string; slug: string }[]> {
  return ctx.db.query<{ id: string; slug: string }>("select id, slug from workspaces where org_id = $1 and kind = 'team' and disabled_at is null order by slug", [orgId]);
}

/** A persona's state in a line, for the estate's header. */
function personaLine(r: PersonaRow, slugs: ReadonlyMap<string, string>, live: { version: number; called: string } | undefined, orgDefault: string): string {
  const open = r.teams.length ? `open to ${r.teams.map((t) => slugs.get(t) ?? t).join(', ')}` : 'open to everyone';
  return `${r.name}: ${r.active ? 'on' : 'off'}, ${open}, ${live ? `live version ${live.version}` : 'no text yet'}${live?.called ? `, goes by ${live.called}` : ''}${r.name === orgDefault ? ", the organization's default" : ''}`;
}

/** The key of the layer a target names; ws is the workspace it names, when it names one. */
function keyFor(t: LayerTarget, ws: AccessibleWorkspace | undefined): LayerKey {
  if (ws) return workspaceLayer(ws.id);
  return t.kind === 'persona' ? personaLayer(t.name) : t.kind === 'domain' ? domainLayer(t.name) : ESTATE;
}

/** The address of the layer a target names. */
function addressFor(t: LayerTarget, ws: AccessibleWorkspace | undefined): string {
  if (ws) return instructionsAddress(ws.slug);
  return t.kind === 'persona' ? personaAddress(t.name) : t.kind === 'domain' ? domainAddress(t.name) : INSTRUCTIONS;
}

/** One layer as text: a header that says its version, its state, and its history, then its live text. */
async function layerThing(ctx: AppContext, p: Principal, t: LayerTarget): Promise<{ address: string; version: string; text: string }> {
  const ws = t.kind === 'workspace' ? await layerOf(ctx, p, t.slug, 'viewer') : undefined;
  const row = t.kind === 'persona' ? await personaRow(ctx.db, p.orgId, t.name) : undefined;
  if (t.kind === 'persona' && !row) throw notFound(`${personaAddress(t.name)}: no persona ${t.name}; an admin makes it by writing it`);
  const rows = await layerVersions(ctx.db, p.orgId, keyFor(t, ws), 20);
  const live = rows.find((r) => r.state === 'live');
  const address = addressFor(t, ws);
  const teams = t.kind === 'workspace' ? [] : await orgTeams(ctx, p.orgId);
  const slugs = new Map(teams.map((w) => [w.id, w.slug]));
  const settings = t.kind === 'workspace' ? undefined : await sproutSettings(ctx.db, p.orgId);
  const persona = row
    ? {
        on: row.active,
        teams: row.teams.map((id) => slugs.get(id) ?? id),
        called: live?.called || SPROUT_NAME,
        default: row.name === settings?.persona ? "yes: a conversation follows it when its person picked none and keeps no default of their own; name another at sprout, persona:" : 'no; name it at sprout, persona:',
      }
    : {};
  const all = t.kind === 'estate' ? await personas(ctx.db, p.orgId) : [];
  const lives = t.kind === 'estate' ? await livePersonas(ctx.db, p.orgId) : new Map<string, { version: number; called: string }>();
  const domains = t.kind === 'estate' ? await liveDomains(ctx.db, p.orgId) : new Map<string, { version: number }>();
  const here = ws ? namedBuilders(ws.settings) : undefined;
  const at = ws ? await buildersHere(ctx, ws.org_id, ws.id) : undefined;
  const header = {
    layer: ws ? `space ${ws.slug}` : row ? `persona ${row.name}` : t.kind === 'domain' ? `domain ${t.name}` : 'estate',
    ...persona,
    ...(t.kind === 'domain' ? { reaches: 'everyone the estate\'s shed hands it to, with the tools of the entry that names it (layer), and of every entry under that one' } : {}),
    ...(ws ? { builder: here?.builder ?? null, builders: here?.builders ?? [], ...(at?.default ? { 'a start takes': `${at.default.name}, ${at.from === ws.slug ? 'named here' : `from ${at.from}`}` } : {}) } : {}),
    live: live ? `version ${live.version}` : row || t.kind === 'domain' ? 'none; it says nothing, and the layers above hold alone' : 'none, the kernel alone',
    writes: ws
      ? "this space's owner, or an admin; live as it is saved. builder (the one a start here takes; null is the nearest above it) and builders (the others it may pick), by the names the estate's shed declares, change no text"
      : row
        ? "an admin; live as it is saved. called is the name Sprout goes by in a conversation on it, kept with each version of the text (Sprout is no other name). on and teams (team spaces by slug; none is everyone) change no text"
        : "an admin; live as it is saved",
    'going back': 'write restore: <version> in this header, and nothing below it',
    ...(t.kind === 'estate'
      ? {
          cards: `the organization's cards, read before these words: ${ORG_CARDS_AT}`,
          personas: all.map((r) => personaLine(r, slugs, lives.get(r.name), settings!.persona)),
          'a persona': `read and write ${personaAddress('<name>')}; writing a new name makes it`,
          'domain layers': [...domains].map(([name, d]) => `${name}: live version ${d.version}`),
          'a domain': `read and write ${domainAddress('<name>')}, by the name an entry of the estate's shed gives it (layer); writing a new name makes it`,
        }
      : {}),
    ...(rows.length ? { versions: rows.map(versionLine) } : {}),
  };
  const text = `---\n${stringify(header, { lineWidth: 0 })}---\n${live?.text ?? ''}\n`;
  return { address, version: (await sha256(text)).slice(0, 16), text };
}

/** Where a part of the caller's own stack is set, as its heading says. */
function partTitle({ layer, name }: StackPart): string {
  switch (layer) {
    case 'estate':
      return `Organization: set by its admins, at ${INSTRUCTIONS}`;
    case 'persona':
      return `Persona ${name}: set by its admins, at ${personaAddress(name)}`;
    case 'domain':
      return `${name}: handed to you with your tools, at ${domainAddress(name)}`;
    case 'space':
    case 'area':
      return `${layer === 'area' ? 'Area' : 'Space'} ${name}: set by its owners, at ${instructionsAddress(name)}`;
    case 'role':
      return 'What the conversation is for';
    case 'person':
      return name === 'facts' ? 'Your facts: the person.facts preference, on the About me card' : name === 'cards' ? `You: your Sprout cards, at ${instructionsAddress(MINE)}/cards` : 'You: your own, the sprout.instructions preference on your settings page';
  }
}

/** What a session of the caller's is told in no space, each part under the layer it came from. */
async function mineThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const [who, stack] = await Promise.all([maybe<{ name: string; email: string | null }>(ctx.db, 'select coalesce(display_name, subject) as name, email from users where id = $1', [p.userId]), personStack(ctx, p)]);
  const kernel = sproutKernel({ name: who?.name ?? 'a person', email: who?.email ?? undefined, admin: overrides(p), called: stack.called });
  const persona = stack.parts.find((x) => x.layer === 'persona')?.name;
  const follows = persona ? `A new conversation of yours follows the ${persona} persona${stack.called ? `, and Sprout goes by ${stack.called} in it` : ''}; pick another in a conversation, or set your default (the sprout.persona preference) on your settings page.` : 'No persona says anything to you, so the other layers hold alone.';
  const missing = stack.missing.length ? [`The shed hands you ${stack.missing.join(', ')}, which ${stack.missing.length === 1 ? 'says' : 'say'} nothing yet: an admin writes ${stack.missing.map(domainAddress).join(', ')}.`, ''] : [];
  const parts = [{ title: "Kernel: Vantage's own, in its code", text: kernel }, ...stack.parts.map((x) => ({ title: partTitle(x), text: x.text }))];
  const text = ['# What Sprout is told when a conversation of yours opens', '', "Each part names the layer it came from, broadest first. Each narrows or adds within the ones before it and never undoes them. Work in a space also reads that space's own layer, then its area's, after the ones handed to you and before your own.", '', follows, '', ...missing, ...parts.flatMap((x) => [`## ${x.title}`, '', x.text, ''])].join('\n');
  return { address: instructionsAddress(MINE), version: (await sha256(text)).slice(0, 16), text };
}

export async function instructionsThing(ctx: AppContext, p: Principal, rest: string | undefined): Promise<{ address: string; version: string; text: string }> {
  const t = targetOf(rest);
  return t.kind === 'mine' ? mineThing(ctx, p) : t.kind === 'cards' ? cardsThing(ctx, p, t.card) : t.kind === 'org-cards' ? orgCardsThing(ctx, p, t.card) : layerThing(ctx, p, t);
}

/** What a write gives: its body, the version its header asks to go back to, the name a persona gives Sprout (empty is Sprout's own), and a persona's state its header sets. */
export interface LayerWrite {
  readonly body: string;
  readonly restore?: number;
  readonly called?: string;
  readonly on?: boolean;
  readonly teams?: readonly string[];
  /** The builder a start in the space takes with no pick; null is the nearest one above it. */
  readonly builder?: string | null;
  /** The others a start there may pick. */
  readonly builders?: readonly string[];
}

/** The name a header gives Sprout, held to what a name may be; Sprout's own, or none, is kept as empty. */
function calledOf(v: unknown): string {
  const name = v === null || v === undefined ? '' : String(v).trim().replace(/ +/g, ' ');
  if (!name || name === SPROUT_NAME) return '';
  if (!PERSONA_CALLED.test(name)) throw badRequest("called is the name Sprout goes by under this persona: up to 40 letters, digits, spaces, dots, hyphens, and apostrophes, such as called: Juniper. Sprout, or nothing, is no other name");
  return name;
}

/** The body a write gives, and what its header asks. */
export function layerBody(text: string): LayerWrite {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { body: text.trim() };
  let head: unknown;
  try {
    head = parse(m[1]!);
  } catch (err) {
    throw badRequest(`the header does not read as YAML: ${(err as Error).message}`);
  }
  const h = head && typeof head === 'object' ? (head as Record<string, unknown>) : {};
  const restore = 'restore' in h ? Number(h.restore) : undefined;
  if (restore !== undefined && !(Number.isInteger(restore) && restore > 0)) throw badRequest('restore names a version by its number: restore: 3');
  if ('on' in h && typeof h.on !== 'boolean') throw badRequest('on is true or false');
  const teams = 'teams' in h ? (h.teams ?? []) : undefined;
  if (teams !== undefined && !(Array.isArray(teams) && teams.every((x) => typeof x === 'string'))) throw badRequest('teams lists team spaces by slug: teams: [shop]');
  const called = 'called' in h ? calledOf(h.called) : undefined;
  if ('domains' in h) throw badRequest("a space names no domains: the estate's shed says who reads each layer, the same in every space. Take domains: out");
  const builder = 'builder' in h ? (h.builder ?? null) : undefined;
  if (typeof builder === 'string' ? !BUILDER_NAME.test(builder) : builder !== undefined && builder !== null) throw badRequest('builder is the name of one the estate\'s shed declares: builder: platform-builder; null for the nearest one above the space');
  const builders = 'builders' in h ? (h.builders ?? []) : undefined;
  if (builders !== undefined && !(Array.isArray(builders) && builders.every((x) => typeof x === 'string' && BUILDER_NAME.test(x)))) throw badRequest('builders lists the others a start here may pick, by name: builders: [docs-builder]');
  return {
    body: text.slice(m[0].length).trim(),
    ...(restore !== undefined ? { restore } : {}),
    ...(called !== undefined ? { called } : {}),
    ...(typeof h.on === 'boolean' ? { on: h.on } : {}),
    ...(teams !== undefined ? { teams: teams as string[] } : {}),
    ...(builder !== undefined ? { builder: builder as string | null } : {}),
    ...(builders !== undefined ? { builders: [...new Set(builders as string[])] } : {}),
  };
}

/** Makes a persona, or sets whether it is on and which teams it is open to; answers what changed, for the message. */
async function writePersonaState(ctx: AppContext, p: Principal, name: string, w: LayerWrite): Promise<string | undefined> {
  const was = await personaRow(ctx.db, p.orgId, name);
  let teams = was?.teams ?? [];
  if (w.teams) {
    const all = await orgTeams(ctx, p.orgId);
    teams = w.teams.map((slug) => {
      const ws = all.find((t) => t.slug === slug);
      if (!ws) throw badRequest(`teams: ${slug} is not a team space`);
      return ws.id;
    });
  }
  const next: PersonaRow = { name, active: w.on ?? was?.active ?? true, teams: [...new Set(teams)].sort() };
  if (was && was.active === next.active && [...was.teams].sort().join() === next.teams.join()) return undefined;
  await keepPersona(ctx.db, p.orgId, next);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.persona.set', surface: p.surface, target: `persona:${name}`, details: { before: was ?? null, after: next } });
  if (!was) return `made the persona ${name}`;
  return `${name} is ${next.active ? 'on' : 'off'} and open to ${next.teams.length ? `${next.teams.length} team${next.teams.length === 1 ? '' : 's'}` : 'everyone'}`;
}

/** Whether they change the instructions and the builders of a place they may write in: a space's owner, and for an area of one, its steward and its space's owner. */
export async function setsLayer(ctx: Pick<AppContext, 'db'>, p: Principal, ws: AccessibleWorkspace): Promise<boolean> {
  if (isWorkspaceOwner(p, ws) || (ws.area_of !== null && ws.steward_user_id === p.userId)) return true;
  const space = ws.area_of ? await workspaceById(ctx.db, ws.area_of) : undefined;
  return space !== undefined && isWorkspaceOwner(p, space);
}

/** Sets the builder a start in a space takes, and the others it may pick; answers what changed, for the message. Each is one the shed declares, or one the space names already. */
async function writeSpaceBuilders(ctx: AppContext, p: Principal, ws: AccessibleWorkspace, w: LayerWrite): Promise<string | undefined> {
  if (w.builder === undefined && w.builders === undefined) return undefined;
  const was = namedBuilders(ws.settings);
  const builder = w.builder === undefined ? was.builder : (w.builder ?? undefined);
  const builders = [...(w.builders ?? was.builders)];
  if (builder === was.builder && builders.join() === was.builders.join()) return undefined;
  const declared = new Set((await declaredBuilders(ctx, p.orgId)).map((b) => b.name));
  const unknown = [builder, ...builders].filter((n): n is string => n !== undefined && !declared.has(n) && n !== was.builder && !was.builders.includes(n));
  if (unknown.length) throw badRequest(`${unknown.join(', ')}: no builder of that name in the estate's shed; it declares ${[...declared].join(', ') || 'none'}`);
  await ctx.db.query("update workspaces set settings = jsonb_strip_nulls((settings - 'builder' - 'builders') || $2::jsonb) where id = $1", [ws.id, JSON.stringify({ builder: builder ?? null, builders: builders.length ? builders : null })]);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.builders.set', surface: p.surface, target: `workspace:${ws.id}`, details: { before: was, after: { ...(builder ? { builder } : {}), builders } } });
  return `work in ${ws.slug} is built by ${builder ?? 'the nearest builder above it'}${builders.length ? `, or ${builders.join(', ')} where a start picks it` : ''}`;
}

/** Saves a new version of a layer, or goes back to an old one; a persona's header also sets whether it is on and its teams. */
export async function writeInstructions(ctx: AppContext, p: Principal, rest: string | undefined, text: string): Promise<ChangeResult> {
  const t = targetOf(rest);
  if (t.kind === 'cards') return writeCards(ctx, p, t.card, text);
  if (t.kind === 'org-cards') return writeOrgCards(ctx, p, t.card, text);
  if (t.kind === 'mine') throw badRequest(`${instructionsAddress(MINE)} is read only; your own layer is your sprout.instructions preference, which only you set, signed in, on your settings page`);
  const ws = t.kind === 'workspace' ? await layerOf(ctx, p, t.slug, 'author') : undefined;
  if (ws ? !(await setsLayer(ctx, p, ws)) : !can(p, 'sprout', 'act')) throw forbidden(ws ? `only ${ws.area_of ? `${ws.slug}'s steward, its space's owner,` : `${ws.slug}'s owner`} or an admin changes its instructions` : t.kind === 'persona' ? "only an admin changes Sprout's personas" : t.kind === 'domain' ? "only an admin changes a domain's instructions" : "only an admin changes the estate's instructions");
  const address = addressFor(t, ws);
  const key = keyFor(t, ws);
  const w = layerBody(text);
  const { restore } = w;
  if ((w.builder !== undefined || w.builders !== undefined) && !ws) throw badRequest(`${address}: only a space or an area names its builders`);
  if (w.called !== undefined && t.kind !== 'persona') throw badRequest(`${address}: only a persona gives Sprout a name (called)`);
  const state = t.kind === 'persona' ? await writePersonaState(ctx, p, t.name, w) : ws ? await writeSpaceBuilders(ctx, p, ws, w) : undefined;
  let next = w.body;
  let old: LayerRow | undefined;
  let called = w.called;
  if (restore !== undefined) {
    old = await layerVersion(ctx.db, p.orgId, key, restore);
    if (!old) throw badRequest(`${address} has no version ${restore}; read ${address} for its versions`);
    next = old.text;
    called = old.called;
  }
  if (t.kind === 'estate') {
    // Its cards are part of the version: words alone keep them, and going back takes the old version's.
    const kept = await saveEstate(ctx, p, { text: next, ...(old ? { whole: old.cards } : {}) });
    return { address, status: kept.same ? 'unchanged' : 'saved', version: String(kept.version), message: kept.same ? `${address} already says that; version ${kept.version} is live` : `saved ${address} as version ${kept.version}${restore !== undefined ? `, the text of version ${restore}` : ''}; it is live, and every Sprout conversation that opens from now on follows it` };
  }
  const over = overLayer(next.length);
  if (over) throw badRequest(over);
  // A header sent by itself sets what it names, and leaves the words as they are.
  if (state && !next && restore === undefined && called === undefined) {
    const live = (await layerVersions(ctx.db, p.orgId, key, 1)).find((r) => r.state === 'live');
    return { address, status: 'saved', version: String(live?.version ?? 0), message: `${state}; its text is unchanged` };
  }
  const saved = await saveLayer(ctx.db, p.orgId, key, next, p.userId, { called });
  if (saved.same) return { address, status: state ? 'saved' : 'unchanged', version: String(saved.version), message: state ? `${state}; its text is unchanged, version ${saved.version}` : `${address} already says that; version ${saved.version} is live` };
  const target = ws ? `workspace:${ws.id}` : t.kind === 'persona' ? `persona:${t.name}` : t.kind === 'domain' ? `domain:${t.name}` : 'estate';
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.instructions.save', surface: p.surface, target, details: { before: saved.version > 1 ? saved.version - 1 : null, version: saved.version, ...(called !== undefined ? { called: called || SPROUT_NAME } : {}), ...(restore !== undefined ? { restore } : {}) } });
  const said = `saved ${address} as version ${saved.version}${restore !== undefined ? `, the text of version ${restore}` : ''}; it is live, and every Sprout conversation that opens from now on follows it`;
  return { address, status: 'saved', version: String(saved.version), message: state ? `${state}; ${said}` : said };
}
