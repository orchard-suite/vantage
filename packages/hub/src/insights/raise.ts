/**
 * Raising insights (VAN-3032). The hub files each finding as an item of
 * the insight kind nearest the finding's scope, owned by the scope's
 * steward, with its evidence and facts in the body. A finding is not
 * raised while one of the same detector and subject is open, nor again
 * with the same fingerprint once one was acted on or a person dismissed
 * it; one the hub dismissed because it no longer held comes back. Every
 * insight is an event like any other, made by the hub, and its owner hears
 * of it through the same notices.
 */
import { mint } from '../tracking/codes.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { dayOf } from '../day.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { registerBuiltin } from '../tracking/register.ts';
import { kindById, startState, type KindRow } from '../tracking/kinds.ts';
import { append, stateById } from '../tracking/store.ts';
import { HUB } from '../tracking/store.ts';
import { defaultsFor } from '../tracking/owner.ts';
import { saveBody } from '../tracking/write.ts';
import { noticeWrite, type Appended } from '../tracking/notify-items.ts';
import { clip } from '../tracking/notices.ts';
import { TITLE_MAX, type EventData, type ItemState } from '../tracking/state.ts';
import { fingerprint, HUB_SETTLES, type Detector, type Finding } from './detector.ts';
import { itemTransaction, holdSubject } from '../tracking/feed.ts';
import { hubReword } from '../decisions/hub-wording.ts';
import { readWord, type WordReading } from '../decisions/hub-reading.ts';
import { jsonAsk, type JsonAsk } from '../writing/title-judge.ts';
import { endByRecord } from './insight.ts';
import { namedTitle } from './named.ts';

const ROOT = "k.root";

/** The insight kind a finding is filed in: its own space's where that keeps one, then the one whose workspace serves the finding's scope or the nearest scope above it, else the first in the organization. One kept apart is filed in its own space alone. */
export async function insightKindFor(db: Db, orgId: string, scope: string | null, home?: Finding['home']): Promise<KindRow | undefined> {
  return maybe<KindRow>(
    db,
    `with recursive up(id, parent, depth) as (select id, parent, 0 from scopes where org_id = $1 and id = $2 union all select s.id, s.parent, u.depth + 1 from scopes s join up u on s.id = u.parent where s.org_id = $1 and u.depth < 50)
     select k.* from item_kinds k join workspaces w on w.id = k.workspace_id where k.org_id = $1 and w.disabled_at is null and ${ROOT} = 'insight' and (not $4::boolean or k.workspace_id = $3)
      order by (k.workspace_id = $3) desc nulls last, coalesce((select min(depth) from up where up.id = w.scope), 1000), k.address limit 1`,
    [orgId, scope, home?.workspaceId ?? null, home?.apart ?? false],
  );
}

/** The list a space keeps its insights in, made when its first one comes and no other list may hold it. */
async function insightListIn(db: Db, orgId: string, workspaceId: string): Promise<KindRow | undefined> {
  return db.transaction(async (tx) => {
    const ws = await maybe<{ id: string; org_id: string; slug: string }>(tx, 'select id, org_id, slug from workspaces where id = $1 and org_id = $2 and disabled_at is null for update', [workspaceId, orgId]);
    return ws && ((await insightKindFor(tx, orgId, null, { workspaceId, apart: true })) ?? (await registerBuiltin(tx, ws, 'insight', 'insights', 'Insights')));
  });
}

/** One insight a detector raised before: its class, its facts' fingerprint, and whether the hub dismissed it because its finding was gone. */
interface Prior {
  readonly id: string;
  readonly key: string;
  readonly title: string;
  readonly class: string;
  readonly fp: string | null;
  readonly by_hub: boolean;
  /** Its body, read only while it is open. */
  readonly text: string | null;
}

const PRIOR = `select i.labels ->> 'subject' as subject, i.id, i.key, i.title, i.class, i.labels ->> 'fingerprint' as fp,
       i.class = 'parked' and exists (select 1 from item_events e where e.item_id = i.id and e.type = 'moved' and e.actor_kind = 'system' and e.data ->> 'to' = i.state) as by_hub,
       case when i.class = 'not-started' then b.text end as text
  from items i join item_kinds k on k.id = i.kind_id left join item_bodies b on b.id = i.body_id
 where i.org_id = $1 and ${ROOT} = 'insight' and i.labels ->> 'detector' = $2`;

/** Every insight a detector raised in the organization, by subject, in one statement; with a subject, only its own. */
async function priorsOf(db: Db, orgId: string, detector: string, subject?: string): Promise<Map<string, Prior[]>> {
  const rows = await db.query<Prior & { subject: string }>(subject === undefined ? PRIOR : `${PRIOR} and i.labels ->> 'subject' = $3`, subject === undefined ? [orgId, detector] : [orgId, detector, subject]);
  const out = new Map<string, Prior[]>();
  for (const r of rows) (out.get(r.subject) ?? out.set(r.subject, []).get(r.subject)!).push(r);
  return out;
}

/** Whether a finding waits to be raised: none of its detector and subject is open, and none had these facts. A card the hub dismissed (its finding was gone) does not hold back the same facts; a person's dismissal does. */
const wanted = (prior: readonly Prior[], fp: string): boolean => !prior.some((x) => x.class === 'not-started' || x.class === 'in-progress' || (x.fp === fp && !x.by_hub));

/** Where a finding's body turns from what a person reads (its lead and evidence) to what an agent reads (its facts and acts). */
export const FOR_AGENTS = '## Facts';

/** A finding's body: its lead for a person, its evidence by address, then its facts and the acts that end it, as an agent sends them. */
export function findingBody(detector: Detector, f: Finding, by: 'event' | 'net', today: string, key: string): string {
  return [
    f.lead ?? `${detector.about[0]!.toUpperCase()}${detector.about.slice(1)}.`,
    '',
    '## Evidence',
    '',
    ...f.evidence.map((e) => `- ${e.line} (\`${e.address}\`)`),
    '',
    FOR_AGENTS,
    '',
    ...Object.entries(f.facts).map(([k, v]) => `- ${k}: ${v}`),
    '',
    ...(f.fix
      ? [
          '## Acts',
          '',
          `- Fix it: ${f.fix.why} Send this one edit with vantage_patch; minor keeps the record's Last updated, and the insight ends by itself on the next run once the record no longer says it.`,
          '',
          '  ```json',
          `  ${JSON.stringify({ edits: [{ address: f.fix.address, old: f.fix.old, new: f.fix.new, ...(f.fix.all ? { all: true } : {}) }], minor: true })}`,
          '  ```',
          '',
          `- Keep it as is, when the mention is history: \`vantage_item {"actions":[{"item":"${key}","move":"dismissed","note":"<why it stays>"}]}\`. It is not raised again until what the record says changes.`,
          '',
        ]
      : []),
    ...(f.acts ? ['## Acts', '', ...f.acts.map((a) => `- ${a}`), ''] : []),
    `Found by \`${detector.id}\` on ${today}, ${by === 'net' ? 'by the nightly net' : 'after an event'}. It ends when an item, a risk, or a proposal links \`came-from\` it, or it links \`became\` to what it turned into, a decision record too; or its owner dismisses it with a reason.${detector.endsWhenGone === 'reason' ? ' Once it no longer holds, the hub ends it itself.' : ''}`,
  ].join('\n');
}

/** A finding the hub already fixed: its lead says what changed and how to undo it, and it offers no fix to make. */
function withoutFix(f: Finding, lead: string): Finding {
  const { fix: _fix, mend: _mend, read: _read, ...rest } = f;
  return { ...rest, lead };
}

/** How many retired words of prose one run reads by meaning; the rest wait for the next nightly run, unfiled. */
export const READS_A_RUN = 40;

/** Reads one retired word of prose by meaning. A read that fails is logged and waits for the next run: it is never a person's card. */
async function reading(ctx: AppContext, orgId: string, f: Finding, ask: JsonAsk): Promise<WordReading | undefined> {
  try {
    return await readWord(ctx, orgId, f.read!, ask);
  } catch (err) {
    ctx.log.warn('insights.read.failed', { orgId, subject: f.subject, error: (err as Error).message });
    return undefined;
  }
}

/** A body without its last line, which says when and how it was found. */
const unstamped = (body: string): string => body.slice(0, body.lastIndexOf('\nFound by '));

/**
 * An open insight takes its detector's words as they are now: when the
 * finding's title or body reads differently from the card's, the hub
 * changes the card to match, so a better wording reaches the cards
 * already open. A title someone else set since, a person or the rewording
 * of every title, stays theirs. Answers whether it changed it.
 */
async function reword(ctx: AppContext, orgId: string, detector: Detector, f: Finding, by: 'event' | 'net', today: string, open: Prior | undefined): Promise<boolean> {
  if (!open) return false;
  const title = clip(await namedTitle(ctx.db, orgId, f.title), TITLE_MAX);
  const body = findingBody(detector, f, by, today, open.key);
  if (open.title === title && unstamped(open.text ?? '') === unstamped(body)) return false;
  return itemTransaction(ctx.db, async (tx) => {
    const s = await stateById(tx, open.id, true);
    if (!s || s.class !== 'not-started') return false;
    const kind = await kindById(tx, s.kindId);
    if (!kind) return false;
    const members = await membersOf(tx, orgId, kind.definition);
    const ours = (await tx.query<{ kind: string }>("select actor_kind as kind from item_events where item_id = $1 and (type = 'created' or (type = 'changed' and data ? 'title')) order by position desc limit 1", [s.id]))[0]?.kind === HUB.kind;
    const retitle = ours && s.title !== title;
    if (!retitle && unstamped(open.text ?? '') === unstamped(body)) return false;
    const data: EventData = { type: 'changed', ...(retitle ? { title } : {}), bodyId: await saveBody(tx, orgId, s.id, body) };
    await append(tx, { orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} reworded as ${detector.id} says it now`, named: (x) => namedBy(kind.definition, x, members) });
    return true;
  });
}

/** Files each finding that waits to be raised, and tells each owner. Answers the keys it raised. */
export async function raiseFindings(ctx: AppContext, orgId: string, detector: Detector, findings: readonly Finding[], by: 'event' | 'net', now = new Date()): Promise<string[]> {
  const raised: string[] = [];
  const appended: Appended[] = [];
  const today = dayOf(now);
  // What the detector raised before, read once for every finding.
  const priors = findings.length ? await priorsOf(ctx.db, orgId, detector.id) : new Map<string, Prior[]>();
  // A retired word of prose is read by meaning on the nightly run, while the hub holds a writing model (VAN-3195).
  const ask = findings.some((f) => f.read) ? jsonAsk(ctx) : undefined;
  let reads = 0;
  const readNow = (f: Finding): boolean => Boolean(f.read && ask && by === 'net' && reads < READS_A_RUN);
  for (const f of findings) {
    const fp = await fingerprint(detector.id, f);
    const subject = clip(f.subject, 200);
    const prior = priors.get(subject) ?? [];
    if (!wanted(prior, fp)) {
      // An open finding whose fix the hub can make now is made and ended, so none waits on a person (VAN-3195).
      const waiting = prior.find((x) => x.class === 'not-started');
      if (waiting && f.mend && (await hubReword(ctx, orgId, f.mend, f.fix?.why ?? f.title))) {
        await endByRecord(ctx, orgId, waiting.id, subject);
        continue;
      }
      if (waiting && readNow(f)) {
        reads++;
        const read = await reading(ctx, orgId, f, ask!);
        if (read) await endByRecord(ctx, orgId, waiting.id, subject, read.line);
        continue;
      }
      if (await reword(ctx, orgId, detector, f, by, today, prior.find((x) => x.class === 'not-started'))) ctx.log.info('insights.reworded', { orgId, detector: detector.id, subject: f.subject });
      continue;
    }
    // A word the hub reads is never filed for a person: it is read now, or it waits for the nightly run.
    let read: WordReading | undefined;
    if (f.read && ask) {
      if (!readNow(f)) continue;
      reads++;
      read = await reading(ctx, orgId, f, ask);
      if (!read) continue;
    }
    const kind = (await insightKindFor(ctx.db, orgId, f.scope, f.home)) ?? (f.home && (await insightListIn(ctx.db, orgId, f.home.workspaceId)));
    if (!kind) {
      ctx.log.warn('insights.unfiled', { orgId, detector: detector.id, subject: f.subject, why: 'no kind built on base insight' });
      continue;
    }
    const def = kind.definition;
    const members = await membersOf(ctx.db, orgId, def);
    const scope = f.scope && (await maybe(ctx.db, 'select 1 as x from scopes where org_id = $1 and id = $2', [orgId, f.scope])) ? f.scope : null;
    const at = await defaultsFor(ctx.db, orgId, kind.workspace_id, scope);
    const id = randomId();
    const start = startState(def);
    const title = clip(await namedTitle(ctx.db, orgId, f.title), TITLE_MAX);
    // A fix the hub can make it makes first; the finding then tells its owner what changed and how to undo it (VAN-3195).
    const mended = f.mend ? await hubReword(ctx, orgId, f.mend, f.fix?.why ?? title) : undefined;
    const g: Finding = mended ? withoutFix(f, mended) : read ? withoutFix(f, read.line) : f;
    const made = await itemTransaction(ctx.db, async (tx) => {
      // A second run that raced this one finds it filed once it holds the subject.
      await holdSubject(tx, orgId, detector.id, subject);
      if (!wanted((await priorsOf(tx, orgId, detector.id, subject)).get(subject) ?? [], fp)) return undefined;
      const { series, number, key } = await mint(tx, kind);
      const bodyId = await saveBody(tx, orgId, id, findingBody(detector, g, by, today, key));
      const data: EventData = { type: 'created', key, number, series, kindId: kind.id, workspaceId: kind.workspace_id, ref: null, title, state: start.id, class: start.class, askerId: null, labels: { detector: detector.id, subject, severity: f.severity, fingerprint: fp }, revision: null, bodyId, owner: f.owner ? { kind: 'user', id: f.owner } : at.owner, scope: at.scope };
      const named = (x: ItemState): ReturnType<typeof namedBy> => namedBy(def, x, members);
      const s = await append(tx, { orgId, itemId: id, before: undefined, data, actor: HUB, key: undefined, answer: `raised ${key}: ${title}`, named });
      if (!f.owner || !f.agents) return { data, s };
      return { data, s: await append(tx, { orgId, itemId: id, before: s, data: { type: 'delegated', to: { agentId: null, userId: null, by: f.owner } }, actor: HUB, key: undefined, answer: `${key} went to its owner's agents`, named }) };
    });
    if (!made) continue;
    raised.push(made.s.key);
    // A finding the hub settles is no news to a person: its card is filed only so the same fault is never worked twice.
    if (!read && !HUB_SETTLES.has(detector.id)) appended.push({ before: undefined, after: made.s, data: made.data });
    if (mended) await endByRecord(ctx, orgId, made.s.id, subject);
    if (read) await endByRecord(ctx, orgId, made.s.id, subject, read.line);
  }
  if (appended.length) await noticeWrite(ctx, HUB, appended);
  return raised;
}
