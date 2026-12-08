/**
 * The lease verb (VAN-3066): take or renew a lease on any thing, let it
 * go, or leave a note or a question on it. An item's lease is its claim
 * and its note is its own, so those go through the tracking verbs. A note
 * on any other thing goes on the estate's broker naming who leases it and
 * who owns it, wherever they run (VAN-6002), and each person it names is
 * told through Dispatch.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import { isAgent, runOf, type Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { badRequest } from '../http.ts';
import { clockOf } from '../day.ts';
import { ulid } from '../decisions/ulid.ts';
import { actorName } from '../events/item-events.ts';
import { toOutbox } from '../events/outbox.ts';
import { userLabels } from '../mentions.ts';
import { notifyPerson } from '../notify/notify.ts';
import { parseAddress } from '../text/address.ts';
import { placeAddress } from '../text/items.ts';
import { note as itemNote, release as itemRelease } from '../tracking/write.ts';
import { claim } from '../tracking/work.ts';
import { ask as itemAsk } from '../tracking/questions.ts';
import { NOTE_MAX } from '../tracking/state.ts';
import { dropLease, leaseLine, leasesOn, takeLease, thingAt, type Thing } from './lease.ts';

export interface LeaseAct {
  readonly address: string;
  readonly release?: boolean | undefined;
  readonly note?: string | undefined;
  readonly ask?: boolean | undefined;
}

/** Runs one lease act and answers one line. */
export async function leaseAct(ctx: AppContext, p: Principal, act: LeaseAct): Promise<string> {
  const t = await thingAt(ctx, p, await placeAddress(ctx, p, parseAddress(act.address)));
  if (!t) throw badRequest('a lease holds a record, a page, a document, a view (workspace/document#views.<id>), or an item');
  if (act.note !== undefined) return noteOn(ctx, p, t, act.note, act.ask === true);
  if (act.ask) throw badRequest('ask goes with a note: the question');
  if (t.item) return (act.release ? await itemRelease(ctx, p, t.item, 'me', randomId()) : await claim(ctx, p, t.item, undefined, randomId())).line;
  if (act.release) return (await dropLease(ctx.db, p, t)) ? `released your lease on ${t.address}` : `you hold no lease on ${t.address}`;
  const { lease, mine } = await takeLease(ctx.db, p, t);
  return mine
    ? `${t.address} is leased by you until ${clockOf(lease.until)}; any call you make on it renews the lease`
    : `${t.address} is ${leaseLine(lease, p)}, so it is not yours; a lease never blocks a write: go on and tell them what you change, or wait. Tell them: vantage_lease {"address":"${t.address}","note":"..."}`;
}

/** A note or a question on a thing that is not an item: on the broker for whoever leases it and its owner, and to each of them through Dispatch. */
async function noteOn(ctx: AppContext, p: Principal, t: Thing, text: string, asking: boolean): Promise<string> {
  const said = text.trim();
  if (!said) throw badRequest('a note says something');
  if (said.length > NOTE_MAX) throw badRequest(tooLong('note', said.length, `a note is at most ${NOTE_MAX} characters`));
  if (t.item) return (asking ? await itemAsk(ctx, p, t.item, said, randomId()) : await itemNote(ctx, p, t.item, said, randomId())).line;
  const lease = (await leasesOn(ctx.db, p.orgId, [t.key])).get(t.key);
  const theirs = lease && lease.run !== runOf(p) ? lease : undefined;
  const actor = actorName({ kind: isAgent(p) ? 'agent' : 'person', userId: p.userId, agentId: p.agent?.id ?? null });
  await toOutbox(ctx.db, p.orgId, {
    id: ulid(),
    type: asking ? 'vantage.thing.asked' : 'vantage.thing.noted',
    subject: t.address,
    suite: { actor, authority: `person:${p.userId}`, cause: 'request', effects: [t.address] },
    data: { address: t.address, text: said, ...(t.link ? { link: t.link } : {}), leaseholder: theirs ? { run: theirs.run, person: theirs.userId, agent: theirs.agent } : null, owner: t.owner },
  });
  // A person's own note on their own thing tells nobody; an agent's tells the person it acts for.
  const told = [...new Set([theirs?.userId ?? null, t.owner].filter((id): id is string => !!id && (id !== p.userId || isAgent(p))))];
  const labels = await userLabels(ctx.db, [p.userId, ...told]);
  const by = `${labels.get(p.userId) ?? 'Someone'}${p.agent ? ` (agent ${p.agent.label})` : ''}`;
  for (const userId of told) await notifyPerson(ctx, { orgId: p.orgId, workspaceId: t.workspaceId, userId, kind: asking ? 'question' : 'mention', title: `${by} ${asking ? 'asks' : 'notes'} on ${t.address}`, body: said.slice(0, 2000), ...(t.link ? { link: t.link } : {}) });
  const whom = told.map((id) => labels.get(id) ?? id);
  return `${asking ? 'asked' : 'noted'} on ${t.address}; it is on the broker for ${theirs ? `${theirs.label}, who leases it,` : 'whoever leases it'} and its owner${whom.length ? `, and ${whom.join(' and ')} ${whom.length === 1 ? 'was' : 'were'} told` : ''}`;
}
