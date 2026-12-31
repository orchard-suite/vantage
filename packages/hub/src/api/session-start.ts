/**
 * What a session hears as it starts, for the plugin's start hooks
 * (scripts/stack-check.sh, scripts/standard-check.sh). The hooks run with a
 * shell and curl alone, on any laptop, with nothing installed (VAN-3167),
 * so the hub does the work and answers plain text in named pieces
 * (`readFrames`): what to write where, and the words the session hears.
 *
 * A caller is a person's own sign-in (a token, or a token the machine's
 * broker holds), or a session's run key with its run (`Bearer vrk_<key>`),
 * the key the session's connection registered as it signed in. Either way
 * it is the person's own reach and nothing above it.
 */
import { createHash } from 'node:crypto';
import { Hono, type Context } from 'hono';
import { RUN_HEADER, claimsLines, claimsRead, frame, ownWords, readFrames, stackLine, stampText, standardFolder, standardLine, writeFrames, type ClaimRow, type Frame } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, HttpError } from '../http.ts';
import { markStacked, runKeyPrincipal } from '../tracking/run-key.ts';
import { personStack } from '../sprout/stack.ts';
import { whereText } from '../sprout/stack-text.ts';
import { sessionChat } from '../sprout/hosted-where.ts';
import { apart, compacted, heardApart, heldParts, leftApart, nowHolds, opensWith, type WherePart } from '../sprout/stack-where.ts';
import { arrived, newlyIn, spacesNamed } from '../mcp/where.ts';
import { keepRead } from '../sprout/computer-reads.ts';
import { importOwn } from './standing.ts';
import { IMPORT_MAX } from '../prefs/model.ts';
import { listRegistries } from '../decisions/read.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { bindingOf } from '../standards/inherit.ts';
import { scopeName } from '../standards/model.ts';
import { STANDARD } from '../standards/text.ts';
import { listThings } from '../text/list.ts';
import { readThing } from '../text/things.ts';
import { parseAddress } from '../text/address.ts';
import { partOfThing } from '../text/parts.ts';
import { runQuery } from '../tracking/query-read.ts';

/** What became of the person's own words the hook sent: none sent, kept as their layer, kept aside as their original, already brought in before, or not taken. */
export type Brought = 'none' | 'live' | 'aside' | 'already' | 'failed';

const plain = (c: Context<HubEnv>, frames: readonly Frame[]) => c.body(writeFrames(frames), 200, { 'content-type': 'text/plain; charset=utf-8' });
const trimSlash = (s: string): string => s.replace(/\/+$/, '');

export function sessionStartRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  /** The person a start hook speaks for: their own sign-in, else the session's run key. */
  const caller = async (c: Context<HubEnv>): Promise<Principal> => {
    const p = c.get('principal') ?? (await runKeyPrincipal(ctx, c.req.raw));
    if (!p) throw new HttpError(401, 'a start hook signs in as its person, or speaks with its run header and the run key its session registered (Bearer vrk_<key>)');
    if (p.connector || p.token?.kind === 'automation' || p.module) throw new HttpError(403, 'only a person has a stack of instructions');
    return p;
  };
  /** The hub as the laptop names it, for the words the session hears and the copy's manifest; this hub's own address when it names none. */
  const hubOf = (c: Context<HubEnv>): string => trimSlash(c.req.query('hub') || ctx.config.PUBLIC_URL);
  /** The space the hook names, or the space that holds the registry it names, as in a sandbox; none when the caller opens neither. */
  const spaceOf = async (p: Principal, space: string | undefined, registry: string | undefined): Promise<string | undefined> => {
    if (space) return space;
    if (!registry) return undefined;
    return (await listRegistries(ctx, p)).find((r) => r.prefix.toUpperCase() === registry.toUpperCase())?.workspace || undefined;
  };

  reg.add({
    method: 'post',
    path: '/session/stack',
    summary:
      "The caller's stack of instructions for a session as it starts (ORC-0080 point 7, VAN-5081), as plain text in named pieces the plugin's shell hook reads: shared (all of who the caller is: the organization's, the persona's, the layers handed out with their tools, and their own, for the user memory file), session (the instructions of the space this session works in, and its area; empty in no space, and for a session gone on with that holds them), line (what the session hears), brought, and space (the space it read for, or empty). The body, when the hook sends one, is the instruction file it found and the machine's facts, in pieces named file and facts: the person's own words in it come in once, as /me/standing/import brings them, and brought says what became of them. With ?space=<slug> or ?registry=<prefix>, for work in that space; a session that is a conversation of the person's on the hub, known by its run or by ?thread=<id>, its desktop app's thread, works in the space that conversation is in, and one whose machine was sent its whole stack with its start, as a builder's is, holds it: session and line are empty; into names the file the shared part goes to, for the line; machine is the computer's own name, so an administrator sees which version of each layer it holds; source is why the session starts, as the runtime says it (startup, resume, clear, compact): after a compaction or a clear, a space's instructions the session heard are said again as its work next goes there",
    tag: 'auth',
    query: ['space', 'registry', 'thread', 'into', 'source', 'hub', 'machine'],
    body: { text: 'optional, as text/plain: a boundary line, then pieces named file and facts' },
    responses: { '200': 'text/plain: pieces named shared, session, line, brought, and space', '401': 'neither a sign-in nor a run key the hub keeps' },
  });
  app.post('/session/stack', async (c) => {
    const p = await caller(c);
    const sent = await c.req.text();
    if (sent.length > IMPORT_MAX * 2) throw badRequest(`the file and facts are at most ${IMPORT_MAX * 2} characters`);
    let brought: Brought = 'none';
    const pieces = readFrames(sent);
    const own = ownWords(frame(pieces, 'file'), frame(pieces, 'facts')).slice(0, IMPORT_MAX);
    if (own) {
      try {
        brought = (await importOwn(ctx, p, own)).kept;
      } catch (err) {
        brought = 'failed';
        ctx.log.warn('session.stack.import_failed', { userId: p.userId, error: (err as Error).message });
      }
    }
    const run = await markStacked(ctx, p, c.req.raw);
    const chat = await sessionChat(ctx.db, p, [run, c.req.query('thread')]);
    const space = chat?.space ?? (chat?.handed ? undefined : await spaceOf(p, c.req.query('space'), c.req.query('registry')));
    const stack = await personStack(ctx, p, space ? { space } : {});
    const source = c.req.query('source');
    if (run && (source === 'compact' || source === 'clear')) await compacted(ctx.db, p.orgId, run);
    if (chat?.handed) {
      // Its own stack went with its start, the space's layer in it: said again here, its agent would read it twice, and be told of words that are not a builder's to read.
      if (run) await opensWith(ctx.db, p.orgId, run, stack.where);
      ctx.log.info('session.stack', { userId: p.userId, run, space, handed: true, brought });
      return plain(c, [{ name: 'shared', text: stack.shared.trim() }, { name: 'session', text: '' }, { name: 'line', text: '' }, { name: 'brought', text: brought }, { name: 'space', text: '' }]);
    }
    await keepRead(ctx.db, p, c.req.query('machine'), run, stack.parts);
    const fresh = run ? await nowHolds(ctx.db, p.orgId, run, stack.where) : stack.where;
    // A session gone on with holds what it heard before; any other start hears where it is.
    const here = source === 'resume' ? arrived(fresh) : stack.session;
    ctx.log.info('session.stack', { userId: p.userId, run, space, version: stack.version, brought });
    return plain(c, [
      { name: 'shared', text: stack.shared.trim() },
      { name: 'session', text: here.trim() },
      { name: 'line', text: stackLine(hubOf(c), { version: stack.version, parts: stack.parts, space, into: c.req.query('into') || undefined, here: here !== '' }) },
      { name: 'brought', text: brought },
      { name: 'space', text: space ?? '' },
    ]);
  });

  reg.add({
    method: 'post',
    path: '/session/where',
    summary:
      "The instructions of the space a session's work just went to, and of the area in it, for what no hub tool touches (ORC-0080 point 7): the plugin's hook, as a session enters a repository its estate maps to a space, and the bridge, for a working copy. Plain text in one named piece, where: the layers the session does not hold yet, each said once until a compaction, or nothing. Name the place by ?space=<slug>, ?registry=<prefix>, or ?address=<address>, which may repeat. A subagent is a context of its own, named by ?agent=<id>: with holds=1 it opens, and hears every layer its session holds; with left=<seconds since 1970> it ended, and what was first said since then is said again to its session",
    tag: 'auth',
    query: ['space', 'registry', 'address', 'agent', 'holds', 'left'],
    responses: { '200': 'text/plain: a piece named where', '400': 'the call names no run', '401': 'neither a sign-in nor a run key the hub keeps' },
  });
  app.post('/session/where', async (c) => {
    const p = await caller(c);
    const run = p.run ?? c.req.header(RUN_HEADER)?.trim();
    if (!run) throw badRequest(`send the session's id as the run (the ${RUN_HEADER} header): it hears each space's instructions once`);
    const agent = c.req.query('agent');
    const left = Number(c.req.query('left') ?? NaN);
    const say = (parts: readonly WherePart[], text = arrived(parts)) => plain(c, [{ name: 'where', text }]);
    if (agent && Number.isFinite(left)) {
      await heardApart(ctx.db, p.orgId, run, new Date(left * 1000));
      await leftApart(ctx.db, p.orgId, run, agent);
      return say([]);
    }
    if (agent && c.req.query('holds') === '1') {
      const parts = await heldParts(ctx, p, run);
      await nowHolds(ctx.db, p.orgId, apart(run, agent), parts);
      return say(parts, whereText(parts, 'The instructions of where the session you work for is working.'));
    }
    const space = await spaceOf(p, c.req.query('space'), c.req.query('registry'));
    const at = await spacesNamed(ctx, p, [...(space ? [space] : []), ...(c.req.queries('address') ?? [])]);
    const fresh = await newlyIn(ctx, p, agent ? apart(run, agent) : run, at);
    if (fresh.length) ctx.log.info('instructions.where', { run, agent, spaces: fresh.map((x) => x.name) });
    return say(fresh);
  });

  reg.add({
    method: 'post',
    path: '/session/standard',
    summary:
      "The standard that binds a repository's space, for a session as it starts there (VAN-5007, VAN-5023), as plain text in named pieces the plugin's shell hook reads: folder (the working copy's folder, by the space), one piece named file <path> for each file of the copy (the standard, stamped with the version held and when it was fetched, and the copy's manifest), and line (what the session hears: how many lines bind and where the copy is, then what is claimed in the kinds named). ?workspace=<slug>, or ?registry=<prefix> for the space that holds it; dir is the folder of this hub's copies, the copy's folder goes under it, for the line; kinds is a comma list",
    tag: 'auth',
    query: ['workspace', 'registry', 'kinds', 'dir', 'hub'],
    responses: { '200': 'text/plain: pieces named folder, file <path>, and line', '401': 'neither a sign-in nor a run key the hub keeps', '404': 'no such space the caller opens' },
  });
  app.post('/session/standard', async (c) => {
    const p = await caller(c);
    const hub = hubOf(c);
    const slug = await spaceOf(p, c.req.query('workspace'), c.req.query('registry'));
    if (!slug) throw new HttpError(404, 'name a space, or a registry in a space you open');
    const ws = await workspaceAt(ctx, p, slug, 'viewer');
    const address = `${STANDARD}/${scopeName(await bindingOf(ctx.db, p.orgId, ws.id))}`;
    const now = new Date();
    const fetched = now.toISOString();
    const files: Frame[] = [];
    const kept: Record<string, { address: string; version: string; hash: string; stamped: true; fetched: string }> = {};
    for (const t of (await listThings(ctx, p, parseAddress(address))).filter((x) => x.stamped)) {
      const text = stampText(partOfThing(await readThing(ctx, p, parseAddress(t.address)), undefined).text, t.version, now);
      const body = text.endsWith('\n') ? text : `${text}\n`;
      files.push({ name: `file ${t.path}`, text: body });
      kept[t.path] = { address: t.address, version: t.version, hash: createHash('sha256').update(body).digest('hex'), stamped: true, fetched };
    }
    const first = files[0];
    const folder = standardFolder(ws.slug);
    const root = trimSlash(c.req.query('dir') ?? '');
    const path = first ? first.name.slice('file '.length) : '';
    const said = first ? standardLine(address, kept[path]!.version, first.text, root ? `${root}/${folder}/${path}` : `${folder}/${path}`) : `Vantage: ${address} holds nothing to copy.`;
    const kinds = (c.req.query('kinds') ?? '').split(',').map((k) => k.trim()).filter(Boolean);
    const claims = kinds.length ? claimsLines(hub, kinds, await claimed(ctx, p, kinds)) : [];
    const manifest = `${JSON.stringify({ hub, roots: [address], files: kept }, null, 1)}\n`;
    return plain(c, [{ name: 'folder', text: folder }, ...files, { name: 'file .vantage.json', text: manifest }, { name: 'line', text: [said, ...claims].join('\n') }]);
  });
  return app;
}

/** The claimed open items of the kinds, as the claims line reads them; none when the read is refused. */
async function claimed(ctx: AppContext, p: Principal, kinds: readonly string[]): Promise<{ rows: ClaimRow[]; total: number }> {
  try {
    const r = await runQuery(ctx, p, claimsRead(kinds));
    return { rows: r.rows.map((row) => ({ key: row.key, title: row.title, state: row.state, workspace: row.workspace, holders: row.holders, ...(row.columns ? { columns: row.columns } : {}) })), total: r.total };
  } catch {
    return { rows: [], total: 0 };
  }
}
