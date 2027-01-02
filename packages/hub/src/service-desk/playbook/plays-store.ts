/**
 * Keeps a desk's lists of steps (VAN-3223). Each save is a version of its
 * own, and the newest holds from that moment, for the tickets open now too.
 */
import type { Db } from '../../db/db.ts';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { audit } from '../../audit.ts';
import { randomId } from '../../crypto.ts';
import { badRequest, forbidden, HttpError } from '../../http.ts';
import { shared } from '../../shared/held.ts';
import { kindsIn, rootOf } from '../../tracking/kinds.ts';
import type { Place } from './decide.ts';
import { someoneToTell, tell, toTell, type Told } from './news.ts';
import { LATERS, MORNING, PLAY_MAX, whenWords, type Play, type PlayBody, type PlayStep, type SentStep } from './plays.ts';

/** A list as it stands, and who wrote it so last. */
export interface KeptPlay extends Play {
  readonly by: string | null;
  readonly at: string;
}

const allPlays = (db: Db, orgId: string): Promise<ReadonlyMap<string, readonly KeptPlay[]>> =>
  shared(db, orgId, ['rules'], 'playbook-plays', async () => {
    const rows = await db.query<{ workspace_id: string; play: string; body: PlayBody | null; by: string | null; at: Date }>('select distinct on (workspace_id, play) workspace_id, play, body, by, at from playbook_plays where org_id = $1 order by workspace_id, play, at desc, id desc', [orgId]);
    const out = new Map<string, KeptPlay[]>();
    for (const r of rows) if (r.body) out.set(r.workspace_id, [...(out.get(r.workspace_id) ?? []), { ...r.body, id: r.play, by: r.by, at: new Date(r.at).toISOString() }]);
    for (const plays of out.values()) plays.sort((a, b) => a.title.localeCompare(b.title));
    return out;
  });

/** The lists of one space, by name. */
export const playsIn = async (db: Db, orgId: string, workspaceId: string): Promise<readonly KeptPlay[]> => (await allPlays(db, orgId)).get(workspaceId) ?? [];

/** How many tickets followed each list: one that has a step of it done. */
export async function timesUsed(db: Db, orgId: string, workspaceId: string): Promise<ReadonlyMap<string, number>> {
  const rows = await db.query<{ play: string; n: number }>("select d.play, count(distinct i.id)::int as n from items i cross join lateral (select x ->> 'play' as play from jsonb_array_elements(i.play -> 'done') x) d where i.org_id = $1 and i.workspace_id = $2 and i.play is not null group by 1", [orgId, workspaceId]);
  return new Map(rows.map((r) => [r.play, r.n]));
}

/** The types of request a space takes, each by its name and its title. */
export async function typesIn(db: Db, orgId: string, workspaceId: string): Promise<readonly { readonly name: string; readonly title: string }[]> {
  const kinds = (await kindsIn(db, orgId, [workspaceId])).filter((k) => rootOf(k.definition) === 'request');
  return [...new Map(kinds.flatMap((k) => (k.definition.types ?? []).map((t) => [t.name, { name: t.name, title: t.title ?? t.name }] as const))).values()];
}

/** A step as it is kept: what its kind takes, and nothing else. */
function checkedStep(s: SentStep, n: number): PlayStep {
  const base = { id: s.id || randomId(), kind: s.kind, text: s.text };
  if (s.kind === 'do' && s.link) {
    if (!/^https?:\/\/[^\s]+$/i.test(s.link)) throw badRequest(`step ${n} opens a page, so its link starts with https://`);
    return { ...base, link: s.link, ...(s.opens ? { opens: s.opens } : {}) };
  }
  if (s.kind === 'call') {
    if (!s.who) throw badRequest(`step ${n} says to call someone, so name them`);
    return { ...base, who: s.who, ...(s.phone ? { phone: s.phone } : {}) };
  }
  if (s.kind === 'later') {
    const when = s.when ?? MORNING;
    if (!LATERS.some((l) => l.value === when)) throw badRequest(`step ${n} comes back at one of ${LATERS.map((l) => l.value).join(', ')}`);
    return { ...base, when };
  }
  return base;
}

/** Refuses whoever does not write the desk's lists. */
export const requireWrites = (place: Place): void => {
  if (!place.decides) throw forbidden(`only the people who run this desk and the owner of ${place.slug} write its steps`);
};

/** Keeps a list as it reads now, and tells the desk: a new one with no id. */
export async function savePlay(ctx: AppContext, p: Principal, by: string, place: Place, id: string | undefined, sent: Omit<PlayBody, 'steps'> & { readonly steps: readonly SentStep[] }, told?: Told | 'said'): Promise<Play> {
  requireWrites(place);
  const [plays, types] = await Promise.all([playsIn(ctx.db, p.orgId, place.id), typesIn(ctx.db, p.orgId, place.id)]);
  const had = plays.find((x) => x.id === id);
  if (id !== undefined && !had) throw new HttpError(404, `The Playbook of ${place.slug} has no such list of steps.`);
  if (id === undefined && plays.length >= PLAY_MAX.plays) throw badRequest(`a Playbook holds ${PLAY_MAX.plays} lists; take one out first`);
  const other = sent.types.find((t) => !types.some((x) => x.name === t));
  if (other) throw badRequest(`${place.slug} takes no request of type ${other}; its types are ${types.map((t) => t.name).join(', ') || 'none'}`);
  if (plays.some((x) => x.id !== id && x.title.toLowerCase() === sent.title.toLowerCase())) throw badRequest(`there is a list for "${sent.title}" already; change that one`);
  const steps = sent.steps.map((s, i) => checkedStep(s, i + 1));
  if (new Set(steps.map((s) => s.id)).size !== steps.length) throw badRequest('two steps have one id; leave the id out of a new step');
  const body: PlayBody = { title: sent.title, types: [...new Set(sent.types)], steps };
  const play = id ?? randomId();
  const news = await toTell(ctx, p, place, !had || !Bun.deepEquals(body, { title: had.title, types: had.types, steps: had.steps }), told);
  await keep(ctx, p, by, place, play, body, news);
  return { ...body, id: play };
}

/** Takes a list out, which the desk reads too. A ticket that followed it keeps what was done. */
export async function dropPlay(ctx: AppContext, p: Principal, by: string, place: Place, id: string): Promise<void> {
  requireWrites(place);
  const play = (await playsIn(ctx.db, p.orgId, place.id)).find((x) => x.id === id);
  if (!play) throw new HttpError(404, `The Playbook of ${place.slug} has no such list of steps.`);
  await keep(ctx, p, by, place, id, null, (await someoneToTell(ctx.db, place, p.userId)) ? { line: `We no longer keep steps for when ${whenWords(play.title)}` } : undefined);
}

const keep = (ctx: AppContext, p: Principal, by: string, place: Place, play: string, body: PlayBody | null, news: Told | undefined): Promise<void> =>
  ctx.db.transaction(async (tx) => {
    await tx.query('insert into playbook_plays (id, org_id, workspace_id, play, body, by) values ($1, $2, $3, $4, $5::jsonb, $6)', [randomId(), p.orgId, place.id, play, body ? JSON.stringify(body) : null, p.userId]);
    if (news) await tell(tx, p, place, `play:${play}`, undefined, news);
    await audit(tx, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.playbook', surface: p.surface, target: `workspace:${place.id}`, details: { play, title: body?.title ?? null } });
  });
