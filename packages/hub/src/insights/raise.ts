/**
 * Raising insights (VAN-3032). The hub files each finding as an item of
 * the insight kind nearest the finding's scope, owned by the scope's
 * steward, with its evidence and facts in the body. A finding is not
 * raised while one of the same detector and subject is open, nor again
 * with the same fingerprint once one was dismissed or acted on. Every
 * insight is an event like any other, made by the hub, and its owner hears
 * of it through the same notices.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { dayOf } from '../day.ts';
import { membersOf, namedBy } from '../tracking/gate.ts';
import { startState, type KindRow } from '../tracking/kinds.ts';
import { append, lockFeed } from '../tracking/store.ts';
import { HUB } from '../tracking/store.ts';
import { defaultsFor } from '../tracking/owner.ts';
import { saveBody } from '../tracking/write.ts';
import { noticeWrite, type Appended } from '../tracking/notify-items.ts';
import { clip } from '../tracking/notices.ts';
import { TITLE_MAX, type EventData } from '../tracking/state.ts';
import { fingerprint, type Detector, type Finding } from './detector.ts';

const ROOT = "coalesce(k.definition ->> 'root', k.definition ->> 'base')";

/** The insight kind a finding is filed in: the one whose workspace serves the finding's scope or the nearest scope above it, else the first in the organization. */
export async function insightKindFor(db: Db, orgId: string, scope: string | null): Promise<KindRow | undefined> {
  return maybe<KindRow>(
    db,
    `with recursive up(id, parent, depth) as (select id, parent, 0 from scopes where org_id = $1 and id = $2 union all select s.id, s.parent, u.depth + 1 from scopes s join up u on s.id = u.parent where s.org_id = $1 and u.depth < 50)
     select k.* from item_kinds k join workspaces w on w.id = k.workspace_id where k.org_id = $1 and w.disabled_at is null and ${ROOT} = 'insight'
      order by coalesce((select min(depth) from up where up.id = w.scope), 1000), k.prefix limit 1`,
    [orgId, scope],
  );
}

/** Whether a finding waits to be raised: none of its detector and subject is open, and none had these facts. */
async function wanted(db: Db, orgId: string, detector: string, subject: string, fp: string): Promise<boolean> {
  const prior = await db.query<{ class: string; fp: string | null }>(
    `select i.class, i.labels ->> 'fingerprint' as fp from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and ${ROOT} = 'insight' and i.labels ->> 'detector' = $2 and i.labels ->> 'subject' = $3`,
    [orgId, detector, subject],
  );
  return !prior.some((x) => x.class === 'not-started' || x.class === 'in-progress' || x.fp === fp);
}

/** A finding's body: what it found, its evidence by address, and its facts. */
export function findingBody(detector: Detector, f: Finding, by: 'event' | 'net', today: string): string {
  return [
    `${detector.about[0]!.toUpperCase()}${detector.about.slice(1)}.`,
    '',
    '## Evidence',
    '',
    ...f.evidence.map((e) => `- ${e.line} (\`${e.address}\`)`),
    '',
    '## Facts',
    '',
    ...Object.entries(f.facts).map(([k, v]) => `- ${k}: ${v}`),
    '',
    ...(f.fix
      ? [
          '## Fix',
          '',
          `${f.fix.why} To accept it, send this one edit with vantage_patch; the insight ends by itself once the record no longer says it.`,
          '',
          '```json',
          JSON.stringify({ edits: [{ address: f.fix.address, old: f.fix.old, new: f.fix.new, ...(f.fix.all ? { all: true } : {}) }] }),
          '```',
          '',
        ]
      : []),
    `Found by \`${detector.id}\` on ${today}, ${by === 'net' ? 'by the nightly net' : 'after an event'}. It ends when an item, a risk, or a proposal links \`came-from\` it, or it links \`became\` to what it turned into, a decision record too; or its owner dismisses it with a reason.`,
  ].join('\n');
}

/** Files each finding that waits to be raised, and tells each owner. Answers the keys it raised. */
export async function raiseFindings(ctx: AppContext, orgId: string, detector: Detector, findings: readonly Finding[], by: 'event' | 'net', now = new Date()): Promise<string[]> {
  const raised: string[] = [];
  const appended: Appended[] = [];
  const today = dayOf(now);
  for (const f of findings) {
    const fp = await fingerprint(detector.id, f);
    if (!(await wanted(ctx.db, orgId, detector.id, f.subject, fp))) continue;
    const kind = await insightKindFor(ctx.db, orgId, f.scope);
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
    const title = clip(f.title, TITLE_MAX);
    const made = await ctx.db.transaction(async (tx) => {
      await lockFeed(tx, orgId);
      // A second run that raced this one finds it filed under the lock.
      if (!(await wanted(tx, orgId, detector.id, f.subject, fp))) return undefined;
      const number = Number((await tx.query<{ number: number }>('update item_kinds set next_number = next_number + 1 where id = $1 returning next_number - 1 as number', [kind.id]))[0]!.number);
      const key = `${kind.prefix}-${number}`;
      const bodyId = await saveBody(tx, id, findingBody(detector, f, by, today));
      const data: EventData = { type: 'created', key, number, kindId: kind.id, workspaceId: kind.workspace_id, ref: null, title, state: start.id, class: start.class, askerId: null, labels: { detector: detector.id, subject: clip(f.subject, 200), severity: f.severity, fingerprint: fp }, revision: null, bodyId, owner: at.steward, scope: at.scope };
      return { data, s: await append(tx, { orgId, itemId: id, before: undefined, data, actor: HUB, key: undefined, answer: `raised ${key}: ${title}`, named: (x) => namedBy(def, x, members) }) };
    });
    if (!made) continue;
    raised.push(made.s.key);
    appended.push({ before: undefined, after: made.s, data: made.data });
  }
  if (appended.length) await noticeWrite(ctx, HUB, appended);
  return raised;
}
