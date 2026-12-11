/**
 * Sprout's instruction layers as text (VAN-5002), read and changed with the
 * five verbs like every other thing:
 *
 * - `instructions`: the estate's layer. Anyone reads it; an admin writes it.
 *   A new version waits for Sprout's evals and goes live when they pass.
 * - `instructions/persona/<name>`: a persona's layer (VAN-5046). Anyone
 *   reads it; an admin writes it, its text checked as the estate's is. Its
 *   header also says whether it is on and which teams it is open to, which
 *   change no text and run no check.
 * - `instructions/<workspace>`: a workspace's layer. Its readers read it;
 *   its owner and admins write it, and it is live as it is saved.
 * - `instructions/@me`: what a session of the caller's is told, each part
 *   under the layer it came from. Read only: the person's own layer is
 *   their `sprout.instructions` preference, set on their settings page.
 *
 * A write takes the layer's text, with or without the header a read gives;
 * `restore: <n>` in the header goes back to version n in one act.
 */
import { parse, stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isWorkspaceOwner, memberWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { audit } from '../audit.ts';
import { sha256 } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { readPrefs } from '../prefs/repo.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import type { ChangeResult } from '../text/change.ts';
import { sproutLayers, type Layers } from './instructions.ts';
import { checkSaid, ESTATE, LAYER_MAX, layerVersion, layerVersions, liveLayers, livePersonaVersions, personaLayer, saveLayer, workspaceLayer, type LayerKey, type LayerRow } from './layers.ts';
import { followedPersona } from './persona-follow.ts';
import { keepPersona, persona as personaRow, personas, PERSONA_NAME, type PersonaRow } from './personas.ts';
import { sproutSettings } from './settings.ts';
import { overrides } from '../roles.ts';

/** The address of the estate's layer; a workspace's is under it. */
export const INSTRUCTIONS = 'instructions';
/** The caller's own composed instructions. */
export const MINE = '@me';
/** Under the estate's address, where the personas are. */
export const PERSONA = 'persona';

export const instructionsAddress = (workspace: string | undefined): string => (workspace ? `${INSTRUCTIONS}/${workspace}` : INSTRUCTIONS);
export const personaAddress = (name: string): string => `${INSTRUCTIONS}/${PERSONA}/${name}`;

/** What an address under `instructions` names. */
type Target = { readonly kind: 'estate' } | { readonly kind: 'mine' } | { readonly kind: 'persona'; readonly name: string } | { readonly kind: 'workspace'; readonly slug: string };

function targetOf(rest: string | undefined): Target {
  if (!rest) return { kind: 'estate' };
  if (rest === MINE) return { kind: 'mine' };
  if (rest.startsWith(`${PERSONA}/`)) {
    const name = rest.slice(PERSONA.length + 1);
    if (!PERSONA_NAME.test(name)) throw badRequest(`${personaAddress(name)}: a persona's name is lowercase words joined by hyphens, such as engineer`);
    return { kind: 'persona', name };
  }
  return { kind: 'workspace', slug: rest };
}

/** The team workspaces a person belongs to. */
async function teamsOf(ctx: AppContext, p: Principal): Promise<AccessibleWorkspace[]> {
  return (await memberWorkspaces(ctx.db, p)).filter((w) => w.kind !== 'personal');
}

/**
 * The layers of the estate, the persona, and the team workspaces a person
 * belongs to, as a session of theirs opens. `pick` is the persona the
 * conversation follows, when it names one.
 */
export async function sessionLayers(ctx: AppContext, p: Principal, pick?: string | null): Promise<Layers> {
  const teams = await teamsOf(ctx, p);
  const [{ estate, workspaces }, { persona, fell }] = await Promise.all([liveLayers(ctx.db, p.orgId, teams.map((w) => w.id)), followedPersona(ctx, p, new Set(teams.map((w) => w.id)), pick ?? null)]);
  return { estate, ...(persona ? { persona } : {}), ...(fell ? { fell } : {}), workspaces: workspaces.map(({ slug, name, text }) => ({ slug, name, text })) };
}

const when = (d: Date | null): string => (d ? d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '');

/** One version in a line: its number, state, who wrote it, and what its check said. */
function versionLine(r: LayerRow): string {
  const said = checkSaid(r.verdict);
  return `${r.version}: ${r.state}, by ${r.author ?? 'the hub'}, ${when(r.created_at)}${said ? `; ${said}` : ''}`;
}

async function layerOf(ctx: AppContext, p: Principal, workspace: string, role: 'viewer' | 'author'): Promise<AccessibleWorkspace> {
  const ws = await workspaceAt(ctx, p, workspace, role);
  if (ws.kind === 'personal') throw badRequest(`${workspace} is a personal workspace; its owner's own layer is their sprout.instructions preference`);
  return ws;
}

/** The team workspaces of the organization, by id and by slug. */
async function orgTeams(ctx: AppContext, orgId: string): Promise<{ id: string; slug: string }[]> {
  return ctx.db.query<{ id: string; slug: string }>("select id, slug from workspaces where org_id = $1 and kind = 'team' and disabled_at is null order by slug", [orgId]);
}

/** A persona's state in a line, for the estate's header. */
function personaLine(r: PersonaRow, slugs: ReadonlyMap<string, string>, live: number | undefined, orgDefault: string): string {
  const open = r.teams.length ? `open to ${r.teams.map((t) => slugs.get(t) ?? t).join(', ')}` : 'open to everyone';
  return `${r.name}: ${r.active ? 'on' : 'off'}, ${open}, ${live ? `live version ${live}` : 'no text yet'}${r.name === orgDefault ? ", the organization's default" : ''}`;
}

/** One layer as text: a header that says its version, its state, and its history, then its live text. */
async function layerThing(ctx: AppContext, p: Principal, t: Exclude<Target, { kind: 'mine' }>): Promise<{ address: string; version: string; text: string }> {
  const ws = t.kind === 'workspace' ? await layerOf(ctx, p, t.slug, 'viewer') : undefined;
  const row = t.kind === 'persona' ? await personaRow(ctx.db, p.orgId, t.name) : undefined;
  if (t.kind === 'persona' && !row) throw notFound(`${personaAddress(t.name)}: no persona ${t.name}; an admin makes it by writing it`);
  const key: LayerKey = ws ? workspaceLayer(ws.id) : t.kind === 'persona' ? personaLayer(t.name) : ESTATE;
  const rows = await layerVersions(ctx.db, p.orgId, key, 20);
  const live = rows.find((r) => r.state === 'live');
  const pending = rows.find((r) => r.state === 'checking');
  const address = ws ? instructionsAddress(ws.slug) : t.kind === 'persona' ? personaAddress(t.name) : INSTRUCTIONS;
  const teams = t.kind === 'workspace' ? [] : await orgTeams(ctx, p.orgId);
  const slugs = new Map(teams.map((w) => [w.id, w.slug]));
  const settings = t.kind === 'workspace' ? undefined : await sproutSettings(ctx.db, p.orgId);
  const persona = row
    ? {
        on: row.active,
        teams: row.teams.map((id) => slugs.get(id) ?? id),
        default: row.name === settings?.persona ? "yes: a conversation follows it when its person picked none and keeps no default of their own; name another at sprout, persona:" : 'no; name it at sprout, persona:',
      }
    : {};
  const all = t.kind === 'estate' ? await personas(ctx.db, p.orgId) : [];
  const lives = t.kind === 'estate' ? await livePersonaVersions(ctx.db, p.orgId) : new Map<string, number>();
  const header = {
    layer: ws ? `workspace ${ws.slug}` : row ? `persona ${row.name}` : 'estate',
    ...persona,
    live: live ? `version ${live.version}` : row ? 'none; it says nothing, and the layers above hold alone' : 'none, the kernel alone',
    ...(pending ? { checking: `version ${pending.version}, saved ${when(pending.created_at)}; it goes live when Sprout's evals pass on it` } : {}),
    writes: ws
      ? "this workspace's owner, or an admin; live as it is saved"
      : row
        ? "an admin. Sprout's evals run on a new text under the estate's layer before it goes live, and a text that was live before goes live at once. on and teams (team workspaces by slug; none is everyone) change no text and run no check"
        : "an admin; Sprout's evals run on a new text, under each persona that is on, before it goes live, and a text that was live before goes live at once",
    'going back': 'write restore: <version> in this header, and nothing below it',
    ...(t.kind === 'estate' ? { personas: all.map((r) => personaLine(r, slugs, lives.get(r.name), settings!.persona)), 'a persona': `read and write ${personaAddress('<name>')}; writing a new name makes it` } : {}),
    ...(rows.length ? { versions: rows.map(versionLine) } : {}),
  };
  const text = `---\n${stringify(header, { lineWidth: 0 })}---\n${live?.text ?? ''}\n`;
  return { address, version: (await sha256(text)).slice(0, 16), text };
}

/** What a session of the caller's is told, each part under the layer it came from. */
async function mineThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const who = await maybe<{ name: string; email: string | null }>(ctx.db, 'select coalesce(display_name, subject) as name, email from users where id = $1', [p.userId]);
  const prefs = await readPrefs(ctx.db, p.userId);
  const layers = await sessionLayers(ctx, p);
  const parts = sproutLayers({ name: who?.name ?? 'a person', email: who?.email ?? undefined, admin: overrides(p), standing: prefs['sprout.instructions'], layers });
  const title = (l: (typeof parts)[number]): string =>
    l.layer === 'kernel'
      ? "Kernel: Vantage's own, in its code"
      : l.layer === 'estate'
        ? `Estate: set by its admins, at ${INSTRUCTIONS}`
        : l.layer === 'persona'
          ? `Persona ${l.persona}: set by its admins, at ${personaAddress(l.persona)}`
          : l.layer === 'workspace'
            ? `Workspace ${l.workspace}: set by its owners, at ${instructionsAddress(l.workspace)}`
            : 'You: your own, the sprout.instructions preference on your settings page';
  const follows = layers.persona ? `A new conversation of yours follows the ${layers.persona.name} persona; pick another in a conversation, or set your default (the sprout.persona preference) on your settings page.` : 'No persona is open to you, so the layers above yours hold alone.';
  const text = [`# What Sprout is told when a conversation of yours opens`, '', 'Each part names the layer it came from. A lower layer narrows or adds within the ones above it and never undoes them.', '', follows, '', ...parts.flatMap((l) => [`## ${title(l)}`, '', l.text, ''])].join('\n');
  return { address: instructionsAddress(MINE), version: (await sha256(text)).slice(0, 16), text };
}

export async function instructionsThing(ctx: AppContext, p: Principal, rest: string | undefined): Promise<{ address: string; version: string; text: string }> {
  const t = targetOf(rest);
  return t.kind === 'mine' ? mineThing(ctx, p) : layerThing(ctx, p, t);
}

/** What a write gives: its body, the version its header asks to go back to, and a persona's state its header sets. */
export interface LayerWrite {
  readonly body: string;
  readonly restore?: number;
  readonly on?: boolean;
  readonly teams?: readonly string[];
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
  if (teams !== undefined && !(Array.isArray(teams) && teams.every((x) => typeof x === 'string'))) throw badRequest('teams lists team workspaces by slug: teams: [shop]');
  return { body: text.slice(m[0].length).trim(), ...(restore !== undefined ? { restore } : {}), ...(typeof h.on === 'boolean' ? { on: h.on } : {}), ...(teams !== undefined ? { teams: teams as string[] } : {}) };
}

/** Makes a persona, or sets whether it is on and which teams it is open to; answers what changed, for the message. */
async function writePersonaState(ctx: AppContext, p: Principal, name: string, w: LayerWrite): Promise<string | undefined> {
  const was = await personaRow(ctx.db, p.orgId, name);
  let teams = was?.teams ?? [];
  if (w.teams) {
    const all = await orgTeams(ctx, p.orgId);
    teams = w.teams.map((slug) => {
      const ws = all.find((t) => t.slug === slug);
      if (!ws) throw badRequest(`teams: ${slug} is not a team workspace`);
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

/** Saves a new version of a layer, or goes back to an old one; a persona's header also sets whether it is on and its teams. */
export async function writeInstructions(ctx: AppContext, p: Principal, rest: string | undefined, text: string): Promise<ChangeResult> {
  const t = targetOf(rest);
  if (t.kind === 'mine') throw badRequest(`${instructionsAddress(MINE)} is read only; your own layer is your sprout.instructions preference, which only you set, signed in, on your settings page`);
  const ws = t.kind === 'workspace' ? await layerOf(ctx, p, t.slug, 'author') : undefined;
  if (ws ? !isWorkspaceOwner(p, ws) : !overrides(p)) throw forbidden(ws ? `only ${ws.slug}'s owner or an admin changes its instructions` : t.kind === 'persona' ? "only an admin changes Sprout's personas" : "only an admin changes the estate's instructions");
  const address = ws ? instructionsAddress(ws.slug) : t.kind === 'persona' ? personaAddress(t.name) : INSTRUCTIONS;
  const key: LayerKey = ws ? workspaceLayer(ws.id) : t.kind === 'persona' ? personaLayer(t.name) : ESTATE;
  const w = layerBody(text);
  const { restore } = w;
  const state = t.kind === 'persona' ? await writePersonaState(ctx, p, t.name, w) : undefined;
  let next = w.body;
  if (restore !== undefined) {
    const old = await layerVersion(ctx.db, p.orgId, key, restore);
    if (!old) throw badRequest(`${address} has no version ${restore}; read ${address} for its versions`);
    next = old.text;
  }
  if (next.length > LAYER_MAX) throw badRequest(`a layer holds at most ${LAYER_MAX} characters; this one has ${next.length}`);
  const saved = await saveLayer(ctx.db, p.orgId, key, next, p.userId);
  if (saved.same) return { address, status: state ? 'saved' : 'unchanged', version: String(saved.version), message: state ? `${state}; its text is unchanged, version ${saved.version}` : `${address} already says that; version ${saved.version} is live` };
  const target = ws ? `workspace:${ws.id}` : t.kind === 'persona' ? `persona:${t.name}` : 'estate';
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.instructions.save', surface: p.surface, target, details: { before: saved.version > 1 ? saved.version - 1 : null, version: saved.version, state: saved.state, ...(restore !== undefined ? { restore } : {}) } });
  const said =
    saved.state === 'live'
      ? `saved ${address} as version ${saved.version}${restore !== undefined ? `, the text of version ${restore}` : ''}; it is live, and every Sprout conversation that opens from now on follows it`
      : `saved ${address} as version ${saved.version}; Sprout's evals run on it now, and it goes live when they pass. Read ${address} for how its check ends`;
  return { address, status: 'saved', version: String(saved.version), message: state ? `${state}; ${said}` : said };
}
