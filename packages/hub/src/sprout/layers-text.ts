/**
 * Sprout's instruction layers as text (VAN-5002), read and changed with the
 * five verbs like every other thing:
 *
 * - `instructions`: the estate's layer. Anyone reads it; an admin writes it.
 *   A new version waits for Sprout's evals and goes live when they pass.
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
import { badRequest, forbidden } from '../http.ts';
import { readPrefs } from '../prefs/repo.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import type { ChangeResult } from '../text/change.ts';
import { sproutLayers, type Layers } from './instructions.ts';
import { LAYER_MAX, layerVersion, layerVersions, liveLayers, saveLayer, type LayerRow } from './layers.ts';

/** The address of the estate's layer; a workspace's is under it. */
export const INSTRUCTIONS = 'instructions';
/** The caller's own composed instructions. */
export const MINE = '@me';

export const instructionsAddress = (workspace: string | undefined): string => (workspace ? `${INSTRUCTIONS}/${workspace}` : INSTRUCTIONS);

/** The layers of the estate and of the team workspaces a person belongs to, as a session of theirs opens. */
export async function sessionLayers(ctx: AppContext, p: Principal): Promise<Layers> {
  const teams = (await memberWorkspaces(ctx.db, p)).filter((w) => w.kind !== 'personal');
  const { estate, workspaces } = await liveLayers(ctx.db, p.orgId, teams.map((w) => w.id));
  return { estate, workspaces: workspaces.map(({ slug, name, text }) => ({ slug, name, text })) };
}

const when = (d: Date | null): string => (d ? d.toISOString().slice(0, 16).replace('T', ' ') + ' UTC' : '');

/** One version in a line: its number, state, who wrote it, and what its check said. */
function versionLine(r: LayerRow): string {
  const said = r.verdict?.note ?? r.verdict?.cases?.filter((c) => (c.score ?? 0) < (r.verdict?.bar ?? 0)).map((c) => `${c.name} ${(c.score ?? 0).toFixed(2)} (${c.failed?.join('; ') ?? 'no grader passed'})`).join(', ');
  return `${r.version}: ${r.state}, by ${r.author ?? 'the hub'}, ${when(r.created_at)}${said ? `; ${said}` : ''}`;
}

async function layerOf(ctx: AppContext, p: Principal, workspace: string | undefined, role: 'viewer' | 'author'): Promise<AccessibleWorkspace | undefined> {
  if (!workspace) return undefined;
  const ws = await workspaceAt(ctx, p, workspace, role);
  if (ws.kind === 'personal') throw badRequest(`${workspace} is a personal workspace; its owner's own layer is their sprout.instructions preference`);
  return ws;
}

/** One layer as text: a header that says its version, its state, and its history, then its live text. */
async function layerThing(ctx: AppContext, p: Principal, workspace: string | undefined): Promise<{ address: string; version: string; text: string }> {
  const ws = await layerOf(ctx, p, workspace, 'viewer');
  const rows = await layerVersions(ctx.db, p.orgId, ws?.id ?? null, 20);
  const live = rows.find((r) => r.state === 'live');
  const pending = rows.find((r) => r.state === 'checking');
  const address = instructionsAddress(ws?.slug);
  const header = {
    layer: ws ? `workspace ${ws.slug}` : 'estate',
    live: live ? `version ${live.version}` : 'none, the kernel alone',
    ...(pending ? { checking: `version ${pending.version}, saved ${when(pending.created_at)}; it goes live when Sprout's evals pass on it` } : {}),
    writes: ws ? "this workspace's owner, or an admin; live as it is saved" : "an admin; Sprout's evals run on a new text before it goes live, and a text that was live before goes live at once",
    'going back': 'write restore: <version> in this header, and nothing below it',
    ...(rows.length ? { versions: rows.map(versionLine) } : {}),
  };
  const text = `---\n${stringify(header, { lineWidth: 0 })}---\n${live?.text ?? ''}\n`;
  return { address, version: (await sha256(text)).slice(0, 16), text };
}

/** What a session of the caller's is told, each part under the layer it came from. */
async function mineThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const who = await maybe<{ name: string; email: string | null }>(ctx.db, 'select coalesce(display_name, subject) as name, email from users where id = $1', [p.userId]);
  const prefs = await readPrefs(ctx.db, p.userId);
  const parts = sproutLayers({ name: who?.name ?? 'a person', email: who?.email ?? undefined, admin: p.admin, standing: prefs['sprout.instructions'], layers: await sessionLayers(ctx, p) });
  const title = (l: (typeof parts)[number]): string =>
    l.layer === 'kernel' ? "Kernel: Vantage's own, in its code" : l.layer === 'estate' ? `Estate: set by its admins, at ${INSTRUCTIONS}` : l.layer === 'workspace' ? `Workspace ${l.workspace}: set by its owners, at ${instructionsAddress(l.workspace)}` : 'You: your own, the sprout.instructions preference on your settings page';
  const text = [`# What Sprout is told when a conversation of yours opens`, '', 'Each part names the layer it came from. A lower layer narrows or adds within the ones above it and never undoes them.', '', ...parts.flatMap((l) => [`## ${title(l)}`, '', l.text, ''])].join('\n');
  return { address: instructionsAddress(MINE), version: (await sha256(text)).slice(0, 16), text };
}

export async function instructionsThing(ctx: AppContext, p: Principal, workspace: string | undefined): Promise<{ address: string; version: string; text: string }> {
  return workspace === MINE ? mineThing(ctx, p) : layerThing(ctx, p, workspace);
}

/** The body a write gives, and the version its header asks to go back to. */
export function layerBody(text: string): { body: string; restore?: number } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text);
  if (!m) return { body: text.trim() };
  let head: unknown;
  try {
    head = parse(m[1]!);
  } catch (err) {
    throw badRequest(`the header does not read as YAML: ${(err as Error).message}`);
  }
  const restore = head && typeof head === 'object' && 'restore' in head ? Number((head as { restore: unknown }).restore) : undefined;
  if (restore !== undefined && !(Number.isInteger(restore) && restore > 0)) throw badRequest('restore names a version by its number: restore: 3');
  return { body: text.slice(m[0].length).trim(), ...(restore !== undefined ? { restore } : {}) };
}

/** Saves a new version of a layer, or goes back to an old one. */
export async function writeInstructions(ctx: AppContext, p: Principal, workspace: string | undefined, text: string): Promise<ChangeResult> {
  if (workspace === MINE) throw badRequest(`${instructionsAddress(MINE)} is read only; your own layer is your sprout.instructions preference, which only you set, signed in, on your settings page`);
  const ws = await layerOf(ctx, p, workspace, 'author');
  if (ws ? !isWorkspaceOwner(p, ws) : !p.admin) throw forbidden(ws ? `only ${ws.slug}'s owner or an admin changes its instructions` : "only an admin changes the estate's instructions");
  const address = instructionsAddress(ws?.slug);
  const { body, restore } = layerBody(text);
  let next = body;
  if (restore !== undefined) {
    const old = await layerVersion(ctx.db, p.orgId, ws?.id ?? null, restore);
    if (!old) throw badRequest(`${address} has no version ${restore}; read ${address} for its versions`);
    next = old.text;
  }
  if (next.length > LAYER_MAX) throw badRequest(`a layer holds at most ${LAYER_MAX} characters; this one has ${next.length}`);
  const saved = await saveLayer(ctx.db, p.orgId, ws?.id ?? null, next, p.userId);
  if (saved.same) return { address, status: 'unchanged', version: String(saved.version), message: `${address} already says that; version ${saved.version} is live` };
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.instructions.save', surface: p.surface, target: ws ? `workspace:${ws.id}` : 'estate', details: { before: saved.version > 1 ? saved.version - 1 : null, version: saved.version, state: saved.state, ...(restore !== undefined ? { restore } : {}) } });
  const message =
    saved.state === 'live'
      ? `saved ${address} as version ${saved.version}${restore !== undefined ? `, the text of version ${restore}` : ''}; it is live, and every Sprout conversation that opens from now on follows it`
      : `saved ${address} as version ${saved.version}; Sprout's evals run on it now, and it goes live when they pass. Read ${address} for how its check ends`;
  return { address, status: 'saved', version: String(saved.version), message };
}
