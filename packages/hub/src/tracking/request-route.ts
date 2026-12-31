/**
 * Where a request belongs (VAN-3155 point 6). One read takes its words and
 * answers the space it goes to, the lane its asker enters there, and why.
 * Every way in calls it: the request page and the Inbox as a person types,
 * an agent and Sprout before they file and as they file, and a team that
 * sends a request on.
 *
 * It reads what the estate wrote of itself: the topics its scopes hand out
 * and who holds each, then the name of the thing asked about and the team
 * that owns it in the scope tree, then a person named. The title is read
 * before what stands under it. The space it finds is the answer even where
 * the asker may not file there: then nothing is picked, the answer says
 * whom to ask, and it never falls through to a space the request does not
 * belong in.
 */
import type { Principal } from '../auth/principal.ts';
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { laneOf } from '../filers.ts';
import { badRequest, HttpError } from '../http.ts';
import { levelOf } from '../scopes/level.ts';
import { listScopes, type Scope } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import type { TopicGrant } from '../scopes/topics.ts';
import { people, spaces, type HeldPerson, type Spaces } from '../shared/facts.ts';
import { shared } from '../shared/held.ts';
import type { WorkspaceRow } from '../authz.ts';
import { closest, telling, type Asked, type Said } from './closest.ts';
import { stemsOf } from './help-pages.ts';
import { jobKindOf, type KindRow } from './kinds.ts';
import { ownDesk } from './projects.ts';
import { ownerKey, ownerLabels, stewardsOf } from './owner.ts';
import { answersText, draftOf, type Draft } from './request-answers.ts';
import { findItem } from './access.ts';
import { bodyOf } from './read.ts';
import { askerBeside, mayFile } from './request-send-on.ts';
import { isRequest } from './risk.ts';
import { placesToAsk, requestDoor, type AskPlace } from './request-door.ts';

/** What picked a space: the topic it holds, the thing its team owns, or the person named. */
export type RouteRule = 'topic' | 'team' | 'person';

/** The start of a long body says what it asks. */
const BODY_CHARS = 4000;
/** The most things the words may name that are looked at, closest first: one with no space of its own gives way to the next. */
const NAMED = 3;

/** The space a request goes to. */
export interface Routed {
  readonly space: string;
  readonly name: string;
  /** The kind it is filed as there, by its address. */
  readonly kind: string;
  /** The lane its asker enters there, by name, and whether a request in it is weighed before anyone accepts it. */
  readonly lane?: { readonly name: string; readonly weigh: boolean };
  readonly rule: RouteRule;
  /** Why it goes there, in a sentence. */
  readonly why: string;
}

/** Whom to ask when no space takes it from this person. */
export interface AskInstead {
  /** A person by their email, or `team:<slug>`; none when nobody is named. */
  readonly who?: string;
  /** Why it goes nowhere, in a sentence. */
  readonly why: string;
}

export interface Route {
  readonly pick?: Routed;
  readonly ask?: AskInstead;
}

/** A thing a request may be about: a topic, a scope, or a space with a name of its own. */
interface Thing {
  readonly rule: 'topic' | 'team';
  readonly name: string;
  /** Who holds a topic. */
  readonly grant?: TopicGrant;
  /** The scope it is, or the one that hands the topic out. */
  readonly scope?: string;
  readonly space?: string;
  readonly says: readonly Said[];
}

interface Estate {
  readonly byId: ReadonlyMap<string, Scope>;
  readonly tree: readonly Scope[];
  readonly things: readonly Thing[];
}

/** A shared space in service that takes writes: the only sort a team's request goes to. */
const takes = (w: WorkspaceRow): boolean => w.kind !== 'personal' && w.area_of === null && !w.disabled_at && !w.read_only;

/** The top of the tree is the whole estate, which every request is about; it names a thing only where it is all there is. */
const top = (s: Scope, byId: ReadonlyMap<string, Scope>): boolean => byId.size > 1 && (s.parent === undefined || !byId.has(s.parent));

/** What the estate wrote of itself, ready to be held against what someone asks; kept while its scopes and spaces stand still. */
async function estate(db: Db, orgId: string): Promise<Estate> {
  const { source } = await scopeSetting(db, orgId);
  return shared(db, orgId, ['scopes', 'spaces'], `request-route:${source}`, async () => {
    const [tree, held] = await Promise.all([listScopes(db, orgId, source), spaces(db, orgId)]);
    const byId = new Map(tree.map((s) => [s.id, s]));
    const found: (Omit<Thing, 'says'> & { readonly texts: readonly { readonly text: string; readonly counts: number }[] })[] = [];
    for (const s of tree) for (const [topic, grant] of Object.entries(s.topics)) {
      const word = topic.replace(/-/g, ' ');
      const name = grant.name ?? word;
      found.push({ rule: 'topic', name, grant, scope: s.id, texts: [{ text: name, counts: 1 }, { text: `${word} ${grant.applies ?? ''}`, counts: 0.8 }] });
    }
    for (const s of tree) if (!top(s, byId)) found.push({ rule: 'team', name: s.name, scope: s.id, texts: [{ text: s.name, counts: 1 }, { text: s.profile?.['description'] ?? '', counts: 0.5 }] });
    // A space goes by a name of its own too: an estate with no tree has nothing else to go by.
    for (const w of held.rows) if (takes(w) && levelOf(w.level) !== 'restricted') found.push({ rule: 'team', name: w.name, space: w.slug, ...(w.scope ? { scope: w.scope } : {}), texts: [{ text: w.name, counts: 1 }] });
    const stems = await stemsOf(db, found.flatMap((f) => f.texts.map((t) => t.text)));
    let n = 0;
    return { byId, tree, things: found.map(({ texts, ...f }) => ({ ...f, says: texts.map((t) => ({ stems: stems[n++]!, counts: t.counts })) })) };
  });
}

/** The things the words are about: what the title names first, then what stands under it, and at each a topic before a team. */
function about(asked: Asked, things: readonly Thing[]): Thing[] {
  const whole: Asked = { title: [...asked.title, ...asked.body], body: [] };
  const of = (a: Asked, rule: Thing['rule']): Thing[] => closest(a, things.filter((t) => t.rule === rule).map((it) => ({ it, says: it.says })), NAMED);
  return [...new Set([...of(asked, 'topic'), ...of(asked, 'team'), ...of(whole, 'topic'), ...of(whole, 'team')])];
}

/** The scopes under one, itself first. */
function under(id: string, tree: readonly Scope[]): string[] {
  const out = [id];
  for (const s of tree) if (s.parent !== undefined && out.includes(s.parent) && !out.includes(s.id)) out.push(s.id);
  return out;
}

/** The spaces that may hold a thing, nearest first: each step is tried whole before the next. */
function steps(t: Thing, e: Estate, held: Spaces): WorkspaceRow[][] {
  const all = held.rows.filter((w) => takes(w) && !held.mirrored.has(w.id));
  const named = (slug: string | undefined): WorkspaceRow[] => all.filter((w) => w.slug === slug);
  const at = (id: string): WorkspaceRow[] => [...new Set([...named(e.byId.get(id)?.home), ...all.filter((w) => w.program === id), ...all.filter((w) => w.scope === id)])];
  const out: WorkspaceRow[][] = [];
  if (t.grant?.workspace !== undefined) return [named(t.grant.workspace)];
  if (t.space !== undefined) out.push(named(t.space));
  const from = t.grant?.owner ?? t.scope;
  // Every space of the scope a topic is handed to holds it, and so does every space below.
  if (t.grant) for (const id of under(t.grant.owner!, e.tree)) out.push(at(id));
  const seen = new Set<string>();
  for (let s = from === undefined ? undefined : e.byId.get(from); s && !seen.has(s.id) && !(seen.size && top(s, e.byId)); s = s.parent === undefined ? undefined : e.byId.get(s.parent)) {
    seen.add(s.id);
    const id = s.id;
    out.push(at(id), e.tree.filter((x) => x.serves?.includes(id)).flatMap((x) => at(x.id)));
  }
  return out;
}

/** A request its team sends on, and whoever asked, whose right to file stands beside the sender's; none for one an app or a token holds. */
interface SentOn {
  readonly asker: string | undefined;
}

/** The list a space takes requests in; a person's own is there before anybody asked them anything. */
const listOf = async (ctx: AppContext, p: Principal, w: WorkspaceRow): Promise<KindRow | undefined> => (await jobKindOf(ctx.db, p.orgId, { id: w.id }, 'request')) ?? (w.kind === 'personal' ? await ownDesk(ctx.db, p.orgId, w.slug) : undefined);

/** Whether this person, or the asker they send it on for, may file at a space's door: yes, no, or it has none. */
async function door(ctx: AppContext, p: Principal, w: WorkspaceRow, on?: SentOn): Promise<'open' | 'shut' | 'none'> {
  if (!(await listOf(ctx, p, w))) return 'none';
  try {
    if (on) await mayFile(ctx, p, w.id, on.asker);
    else await requestDoor(ctx, p, w.slug);
    return 'open';
  } catch (err: unknown) {
    if (err instanceof HttpError && err.status === 403) return 'shut';
    if (err instanceof HttpError && err.status === 404) return 'none';
    throw err;
  }
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function whyOf(t: Thing, w: WorkspaceRow): string {
  if (t.rule === 'topic') return `${w.name} looks after ${t.name}.`;
  return t.name.toLowerCase() === w.name.toLowerCase() ? `What you wrote names ${w.name}.` : `What you wrote names ${t.name}, which ${w.name} looks after.`;
}

async function routed(ctx: AppContext, p: Principal, w: WorkspaceRow, rule: RouteRule, why: string, asker = p.userId): Promise<Routed> {
  const [kind, lane] = await Promise.all([listOf(ctx, p, w), laneOf(ctx.db, w.id, asker)]);
  return { space: w.slug, name: w.name, kind: kind!.address, ...(lane ? { lane: { name: lane.name, weigh: lane.gate.weigh } } : {}), rule, why };
}

/** Whom a scope answers through: its steward, or the nearest one above it. */
async function stewardAt(db: Db, orgId: string, e: Estate, scope: string | undefined): Promise<string | undefined> {
  const seen = new Set<string>();
  const all = await stewardsOf(db, orgId);
  for (let id = scope; id !== undefined && !seen.has(id); id = e.byId.get(id)?.parent) {
    seen.add(id);
    const o = all.get(id);
    if (o) return (await ownerLabels(db, [o])).get(ownerKey(o));
  }
  return undefined;
}

/** Who runs the hub, for a question nobody else answers. */
const anAdmin = async (db: Db, orgId: string): Promise<string | undefined> => (await maybe<{ email: string }>(db, "select email from users where org_id = $1 and disabled_at is null and pending_since is null and system_role = 'platform' and email is not null order by created_at, id limit 1", [orgId]))?.email;

async function askInstead(ctx: AppContext, orgId: string, e: Estate, why: string, scope?: string, owner?: string | null): Promise<AskInstead> {
  const held = owner ? (await people(ctx.dbRead, orgId)).byId.get(owner) : undefined;
  const who = (held && !held.disabled ? held.email : undefined) ?? (await stewardAt(ctx.dbRead, orgId, e, scope ?? e.tree[0]?.id)) ?? (await anAdmin(ctx.dbRead, orgId));
  return { ...(who ? { who } : {}), why };
}

/** The people whose whole name or address stands in the words, longest name first; never whoever asks. */
function peopleIn(text: string, everyone: readonly HeldPerson[], but: string | undefined): HeldPerson[] {
  const said = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}@.+_'-]+/gu, ' ').replace(/[.'-]+(?= |$)/g, '')} `;
  const has = (name: string | null): boolean => !!name && said.includes(` ${name.trim().toLowerCase()} `);
  return everyone.filter((x) => !x.disabled && x.id !== but && (has(x.email) || (!!x.displayName && /\S\s+\S/.test(x.displayName.trim()) && has(x.displayName)))).sort((a, b) => (b.displayName ?? '').length - (a.displayName ?? '').length);
}

/** Where a request with these words belongs, for the person who asks, or for one who sends it on for its asker. */
export async function routeFor(ctx: AppContext, p: Principal, d: Draft, on?: SentOn): Promise<Route> {
  const text = (d.body ?? '').slice(0, BODY_CHARS);
  const [[title, body], e, held] = await Promise.all([stemsOf(ctx.dbRead, [d.title, text]), estate(ctx.dbRead, p.orgId), spaces(ctx.dbRead, p.orgId)]);
  const asked: Asked = { title: title!, body: body! };
  let doorless: Thing | undefined;
  for (const t of telling([...asked.title, ...asked.body]).length ? about(asked, e.things) : []) {
    for (const step of steps(t, e, held)) {
      const doors = await Promise.all(step.map(async (w) => ({ w, is: await door(ctx, p, w, on) })));
      const open = doors.find((x) => x.is === 'open');
      if (open) return { pick: await routed(ctx, p, open.w, t.rule, whyOf(t, open.w), on?.asker) };
      const shut = doors.find((x) => x.is === 'shut')?.w;
      // The right team is found, and this person may not ask it: a team of another space would only have to send it back.
      if (shut) return { ask: levelOf(shut.level) === 'restricted' ? await askInstead(ctx, p.orgId, e, `${cap(t.name)} is looked after by a team that takes no requests from you.`, t.grant?.owner ?? t.scope) : await askInstead(ctx, p.orgId, e, `${whyOf(t, shut)} It takes no requests from you.`, t.scope, shut.owner_user_id) };
    }
    doorless ??= t;
  }
  const folk = peopleIn(`${d.title} ${text}`, (await people(ctx.dbRead, p.orgId)).everyone, on ? on.asker : p.userId);
  for (const x of folk) {
    const own = held.rows.find((w) => w.kind === 'personal' && w.owner_user_id === x.id && !w.disabled_at);
    if (own && (await door(ctx, p, own, on)) === 'open') return { pick: await routed(ctx, p, own, 'person', `What you wrote names ${x.displayName ?? x.email}, and you may ask them directly.`, on?.asker) };
  }
  if (doorless) return { ask: await askInstead(ctx, p.orgId, e, `What you wrote names ${doorless.name}, and no space takes requests for it.`, doorless.grant?.owner ?? doorless.scope) };
  return { ask: await askInstead(ctx, p.orgId, e, 'Nothing you wrote names a topic or a team this hub knows.') };
}

/** Where it belongs, and every place this person may ask, to pick another. */
export async function routeWithPlaces(ctx: AppContext, p: Principal, d: Draft): Promise<Route & { readonly places: readonly AskPlace[] }> {
  const [route, places] = await Promise.all([routeFor(ctx, p, d), placesToAsk(ctx, p)]);
  return { ...route, places };
}

/** Where an open request its team would send on belongs, by its own words, and every other space it may go to. */
export async function routeItem(ctx: AppContext, p: Principal, key: string): Promise<Route & { readonly places: readonly AskPlace[] }> {
  const f = await findItem(ctx, p, key);
  if (!isRequest(f.kind.definition)) throw badRequest(`${f.item.key} is no request; only a request is sent on`);
  const here = f.kind.address.slice(0, f.kind.address.indexOf('/'));
  const asker = askerBeside(p, f.item.askerId);
  const [route, places] = await Promise.all([routeFor(ctx, p, { title: f.item.title, body: await bodyOf(ctx, f.item) }, { asker }), placesToAsk(ctx, p)]);
  // A person the sender manages takes only what the sender asked: into a person's own space goes what its asker may file there.
  return { ...route, places: places.filter((x) => x.slug !== here && (!x.person || asker === p.userId)) };
}

/** The end of an answer that picks nothing: whom to ask, and how to pick a space by hand. */
export const askText = (a: AskInstead): string => `${a.why} Ask ${a.who ?? 'a Platform admin'} where it belongs`;

/** The space a filing with no space named goes to; one that fits none is refused with whom to ask, and nothing is filed. */
export async function routeToFile(ctx: AppContext, p: Principal, d: Draft): Promise<Routed> {
  if (!d.title.trim()) throw badRequest('a request needs a title: say what it asks in a short sentence');
  const { pick, ask } = await routeFor(ctx, p, d);
  if (pick) return pick;
  throw badRequest(`nothing was filed: ${askText(ask!)}, or file it in a space you pick: vantage_read request lists the ones that take a request from you (guide#where-a-request-goes)`);
}

/** Where a draft belongs and what answers it there already, as an agent reads it before it files. It files nothing. */
export async function routeText(ctx: AppContext, p: Principal, query: string): Promise<string> {
  const d = draftOf(query);
  if (!d.title) throw badRequest('say what the request asks: its title on the first line, and its body under it');
  const { pick, ask } = await routeFor(ctx, p, d);
  if (!pick) return `No space fits, and nothing was filed. ${askText(ask!)}. Tell the person you act for, or file it in a space they pick: vantage_read request lists the ones that take a request from them (guide#where-a-request-goes)`;
  const lane = pick.lane ? ` They ask there in the lane ${pick.lane.name}, ${pick.lane.weigh ? 'where a request is weighed before anyone accepts it' : 'where a request goes straight to a yes or a no'}.` : '';
  return [
    `It belongs in ${pick.name} (request/${pick.space}): ${pick.why}${lane}`,
    await answersText(ctx, p, pick.space, query),
    'or write it at the address request, and the hub files it where it belongs. To send it elsewhere, write it at the space the person picks',
  ].join('\n');
}
