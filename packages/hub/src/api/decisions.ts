/**
 * Decision registries and records over HTTP: the same service the MCP
 * tools call, so every surface checks and writes the same way.
 */
import { finderScores, SCORE_DAYS } from '../insights/score.ts';
import { DETECTORS, RETIRED } from '../insights/detectors/index.ts';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, scopedDocumentById } from './common.ts';
import { badRequest, notFound } from '../http.ts';
import { decisionHistory, documentDecisions, listDecisions, listRegistries, readDecision, revisionDiff } from '../decisions/read.ts';
import { createDecision, createRegistry, peekNextNumber, supersedeDecision, updateDecision, updateRegistry } from '../decisions/write.ts';
import { importDecisions } from '../decisions/import-apply.ts';
import { decisionCitations } from '../decisions/backlinks.ts';
import { moveDecision } from '../decisions/move.ts';
import { discardDecision } from '../decisions/discard.ts';
import { strikeFromHistory } from '../decisions/strike.ts';
import { foldDecision } from '../decisions/fold.ts';
import { StatusSchema } from '../decisions/types.ts';
import { ruleBatch } from '../decisions/batch.ts';
import { ruleDecision } from '../decisions/rule.ts';
import { suggestRuling } from '../decisions/suggest.ts';
import { settleConflict } from '../conflicts/settle.ts';
import { settle } from '../insights/settle.ts';

/** A suggested ruling, as the REST door takes it (VAN-3158). */
const SuggestBody = z.object({ ruling: z.enum(['accept', 'decline']), note: z.string() });

const RECORD = 'title, category, status, decidedOn, updatedOn, deciders, batch, authors, owner, context, decision, design, said [what its person said], consequences, alternatives [{option, rejected}], related, position {line, binding, binds, locked, reach {below, facets, paths}, enforced_by, checked_by}, governs [{document, box | view}], retires [{name, use}], changes: none, builds {REF: decision}';
/** The fields a refine changes, sent flat beside minor and message; every one optional. */
const PATCH_FIELDS: Record<string, string> = {
  title: 'optional',
  status: 'optional: proposed, accepted, declined, or deprecated; superseded only with supersededBy',
  decidedOn: 'optional: YYYY-MM-DD',
  updatedOn: 'optional: YYYY-MM-DD',
  deciders: 'optional: the people who decide it; a proposal waits on them, else on its owner, and a change to them sends it on',
  batch: 'optional: the name of the batch it was drafted in, such as one record per program from one template; a batch that waits on one person is one Inbox card; null takes it off',
  authors: 'optional: who drafted it, by email or name',
  owner: 'optional: the one person whose approval accepts it, by email; null takes it off',
  context: 'optional: Markdown',
  decision: 'optional: Markdown; only what its person decided, which alone binds (VAN-0015)',
  design: 'optional: Markdown; what the writing agent worked out, advice that binds nobody; a change to an accepted record says why in message',
  said: "optional: the words of its person the Decision rests on; an agent's accepted Decision needs them, and states no figure they do not",
  ask: "{question, choices: [{label, line, decides?, pick?, because?}]}: what it asks the person it waits on, in plain words; a proposal needs it, and the person answers with one choice (VAN-0024); null takes it off a record that no longer waits",
  consequences: 'optional: Markdown',
  alternatives: 'optional: [{option, rejected}]',
  related: 'optional: record citations',
  position: 'optional: {line, binding, binds, locked, reach, enforced_by, checked_by}, or null',
  governs: 'optional: [{document, box | view}]',
  amends: 'refused: a record never amends another (VAN-3087); change that record itself',
  inherits: 'optional: [{line, stance: builds | refines | departs, edition: <scope>@<n>}], the lines it inherits and how it stands against each',
  supersededBy: 'optional: the record of the same registry that replaced this one; only while it names none',
  supersedes: 'optional: the superseded record this one replaced; only while that record names no successor',
  retires: 'optional: [{name, use}], the names this record retires and what replaces each (VAN-3072)',
  restsOn: 'optional: [{kind: proof | measurement | observation | test | quote | inference, from, quote, says, by, field, read}, or {leaf: axiom | observation | assumption, says}], what the decision rests on, a line for each reason (guide#claims-and-what-they-rest-on)',
  changes: "optional: 'none' when the record changes none of the records on its seams of the spine it does not name; read for this write only (VAN-3072)",
  reverses: "optional: with a supersede link, the words of the old record's Decision the successor abandons, as they stand; read for this write only (VAN-3087)",
  carries: "optional: the records whose Decision, accepted or once in force, a changed Decision carries in; their words back it as the record's own do, and every figure it states must be theirs or its own; read for this write only (VAN-0015)",
  builds: "optional: {REF: 'decision'} for each record it leans on whose Design nobody has run, when it builds on that Decision alone; read for this write only (VAN-0015)",
  touches: "optional: {ITEM-KEY: holds | reshape}, a mark for each approved item the change would make stale that the writer writes: holds when it still holds as approved, reshape to send it back to be shaped; a change that leaves one unmarked is refused with the items (VAN-3111); read for this write only",
};
const ImportBody = z.object({ files: z.array(z.object({ path: z.string().min(1).max(500), text: z.string().max(500_000) })).min(1).max(500), dryRun: z.boolean().optional() });

function categoryParam(raw: string | undefined): number | undefined {
  if (raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 9) throw badRequest('category is one digit, 0 to 9');
  return n;
}

export function decisionRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/registries', summary: 'Decision registries the caller can open', tag: 'decisions', query: ['workspace'], auth: 'user' });
  app.get('/registries', async (c) => c.json({ registries: await listRegistries(ctx, principal(c), c.req.query('workspace') || undefined) }));

  reg.add({ method: 'post', path: '/workspaces/:workspace/registries', summary: 'Make a decision registry in a space; its prefix is unique in the organization and never changes', tag: 'decisions', params: ['workspace'], body: { prefix: 'SHOP', name: 'name', description: 'optional', categories: '[{digit, name}]; defaults to 0 Governance through 6 Operations' }, auth: 'author', responses: { '201': 'created', '409': 'the prefix is taken' } });
  app.post('/workspaces/:workspace/registries', async (c) => c.json({ registry: await createRegistry(ctx, principal(c), c.req.param('workspace'), await c.req.json()) }, 201));

  reg.add({ method: 'patch', path: '/registries/:prefix', summary: 'Rename a registry or change its category scheme; a category in use stays', tag: 'decisions', params: ['prefix'], body: { name: 'optional', description: 'optional', categories: 'optional' }, auth: 'author' });
  app.patch('/registries/:prefix', async (c) => c.json({ registry: await updateRegistry(ctx, principal(c), c.req.param('prefix'), await c.req.json()) }));

  reg.add({ method: 'get', path: '/registries/:prefix/decisions', summary: 'A registry\'s records, filtered by category, status, and words', tag: 'decisions', params: ['prefix'], query: ['category', 'status', 'q'], auth: 'viewer' });
  app.get('/registries/:prefix/decisions', async (c) => {
    const status = c.req.query('status');
    const parsed = status ? StatusSchema.safeParse(status) : undefined;
    if (parsed && !parsed.success) throw badRequest('status is proposed, accepted, declined, deprecated, or superseded');
    return c.json({ decisions: await listDecisions(ctx, principal(c), c.req.param('prefix'), { category: categoryParam(c.req.query('category')), status: parsed?.data, query: c.req.query('q') }) });
  });

  reg.add({ method: 'post', path: '/registries/:prefix/decisions', summary: 'Write a new record; it takes the next number in its category. Into a registry in an area of a space, ?as= names what it is, one of the kinds the area holds (VAN-2040)', tag: 'decisions', params: ['prefix'], query: ['as'], body: { record: RECORD }, auth: 'author', responses: { '201': 'created' } });
  app.post('/registries/:prefix/decisions', async (c) => c.json({ decision: await createDecision(ctx, principal(c), c.req.param('prefix'), await c.req.json(), { as: c.req.query('as') }) }, 201));

  reg.add({ method: 'get', path: '/registries/:prefix/next', summary: 'The number the next record in a category would take', tag: 'decisions', params: ['prefix'], query: ['category'], auth: 'viewer' });
  app.get('/registries/:prefix/next', async (c) => {
    const category = categoryParam(c.req.query('category'));
    if (category === undefined) throw badRequest('category is required');
    return c.json(await peekNextNumber(ctx, principal(c), c.req.param('prefix'), category));
  });

  reg.add({ method: 'post', path: '/registries/:prefix/import', summary: 'Import Markdown decision records; each keeps its number, dates, status, decision makers, and supersede links', tag: 'decisions', params: ['prefix'], body: { files: '[{path, text}]', dryRun: 'true reports and writes nothing' }, auth: 'author' });
  app.post('/registries/:prefix/import', async (c) => {
    const input = await body(c, ImportBody);
    return c.json(await importDecisions(ctx, principal(c), c.req.param('prefix'), input.files, { dryRun: input.dryRun ?? false }));
  });

  reg.add({ method: 'get', path: '/decisions/:ref', summary: 'One record by citation: SHOP-2001 or adr:<ULID>', tag: 'decisions', params: ['ref'], auth: 'viewer' });
  app.get('/decisions/:ref', async (c) => c.json({ decision: await readDecision(ctx, principal(c), c.req.param('ref')) }));

  reg.add({ method: 'patch', path: '/decisions/:ref', summary: 'Refine a record in place; Last updated moves unless minor is true', tag: 'decisions', params: ['ref'], body: { ...PATCH_FIELDS, minor: 'optional: true for a date or wording fix; Last updated stays', message: 'optional: what changed, for the history' }, auth: 'author' });
  app.patch('/decisions/:ref', async (c) => c.json({ decision: await updateDecision(ctx, principal(c), c.req.param('ref'), await c.req.json()) }));

  reg.add({ method: 'post', path: '/decisions/:ref/rule', summary: 'Accept a proposed record or a pending promotion, or decline it with a note, in one act (VAN-3069, VAN-3073); or answer the question the record asks with one of its choices, which accepts it or declines it as the choice says (VAN-0024). Only a person it waits on rules: its owner, else a decision maker on the hub, else its space owner; an admin may rule for them with forOwner: true, and the history says so; an agent never does. A waiting revision is carried onto the record as it reads now; one that changed the same lines waits on its proposer, who writes it again or drops it with decline (VAN-3087)', tag: 'decisions', params: ['ref'], body: { accept: 'true to accept', note: 'optional with accept: for the history', forOwner: 'optional: true when an admin rules for the person it waits on', decline: 'or: why it is declined', option: 'or: the label of one of its ask\'s choices', text: 'optional with option: your own words, kept with the answer' }, auth: 'viewer', responses: { '403': 'an agent, or a person it does not wait on', '409': 'the record is not proposed, or its revision changed the same lines the record did since' } });
  app.post('/decisions/:ref/rule', async (c) => {
    // The question card posts only its answer, so an admin's card names forOwner in its address.
    const body: unknown = await c.req.json();
    const input = c.req.query('forOwner') === 'true' && body && typeof body === 'object' ? { ...body, forOwner: true } : body;
    return c.json({ decision: await ruleDecision(ctx, principal(c), c.req.param('ref'), input) });
  });
  reg.add({ method: 'post', path: '/registries/:prefix/batch/rule', summary: 'Rule the records of one batch that wait on you in one act: accept, decline with why, or send them to the person who decides them. Each record is ruled through its own gate, so one you may not rule is refused alone and the rest go through', tag: 'decisions', params: ['prefix'], body: { batch: 'the batch the records name', refs: 'true for every row (the default), or the keys of the rows', accept: 'true to accept', note: 'optional with accept: for the history', decline: 'or: why they are declined', send: 'or: the person who decides them, by address or the name the hub shows' }, auth: 'viewer', responses: { '200': 'what it did: the records done, and each refused with why', '409': 'no record of the batch that you named waits on you' } });
  app.post('/registries/:prefix/batch/rule', async (c) => c.json(await ruleBatch(ctx, principal(c), c.req.param('prefix'), await c.req.json())));
  reg.add({ method: 'post', path: '/decisions/:ref/suggest', summary: 'Suggest a ruling for the rulers of a record that waits (VAN-3158): accept or decline, with the analysis and the pick as a note. It changes nothing on the record; its rulers see it filled in until the record is ruled or revised, and a newer suggestion replaces it', tag: 'decisions', params: ['ref'], body: { ruling: 'accept or decline', note: 'the analysis and the pick, at most 4000 characters' }, auth: 'author', responses: { '409': 'the record waits on no ruling' } });
  app.post('/decisions/:ref/suggest', async (c) => {
    const b = SuggestBody.safeParse(await c.req.json().catch(() => ({})));
    if (!b.success) throw badRequest('send ruling: accept or decline, and note: the analysis and the pick');
    return c.json({ line: await suggestRuling(ctx, principal(c), c.req.param('ref'), b.data) });
  });
  reg.add({ method: 'post', path: '/conflicts/:n/rule', summary: "Settle a conflict between records in one act (VAN-3072): accept its pick, rule it not a conflict with a reason (never raised again), or decline the pick with a note and keep it open. Only a person who rules every one of its records; an agent never does", tag: 'decisions', params: ['n'], body: { accept: 'true to settle it as picked', note: 'optional with accept: for the history', none: 'or: why the records do not clash', decline: 'or: what is wrong with the pick' }, auth: 'viewer', responses: { '403': 'an agent, or a person who does not rule every record', '409': 'it is settled already, or a record changed under the pick' } });
  app.post('/conflicts/:n/rule', async (c) => {
    const p = principal(c);
    const n = Number(c.req.param('n'));
    if (!Number.isInteger(n) || n <= 0) throw notFound('conflict');
    return c.json(await settleConflict(ctx, p, n, await c.req.json(), p.surface));
  });

  reg.add({ method: 'get', path: '/insights/finders', summary: "Each finder's score over the last days (VAN-3195): what it made, acted on, dismissed, ignored (open a week), ended by the hub because it no longer held, and open, in all and by the day each was made; off says when and why a finder was turned off or retired", tag: 'decisions', query: ['days'], auth: 'user' });
  app.get('/insights/finders', async (c) => c.json({ finders: await finderScores(ctx.db, principal(c).orgId, DETECTORS, RETIRED, { days: Number(c.req.query('days') ?? SCORE_DAYS) || SCORE_DAYS }) }));

  reg.add({ method: 'post', path: '/insights/:item/settle', summary: "Act on an insight's card. A dark spot (VAN-0004): owner names who owns the diagram or repository, and the card ends when nothing else is missing. A stale reference (VAN-3072): update: true sends its one edit to the record as a wording fix (Last updated stays) and ends the card; keep: a reason, or empty, dismisses it, and the same facts never raise it again. An agent does the same with vantage_patch and vantage_item, as the card's body says", tag: 'decisions', params: ['item'], body: { owner: 'for a dark spot: me, or an email', update: 'for a stale reference: true to update the link', keep: 'or: why it stays as it is; may be empty' }, auth: 'viewer', responses: { '403': 'the record or the card is not the caller\'s to change', '409': 'the card has ended' } });
  app.post('/insights/:item/settle', async (c) => c.json(await settle(ctx, principal(c), c.req.param('item'), await c.req.json().catch(() => ({})), c.req.header('idempotency-key')?.trim().slice(0, 200) || undefined)));

  reg.add({ method: 'post', path: '/decisions/:ref/supersede', summary: 'Reverse this record outright, a 180: write a new record that supersedes it; the old record keeps its body. Anything less changes the record in place (VAN-3087)', tag: 'decisions', params: ['ref'], body: { record: `${RECORD}, reverses [the words of this record\'s Decision the new one abandons]` }, auth: 'author', responses: { '201': 'created' } });
  app.post('/decisions/:ref/supersede', async (c) => c.json(await supersedeDecision(ctx, principal(c), c.req.param('ref'), await c.req.json()), 201));

  reg.add({ method: 'get', path: '/decisions/:ref/citations', summary: 'Every place that cites a record: documents with their boxes and pages, other records, and what it governs. Places the caller cannot open are only counted, as hidden', tag: 'decisions', params: ['ref'], auth: 'viewer' });
  app.get('/decisions/:ref/citations', async (c) => c.json(await decisionCitations(ctx, principal(c), c.req.param('ref'))));

  reg.add({ method: 'post', path: '/decisions/:ref/move', summary: 'Renumber a record, move it to another category, or to another registry. A move to another scope takes that scope\'s owner; an accepted record then waits on the new owner before it moves (VAN-3073). It keeps its id, its old citation stays an alias that resolves, and every citation the hub knows of is rewritten; a source the caller cannot write is reported, not a failure', tag: 'decisions', params: ['ref'], body: { registry: 'optional: the prefix to move to', number: 'optional: the exact new number', category: 'optional: the new category; the next number there', owner: "optional: who owns it after the move; on a move to another scope, that scope's steward", dryRun: 'true reports and writes nothing', message: 'optional: for the history' }, auth: 'author' });
  app.post('/decisions/:ref/move', async (c) => c.json(await moveDecision(ctx, principal(c), c.req.param('ref'), await c.req.json())));

  reg.add({ method: 'post', path: '/decisions/:ref/fold', summary: 'Join a record that restates or changes another into it (VAN-3087): its number becomes an alias of the one that stays and is never used again, and every record, document, and item that named it names the one that stays. It moves no prose: patch the one that stays after', tag: 'decisions', params: ['ref'], body: { into: 'the record that stays, in the same organization', dryRun: 'true reports and writes nothing', message: 'optional: for the history' }, auth: 'author' });
  app.post('/decisions/:ref/fold', async (c) => c.json(await foldDecision(ctx, principal(c), c.req.param('ref'), await c.req.json())));
  reg.add({ method: 'post', path: '/decisions/:ref/discard', summary: 'Take back a record its writer made by mistake: it is removed and its number is free for the next record in its category. Only while nothing points to it (no citation, related or supersede link, item link, or old citation, and no revision by anyone else); the audit log keeps its whole text', tag: 'decisions', params: ['ref'], body: { dryRun: 'true answers what points to it and writes nothing', message: 'optional: why, for the audit log' }, auth: 'author', responses: { '409': 'something points to it; details.pointers lists what' } });
  app.post('/decisions/:ref/discard', async (c) => c.json(await discardDecision(ctx, principal(c), c.req.param('ref'), await c.req.json())));
  reg.add({ method: 'post', path: '/decisions/:ref/strike', summary: "Strike passages from a record's history once the record no longer holds them: every earlier revision, the waiting revision, and the record's audit entries read [struck] in their place. Those who rule the record, or a writer for words only their own revisions hold; the audit log keeps the strike, never the words", tag: 'decisions', params: ['ref'], body: { text: 'the passages, each exactly as the history holds it' }, auth: 'author' });
  app.post('/decisions/:ref/strike', async (c) => c.json(await strikeFromHistory(ctx, principal(c), c.req.param('ref'), await c.req.json())));

  reg.add({ method: 'get', path: '/decisions/:ref/history', summary: 'Every revision of a record, newest first', tag: 'decisions', params: ['ref'], auth: 'viewer' });
  app.get('/decisions/:ref/history', async (c) => c.json({ revisions: await decisionHistory(ctx, principal(c), c.req.param('ref')) }));
  reg.add({ method: 'get', path: '/decisions/:ref/history/:revision', summary: 'What one revision of a record changed, line by line', tag: 'decisions', params: ['ref', 'revision'], auth: 'viewer' });
  app.get('/decisions/:ref/history/:revision', async (c) => c.json({ lines: await revisionDiff(ctx, principal(c), c.req.param('ref'), c.req.param('revision')) }));

  reg.add({ method: 'get', path: '/documents/:id/decisions', summary: 'The records that govern a document\'s boxes and views, and the records its YAML and pages cite (cite=SHOP-2001,adr:...)', tag: 'decisions', params: ['id'], query: ['cite'], auth: 'viewer' });
  app.get('/documents/:id/decisions', async (c) => {
    const { p, document } = await scopedDocumentById(ctx, c, 'viewer');
    const cite = (c.req.query('cite') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return c.json(await documentDecisions(ctx, p, document.id, cite));
  });

  return app;
}
