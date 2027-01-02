/**
 * What holds a reply to whoever asked until a person sends it (VAN-3163
 * point 4). A note on a request becomes public in one place: a write's
 * events, here, before any of them is kept. So no job's words, no tool,
 * and no key an agent was handed gets one past it.
 *
 * Two things hold a reply. Someone outside the organization asked, and no
 * person is there to say it: then nothing an agent wrote reaches them
 * before a person's Send. Or the request's type names who approves its
 * replies, and then a person's words wait for their yes too. A reply held
 * is kept as a draft: a note for the team. What an agent would say to
 * someone outside any other way (a question, a new title, a file) is
 * refused, with the draft as the way to say it. The hub's own fixed lines
 * go out as ever.
 */
import { ownHand } from '../badges/did.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { forbidden, type HttpError } from '../http.ts';
import { askersOf, isAsker } from './asker-shape.ts';
import { publicBody } from './audience.ts';
import { kindById, type KindDef } from './kinds.ts';
import { AUDIENCE_NOW } from './note-sql.ts';
import { typeNamed } from './request-types.ts';
import { isRequest } from './risk.ts';
import type { EventData, ItemState } from './state.ts';
import { stateById } from './store.ts';
import type { Commit, Pending } from './write.ts';

/** Why a reply waits for a Send: someone outside the organization asked and no person wrote it, or its type names who approves its replies. */
export type Held = 'outside' | 'approvers';

/** Whether a person is at their own browser, signed in: the only one who sends a draft. Never an agent, a run, a key, an app, a rule, or someone viewing as them. */
export const byHand = (p: Principal): boolean => ownHand(p) && p.surface === 'browser' && !p.rule && !p.mirror && !p.run && !p.background && !p.importing;

/** Whether someone who asked for a request is outside the organization: known by their address alone. */
export async function outsideAsks(db: Db, s: Pick<ItemState, 'askerId' | 'askers'>): Promise<boolean> {
  const ids = askersOf(s).filter((a) => !a.startsWith('app:'));
  return ids.length > 0 && !!(await maybe(db, 'select 1 as x from users where id = any($1::text[]) and outside limit 1', [ids]));
}

type Writer = Pick<Commit, 'p' | 'plain' | 'byMail'>;

/** What holds a reply this caller writes on a request, or nothing. An asker's own words are theirs to say, whoever reads them. */
export async function heldFor(db: Db, def: KindDef, s: ItemState, c: Writer): Promise<Held | undefined> {
  if (!isRequest(def) || c.p.mirror || c.p.importing) return undefined;
  const own = isAsker(s, c.p.userId);
  if (own && c.plain) return undefined;
  if (!byHand(c.p) && !c.byMail && (await outsideAsks(db, s))) return 'outside';
  if (own && !isAgent(c.p)) return undefined;
  return typeNamed(def, s.labels['type'])?.replyApprovers ? 'approvers' : undefined;
}

/** Whether a question is put to someone who asked for the request. */
const putToAsker = (s: ItemState, d: Extract<EventData, { type: 'asked' }>): boolean => d.to.some((o) => o.kind === 'user' && isAsker(s, o.id));

const isPublic = async (tx: Db, s: ItemState, note: number): Promise<boolean> =>
  (await maybe<{ now: string | null }>(tx, `select coalesce(${AUDIENCE_NOW('e')}, e.data ->> 'audience') as now from item_events e where e.item_id = $1 and e.position = $2`, [s.id, note]))?.now === 'public';

const isDraft = async (tx: Db, s: ItemState, note: number): Promise<boolean> => !!(await maybe(tx, "select 1 as x from item_events where item_id = $1 and position = $2 and data ? 'draft'", [s.id, note]));

const onAsk = (s: ItemState, asked: string): boolean => {
  const q = s.questions.find((x) => x.id === asked);
  return !!q && q.to.some((o) => o.kind === 'user' && isAsker(s, o.id));
};

const DRAFT = 'write it as a draft ("note" with "draft": true), and a person sends it (guide#draft-replies)';

/** Why an event would bring an agent's words to someone outside who asked, or nothing. */
async function reaches(tx: Db, s: ItemState, d: EventData): Promise<string | undefined> {
  switch (d.type) {
    case 'asked':
      return putToAsker(s, d) ? `a question to them is a reply too: ${DRAFT}` : undefined;
    case 'reworded':
      return onAsk(s, d.asked) ? `the question on it is theirs to read, so its words change by a person's hand` : undefined;
    case 'withdrawn':
      return onAsk(s, d.asked) ? 'the question on it was put to them, so a person takes it back' : undefined;
    case 'note-edited':
      return (await isPublic(tx, s, d.note)) ? `note ${d.note} went out to them, so it changes by a person's hand: ${DRAFT}` : undefined;
    case 'note-settled': {
      const root = (await maybe<{ data: EventData }>(tx, 'select data from item_events where item_id = $1 and position = $2', [s.id, d.note]))?.data;
      return (await isPublic(tx, s, d.note)) || (root?.type === 'asked' && putToAsker(s, root)) ? `what came of note ${d.note} is read by them, so a person settles it` : undefined;
    }
    case 'attached':
      return d.audience === 'public' ? 'a file they may open goes with a reply: attach it for the team, and name it on a draft' : undefined;
    case 'changed': {
      if (d.title !== undefined && d.title !== s.title) return 'its title is in every mail they get, so a person changes it';
      if (!d.bodyId) return undefined;
      const [was, now] = await Promise.all([s.bodyId, d.bodyId].map(async (id) => (id ? publicBody((await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [id]))?.text ?? '').trim() : '')));
      return was === now ? undefined : 'what it says above its section for the agent is theirs to read, so a person changes it, or write in that section';
    }
    default:
      return undefined;
  }
}

/** The events a write makes, with each reply that is held kept as a draft. Refuses a note that turns public with no Send, and whatever else would bring an agent's words to someone outside. */
export async function heldEvents(tx: Db, c: Writer, before: ItemState | undefined, events: Pending[]): Promise<{ readonly events: Pending[]; readonly said: string }> {
  const states = new Map<string, { readonly s: ItemState; readonly held: Held | undefined } | undefined>();
  const at = async (id: string): Promise<{ readonly s: ItemState; readonly held: Held | undefined } | undefined> => {
    if (states.has(id)) return states.get(id);
    const s = before?.id === id ? before : await stateById(tx, id);
    const def = s && (await kindById(tx, s.kindId))?.definition;
    const got = s && def && isRequest(def) ? { s, held: await heldFor(tx, def, s, c) } : undefined;
    states.set(id, got);
    return got;
  };
  const answers = events.some((e) => e.data.type === 'answered');
  const out: Pending[] = [];
  let said = '';
  for (const e of events) {
    const d = e.data;
    const on = TOUCHED.has(d.type) && !e.fixed ? await at(e.id) : undefined;
    if (!on) {
      out.push(e);
      continue;
    }
    const { s, held } = on;
    if (d.type === 'note-audience' && d.audience === 'public') {
      if (d.sent ? !byHand(c.p) : held || (await isDraft(tx, s, d.note))) throw notSent(s, d.note);
      out.push(e);
    } else if ((d.type === 'noted' || (d.type === 'moved' && d.note !== undefined)) && d.audience === 'public' && held && !(held === 'approvers' && answers)) {
      const { audience: _, ...rest } = d;
      said = heldSays(held);
      out.push({ ...e, data: { ...rest, draft: true } });
    } else {
      const why = held === 'outside' ? await reaches(tx, s, d) : undefined;
      if (why) throw forbidden(`someone outside the organization asked for ${s.key}, and nothing an agent wrote reaches them before a person sends it; ${why}`);
      out.push(e);
    }
  }
  return { events: out, said };
}

/** The events that may bring words to whoever asked. */
const TOUCHED: ReadonlySet<EventData['type']> = new Set<EventData['type']>(['noted', 'moved', 'note-audience', 'note-edited', 'note-settled', 'asked', 'reworded', 'withdrawn', 'attached', 'changed']);

/** The refusal of a Send by anything but a person's own press. */
export const notSent = (s: Pick<ItemState, 'key'>, note: number): HttpError => forbidden(`note ${note} on ${s.key} goes to whoever asked only when a person presses Send on it, on ${s.key}'s page; no agent, key, or app sends a draft (guide#draft-replies)`);

/** What a writer is told of a reply that was kept as a draft. */
export const heldSays = (held: Held): string => (held === 'outside' ? ', a draft for the team: someone outside the organization asked, so your words go to them when a person presses Send' : ', a draft for the team: its type names who approves a reply, so your words go out once each said yes and a person presses Send');
