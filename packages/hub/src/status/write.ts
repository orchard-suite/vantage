/**
 * Reading, writing, and publishing a scope's status (VAN-3031). Reading
 * `status/<scope>` gives the draft that waits, or a new one the hub has
 * filled now; `@<n>` gives that edition. An agent writes the words under a
 * standing delegation whose policy lists `status`; the scope's steward,
 * the edition's owner, or an admin edits them and publishes by setting
 * `state: published`. A write must send the facts as it read them: one
 * that changes a fact, or cites a fact the edition does not have, is
 * refused. Each write fills the facts again; a published edition is
 * fixed, and its readers hear of it; every saved edition is an event on
 * the estate's broker.
 */
import { personLabels } from '../auth/people.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { isAgent } from '../auth/principal.ts';
import { agentAct, usedGrant } from '../grants/write.ts';
import { maybe } from '../db/db.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { sha256 } from '../crypto.ts';
import { audit } from '../audit.ts';
import { lineage } from '../scopes/repo.ts';
import { actsFor } from '../standards/steward.ts';
import { boundAgent, covering, DELEGATIONS } from '../tracking/standing.ts';
import { clip } from '../tracking/notices.ts';
import { notify, notifyPerson } from '../notify/notify.ts';
import { agentLabels } from '../auth/agents.ts';
import { fillFacts, type Fact } from './facts.ts';
import { factsFor, factsForAll } from './seen.ts';
import { citations, currentOf, editionAt, editionsOf, editionText, factLine, parseEdition, saveEdition, setWatchers, STATUS, statusAt, watchersOf, type StatusEdition } from './edition.ts';
import { dayOf } from '../day.ts';
import { toOutbox, type OutboxEvent } from '../events/outbox.ts';
import { actorName } from '../events/item-events.ts';
import { ulid } from '../decisions/ulid.ts';
import { keysIn } from '@vantage/model';
import { linkKeys, linksFor, unlinkKeys } from '../text/links.ts';
import { peopleByAddress, personByAddress } from '../auth/people.ts';
import { normalAddress } from '../auth/address.ts';
import { scopeNow } from '../scopes/now.ts';

interface ScopeRow {
  readonly id: string;
  readonly name: string;
  readonly steward: string | null;
}

async function scopeOf(ctx: AppContext, orgId: string, id: string): Promise<ScopeRow> {
  const s = await maybe<ScopeRow>(ctx.db, 'select id, name, steward from scopes where org_id = $1 and id = $2', [orgId, await scopeNow(ctx.db, orgId, id)]);
  if (!s) throw new HttpError(404, `no scope ${id}; vantage_outline scopes lists them, and a status update is for one of them`);
  return s;
}

async function emails(ctx: AppContext, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length) return new Map();
  return personLabels(ctx.db, want);
}

/** The steward as a person of the organization, when the tree names one. */
async function stewardId(ctx: AppContext, orgId: string, steward: string | null): Promise<string | null> {
  if (!steward) return null;
  return (await personByAddress(ctx.db, orgId, steward)) ?? null;
}

/** A new draft, one past the last published edition, filled now. */
async function fresh(ctx: AppContext, p: Principal, scope: ScopeRow, last: StatusEdition | undefined, now = new Date()): Promise<StatusEdition> {
  const since = last ? new Date(last.until) : null;
  return { scope: scope.id, number: (last?.number ?? 0) + 1, state: 'draft', since: since?.toISOString() ?? null, until: now.toISOString(), facts: await fillFacts(ctx, p.orgId, scope.id, since, now), words: '', ownerId: (await stewardId(ctx, p.orgId, scope.steward)) ?? p.userId, writtenBy: null, writtenAgent: null, publishedBy: null, publishedAt: null };
}

/** An edition's text with its header filled: owner, steward, watchers, and who wrote it. */
async function textOf(ctx: AppContext, p: Principal, scope: ScopeRow, whole: StatusEdition, saved: boolean): Promise<string> {
  const e = { ...whole, facts: await factsFor(ctx, p, whole.facts) };
  const watchers = await watchersOf(ctx.db, p.orgId, scope.id);
  const names = await emails(ctx, [e.ownerId, e.writtenBy, ...watchers]);
  const agent = e.writtenAgent ? (await agentLabels(ctx.db, [e.writtenAgent])).get(e.writtenAgent) : undefined;
  const writer = e.writtenBy ? `${agent ? `${agent} for ` : ''}${names.get(e.writtenBy) ?? 'a person'}` : null;
  const text = editionText(e, { owner: (e.ownerId && names.get(e.ownerId)) || 'nobody', steward: scope.steward, watchers: watchers.map((w) => names.get(w) ?? 'a person'), writer }, saved, whole.facts.length - e.facts.length);
  // Each item and record the facts name links once (VAN-0005); the words are the writer's and stay as written.
  const words = text.indexOf('\n## Words\n');
  const links = await linksFor(ctx, p, keysIn(e.facts.map((f) => f.line).join('\n')));
  return words < 0 ? text : `${linkKeys(text.slice(0, words), links)}${text.slice(words)}`;
}

const versionOf = async (e: StatusEdition, saved: boolean): Promise<string> => (saved ? `${e.number}.${e.state}.${(await sha256(e.words + JSON.stringify(e.facts))).slice(0, 12)}` : `new.${(await sha256(JSON.stringify(e.facts))).slice(0, 12)}`);

/** The text at `status/<scope>` or `status/<scope>@<n>`. */
export async function statusThing(ctx: AppContext, p: Principal, at: string): Promise<{ address: string; version: string; text: string; link: string }> {
  const { scope: id, number } = statusAt(at);
  const scope = await scopeOf(ctx, p.orgId, id);
  const link = `${ctx.config.PUBLIC_URL}/status/${encodeURIComponent(scope.id)}`;
  if (number !== undefined) {
    const e = await editionAt(ctx.db, p.orgId, scope.id, number);
    if (!e) throw new HttpError(404, `status/${scope.id} has no edition ${number}; vantage_outline status/${scope.id} lists them`);
    return { address: `${STATUS}/${scope.id}@${number}`, version: await versionOf(e, true), text: await textOf(ctx, p, scope, e, true), link };
  }
  const cur = await currentOf(ctx.db, p.orgId, scope.id);
  const e = cur.draft ?? (await fresh(ctx, p, scope, cur.published));
  return { address: `${STATUS}/${scope.id}`, version: await versionOf(e, !!cur.draft), text: await textOf(ctx, p, scope, e, !!cur.draft), link };
}

/** A scope's editions, newest first, and how to write the next. */
export async function statusOutline(ctx: AppContext, p: Principal, at: string): Promise<string> {
  const scope = await scopeOf(ctx, p.orgId, statusAt(at).scope);
  const all = await editionsOf(ctx.db, p.orgId, scope.id);
  const lines = [`${STATUS}/${scope.id}: the status of ${scope.name}, ${all.length} edition${all.length === 1 ? '' : 's'}`];
  for (const e of all) lines.push(`  ${STATUS}/${scope.id}@${e.number}  ${e.state}${e.publishedAt ? ` ${dayOf(e.publishedAt)}` : ''}  ${e.facts.length} facts, words ${e.words.length} chars`);
  if (!all.some((e) => e.state === 'draft')) lines.push(`No draft waits. vantage_read ${STATUS}/${scope.id} reads the next edition with its facts filled now; write its ## Words to start it.`);
  return lines.join('\n');
}

/** Who may write the words: a background run under a delegation over the scope whose policy lists status, or the steward, the owner, or an admin, or an agent in a session for one of them (VAN-2020). */
async function mayWrite(ctx: AppContext, p: Principal, scope: ScopeRow, e: StatusEdition): Promise<void> {
  const bound = boundAgent(p);
  if (bound) {
    const cover = await covering(ctx.db, bound, { orgId: p.orgId, kindId: '', scope: scope.id, workspaceId: '' });
    if (cover.some((s) => s.policy.includes('status'))) return;
    throw forbidden(`an agent writes ${STATUS}/${scope.id} under a standing delegation over the scope whose policy lists status${cover.length ? `; ${DELEGATIONS}/${cover[0]!.number} lists ${cover[0]!.policy.join(', ') || 'nothing'}` : ', and none covers it'}`);
  }
  if (e.ownerId === p.userId || (await actsFor(ctx.db, p, scope.steward ?? undefined))) return;
  throw forbidden(`only the steward of ${scope.id}${scope.steward ? ` (${scope.steward})` : ''}, the edition's owner, an admin, an agent in a session for one of them, or a background run under a delegation that lists status writes its status`);
}

/** The people a written header's watchers name, by email; a person changes only their own watch unless they act for the scope. */
async function watchersFrom(ctx: AppContext, p: Principal, scope: ScopeRow, head: Record<string, unknown>): Promise<string[] | undefined> {
  if (head['watchers'] === undefined) return undefined;
  if (!Array.isArray(head['watchers'])) throw badRequest('watchers is a list of emails');
  const want = (head['watchers'] as unknown[]).map(String);
  const people = await peopleByAddress(ctx.db, p.orgId, want);
  const missing = want.filter((w) => !people.has(normalAddress(w) ?? ''));
  if (missing.length) throw badRequest(`no person ${missing.join(', ')} in this organization`);
  const next = [...new Set(people.values())];
  const now = await watchersOf(ctx.db, p.orgId, scope.id);
  const changed = [...next.filter((x) => !now.includes(x)), ...now.filter((x) => !next.includes(x))];
  if (changed.some((u) => u !== p.userId) && !(await actsFor(ctx.db, p, scope.steward ?? undefined))) throw forbidden(`you watch or stop watching ${STATUS}/${scope.id} for yourself; only its steward or an admin changes who else watches it`);
  return changed.length ? next : undefined;
}

/** Writes a scope's status: a new draft's words, a draft's words, who watches it, or its publishing. */
export async function commitStatus(ctx: AppContext, p: Principal, at: string, text: string): Promise<{ address: string; status: 'saved' | 'created' | 'unchanged'; version: string; message: string; link: string }> {
  const { scope: id, number } = statusAt(at);
  const scope = await scopeOf(ctx, p.orgId, id);
  const cur = await currentOf(ctx.db, p.orgId, scope.id);
  if (number !== undefined && number !== cur.draft?.number) throw badRequest(`${STATUS}/${scope.id}@${number} is ${number <= (cur.published?.number ?? 0) ? 'published, and a published edition is fixed' : 'not an edition yet'}; write ${STATUS}/${scope.id} for the next one`);
  const read = cur.draft ?? (await fresh(ctx, p, scope, cur.published));
  const sent = parseEdition(text);
  const head = sent.head;
  for (const [k, v] of Object.entries({ status: scope.id, edition: read.number })) if (head[k] !== undefined && String(head[k]) !== String(v)) throw badRequest(`${k} is the hub's: it is ${v}`);
  // The facts are the hub's: the text sends them back as it read them, or leaves them out.
  if (sent.facts !== undefined) {
    const lines = sent.facts.filter((l) => !l.startsWith('- none:')).map(unlinkKeys);
    const want = (await factsFor(ctx, p, read.facts)).map(factLine);
    if (lines.length !== want.length || lines.some((l, i) => l !== want[i])) {
      const bad = lines.find((l, i) => l !== want[i]) ?? want.find((l) => !lines.includes(l));
      throw badRequest(`the facts are the hub's, filled from proof, and the words may not change them; ${bad ? `this line differs from what the hub filled: ${clip(bad, 160)}` : 'send them back as you read them'}. Send only ## Words and its words, with no ## Facts, and the hub keeps its own`);
    }
  }
  const publish = head['state'] === 'published';
  if (head['state'] !== undefined && !['draft', 'new', 'published'].includes(String(head['state']))) throw badRequest('state is draft, or published to publish it');
  const grant = publish ? await agentAct(ctx, p, 'status', `publishing ${STATUS}/${scope.id} stays with its owner; an agent writes the words and a person publishes`) : null;
  const watchers = await watchersFrom(ctx, p, scope, head);
  const wordsChanged = sent.words !== read.words.trim();
  if (wordsChanged || publish || !cur.draft) await mayWrite(ctx, p, scope, read);
  if (!wordsChanged && !publish && cur.draft && !watchers) return { address: `${STATUS}/${scope.id}`, status: 'unchanged', version: await versionOf(cur.draft, true), message: `unchanged: ${STATUS}/${scope.id}`, link: `${ctx.config.PUBLIC_URL}/status/${encodeURIComponent(scope.id)}` };
  // Words change a draft, and the hub fills its facts again; publishing keeps the facts its owner read.
  const now = new Date();
  const facts = publish ? read.facts : await fillFacts(ctx, p.orgId, scope.id, read.since ? new Date(read.since) : null, now);
  const known = new Set(facts.map((f) => f.id));
  const unknown = citations(sent.words).filter((c) => !known.has(c));
  if (unknown.length) throw badRequest(`the words cite ${unknown.map((c) => `[${c}]`).join(', ')}, which ${unknown.length === 1 ? 'is' : 'are'} not among the facts the hub filled; cite only the facts in ## Facts, by id`);
  const next: StatusEdition = {
    ...read,
    facts,
    until: publish ? read.until : now.toISOString(),
    words: sent.words,
    ...(wordsChanged ? { writtenBy: p.userId, writtenAgent: p.agent?.id ?? null } : {}),
    ...(publish ? { state: 'published' as const, publishedBy: p.userId, publishedAt: now.toISOString() } : {}),
  };
  const told = publish ? await factsForAll(ctx, p.orgId, next.facts) : [];
  await ctx.db.transaction(async (tx) => {
    // One draft per scope: a second writer racing to start one waits here and finds it.
    await tx.query("select pg_advisory_xact_lock(hashtext('vantage.status.' || $1 || '.' || $2))", [p.orgId, scope.id]);
    const again = await currentOf(tx, p.orgId, scope.id);
    if (!cur.draft && again.draft) throw new HttpError(409, `a draft of ${STATUS}/${scope.id} was started since you read it; read it again`);
    if (wordsChanged || publish || !cur.draft) {
      await saveEdition(tx, p.orgId, next);
      await toOutbox(tx, p.orgId, editionEvent(ctx, p, scope, next, publish ? 'published' : !cur.draft ? 'started' : 'saved', told));
    }
    if (watchers) await setWatchers(tx, p.orgId, scope.id, watchers);
  });
  const link = `${ctx.config.PUBLIC_URL}/status/${encodeURIComponent(scope.id)}`;
  if (publish) {
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'status.publish', surface: p.surface, target: `${STATUS}:${scope.id}@${next.number}`, details: { facts: facts.length } });
    await tell(ctx, p, scope, next, link);
    await usedGrant(ctx, p, grant, `published ${STATUS}/${scope.id}@${next.number}`);
  }
  ctx.log.info('status.write', { orgId: p.orgId, scope: scope.id, edition: next.number, publish, words: next.words.length, facts: facts.length });
  const verb = publish ? 'published' : !cur.draft ? 'started' : wordsChanged ? 'saved' : 'saved who watches';
  return { address: `${STATUS}/${scope.id}@${next.number}`, status: !cur.draft ? 'created' : 'saved', version: await versionOf(next, true), message: `${verb} ${STATUS}/${scope.id}@${next.number} (${facts.length} facts). ${link}`, link };
}

/**
 * An edition's event for the estate's broker (VAN-6002). A published one
 * carries its words and facts whole, so an estate can post it where its
 * people read, a Teams channel among them, with no read back; `told` is
 * the facts anyone may be told.
 */
function editionEvent(ctx: AppContext, p: Principal, scope: ScopeRow, e: StatusEdition, what: 'started' | 'saved' | 'published', told: readonly Fact[]): OutboxEvent {
  const subject = `${STATUS}/${scope.id}@${e.number}`;
  const actor = actorName({ kind: isAgent(p) ? 'agent' : 'person', userId: p.userId, agentId: p.agent?.id ?? null });
  const published = what === 'published';
  return {
    id: ulid(),
    type: `vantage.status.${what}`,
    subject,
    suite: { actor, authority: `person:${p.userId}`, cause: 'request', effects: [subject] },
    data: {
      scope: scope.id,
      name: scope.name,
      edition: e.number,
      state: e.state,
      title: `${scope.name}: status edition ${e.number}${published ? '' : ` is ${what}`}`,
      link: `${ctx.config.PUBLIC_URL}/status/${encodeURIComponent(scope.id)}`,
      since: e.since,
      until: e.until,
      ...(published ? { words: e.words, facts: told.map((f) => ({ id: f.id, kind: f.kind, line: f.line })), publishedBy: `user:${p.userId}`, publishedAt: e.publishedAt } : { facts: e.facts.length }),
    },
  };
}

/** The workspace a scope's notices are stored in: one serving it or the nearest scope above, else the organization's first team workspace. */
async function homeOf(ctx: AppContext, orgId: string, scope: string): Promise<string | undefined> {
  for (const s of await lineage(ctx.db, orgId, scope)) {
    const w = await maybe<{ id: string }>(ctx.db, 'select id from workspaces where org_id = $1 and scope = $2 order by created_at limit 1', [orgId, s.id]);
    if (w) return w.id;
  }
  return (await maybe<{ id: string }>(ctx.db, "select id from workspaces where org_id = $1 and kind = 'team' order by created_at limit 1", [orgId]))?.id;
}

/** Hands a published edition to the event desk: each reader (its watchers, its owner, the steward) once, and each workspace serving the scope to its own `to`. */
async function tell(ctx: AppContext, p: Principal, scope: ScopeRow, e: StatusEdition, link: string): Promise<void> {
  try {
    const home = await homeOf(ctx, p.orgId, scope.id);
    if (!home) return;
    const title = `${scope.name}: status edition ${e.number} is published`;
    const body = clip(e.words.replace(/\[[a-z]+:[^\]]+\]/g, '').trim() || `${e.facts.length} facts since the last edition.`);
    const readers = new Set([...(await watchersOf(ctx.db, p.orgId, scope.id)), ...(e.ownerId ? [e.ownerId] : []), ...((await stewardId(ctx, p.orgId, scope.steward)) ? [(await stewardId(ctx, p.orgId, scope.steward))!] : [])]);
    readers.delete(p.userId);
    for (const userId of readers) await notifyPerson(ctx, { orgId: p.orgId, workspaceId: home, userId, kind: 'status', title, body, link, once: `status:${scope.id}:${e.number}` });
    for (const w of await ctx.db.query<{ id: string }>('select id from workspaces where org_id = $1 and scope = $2', [p.orgId, scope.id])) await notify(ctx, { orgId: p.orgId, workspaceId: w.id, kind: 'status', title, body, link });
  } catch (err) {
    ctx.log.error('status.notice.failed', { scope: scope.id, error: err as Error });
  }
}
