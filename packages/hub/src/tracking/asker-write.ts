/**
 * What the first asker changes on their own request without writing its space
 * (VAN-3155 point 12): its title, its words, and whether it is open. The
 * part of the body written for the agent is the team's, so it is kept as it
 * stands under whatever the asker writes above it, and is never shown to
 * one who reads the request in public.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe, type Db } from '../db/db.ts';
import { stakeholderText } from '../filers.ts';
import { badRequest, forbidden } from '../http.ts';
import { inOwnSpace } from '../workspace-by-id.ts';
import { notesAsAsker, ownsAsk, requireAuthor, requireNotStake, type Found } from './access.ts';
import { publicBody, teamBody, type AudienceEvent } from './audience.ts';
import { editBody } from './body.ts';
import { membersOf, namedBy } from './gate.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { isOwner } from './owner.ts';
import { isOpen, typeNamed } from './request-types.ts';
import type { ItemState, LabelValue } from './state.ts';
import { commit, saveBody, type PutInput, type WriteAnswer } from './write.ts';

const WORDS: ReadonlySet<keyof PutInput> = new Set(['item', 'kind', 'ref', 'title', 'body', 'edits', 'private', 'copied', 'byHub']);

/** Whether a new item is filed open: a request whose type is open, unless its asker keeps it private. */
export function opensNew(def: KindDef, labels: Readonly<Record<string, unknown>>, keep: boolean | undefined): boolean {
  if (rootOf(def) !== 'request') {
    if (keep !== undefined) throw badRequest(`private belongs to a request; a ${def.name} is read by the people of its space`);
    return false;
  }
  const type = typeNamed(def, labels['type']);
  if (keep === false && !type?.open) throw badRequest(`${type ? `type ${type.name} is private` : 'a request with no type is private'}, so it is not filed open`);
  return type?.open === true && keep !== true;
}

/** Refuses to open a request in a person's own space: what their manager asks of them is read by the two of them alone (VAN-3155 point 19). */
export async function refuseOpenAsk(db: Db, workspaceId: string, keep: boolean | undefined): Promise<void> {
  if (keep === false && (await inOwnSpace(db, workspaceId))) throw badRequest("a request to a person stays private: it is in their own space, and only they and their manager read it");
}

/** The event that opens a request or makes it private, or none when it already stands so. Its asker does either; its owner and its space's writers only make it private. */
export function openedEvent(f: Found, s: ItemState, keep: boolean | undefined): Extract<AudienceEvent, { type: 'opened' }> | undefined {
  if (keep === undefined) return undefined;
  const def = f.kind.definition;
  if (rootOf(def) !== 'request') throw badRequest(`private belongs to a request; ${s.key} is a ${f.kind.name}, read by the people of its space`);
  if (keep) {
    if (!ownsAsk(f) && !isOwner(s.owner, f.caller)) requireAuthor(f);
    return s.open ? { type: 'opened', open: false } : undefined;
  }
  if (isOpen(def, s)) return undefined;
  requireNotStake(f);
  if (!ownsAsk(f)) throw forbidden(`only the person who first asked for ${s.key} opens it to everyone who may file here`);
  const type = typeNamed(def, s.labels['type']);
  if (!type?.open) throw badRequest(`${s.key} stays private: ${type ? `its type, ${type.name}, is private` : 'it has no type yet'}`);
  return { type: 'opened', open: true };
}

/** What a change asks for beyond an asker's own words; a label sent as it stands is no change. */
const beyondWords = (f: Found, input: PutInput): string[] => [
  ...(Object.keys(input) as (keyof PutInput)[]).filter((k) => input[k] !== undefined && !WORDS.has(k) && k !== 'labels'),
  ...Object.entries(input.labels ?? {}).filter(([k, v]) => (f.item.labels as Readonly<Record<string, LabelValue | undefined>>)[k] !== (v ?? undefined)).map(([k]) => `label ${k}`),
];

/** Whether a change is its asker's to their own request, rather than a writer's of the space; a public reader has no other way in. */
export const ownChange = (f: Found, input: PutInput): boolean => f.publicly === true || (rootOf(f.kind.definition) === 'request' && ownsAsk(f) && f.caller.role !== 'author' && !beyondWords(f, input).length);

/** An asker's change to their own request: the fields they may set, in one event the history shows. */
export async function changeOwn(ctx: AppContext, p: Principal, f: Found, input: PutInput, key: string | undefined): Promise<WriteAnswer> {
  requireNotStake(f);
  if (!ownsAsk(f)) throw forbidden(notesAsAsker(f) ? `the words of ${f.item.key} are the first asker's to change; add yours in a note` : `you read ${f.item.key} and change nothing in it; its words are its asker's to change`);
  const def = f.kind.definition;
  const other = beyondWords(f, input);
  if (other.length) throw forbidden(`you change the title, the words, and whether ${f.item.key} is private; its ${other.join(', ')} ${other.length === 1 ? 'is' : 'are'} its team's to set${f.caller.stakes ? `; ${stakeholderText(f.caller.stakes)}` : ''}`);
  if (input.body !== undefined && input.edits) throw badRequest('send the body or edits to it, not both');
  if ((input.body !== undefined || input.edits) && def.owner) throw badRequest(`${f.item.key} is kept by ${def.owner}; the hub holds no body for it`);
  const members = await membersOf(ctx.db, p.orgId, def);
  return commit({ ctx, p, key, plain: true }, f.item.id, async (tx, before) => {
    const s = before!;
    const set: { title?: string; bodyId?: string } = {};
    if (input.title !== undefined && input.title.trim() !== s.title) set.title = input.title.trim();
    if (input.body !== undefined || input.edits) {
      const whole = (s.bodyId ? (await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text : undefined) ?? '';
      // What stands under the agent's heading is read by the team alone, so a public reader's words replace what is above it.
      const theirs = f.publicly ? publicBody(whole) : whole;
      const words = input.edits ? editBody(s.key, theirs, input.edits) : input.body!;
      const kept = teamBody(whole);
      if (f.publicly && teamBody(words)) throw badRequest("a section headed For the agent is the team's to write; say it in your own words above, or in a note");
      const next = f.publicly && kept ? `${words.trimEnd()}\n\n${kept}` : words;
      if (words !== theirs) set.bodyId = await saveBody(tx, p.orgId, s.id, next);
    }
    const opened = openedEvent({ ...f, item: s }, s, input.private);
    const what = [...(set.title !== undefined ? ['title'] : []), ...(set.bodyId ? ['body'] : []), ...(opened ? [opened.open ? 'open' : 'private'] : [])];
    return {
      events: [...(Object.keys(set).length ? [{ id: s.id, data: { type: 'changed' as const, ...set } }] : []), ...(opened ? [{ id: s.id, data: opened }] : [])],
      line: what.length ? `saved ${s.key} (${what.join(', ')})` : `unchanged: ${s.key}`,
      key: s.key,
      named: (x) => namedBy(def, x, members),
    };
  });
}
