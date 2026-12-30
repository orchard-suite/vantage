/**
 * One press for a set (desk-set.ts): the new work it becomes is filed once,
 * then each request the reader kept sends its own pick, as its own card
 * would, through the hub's one gate. A pick the hub refuses stays with why,
 * and the rest go. Pure but for `post`, so the card in the browser runs it.
 */
import { NEW_WORK } from '../tracking/request-set-shape.ts';
import { missingOf, needsBatch, type Act, type NeedValues, type SetItem } from './desk-stage-model.ts';

/** The work the set becomes, as the reader leaves it on the card. */
export interface SetWork {
  readonly value: string;
  /** The title it is filed with, when it is new. */
  readonly title: string;
}

/** One request's pick as it is sent. */
export interface SetPick {
  readonly item: SetItem;
  readonly act: Act;
  readonly note: string;
  /** What the pick needs besides the work the set shares. */
  readonly vals: NeedValues;
}

type Result = { readonly status: string; readonly key?: string; readonly line: string };
export type PostBatch = (actions: readonly Record<string, unknown>[]) => Promise<readonly Result[]>;

/** What a set filed and linked so far, kept while its card stands: a second press files nothing twice. */
export interface SetSent {
  /** The new work, by the type and title it was filed with. */
  made?: { readonly as: string; readonly key: string };
  /** The requests that work already links. */
  readonly linked: Set<string>;
}

/** The act the agent picked for a request; none when it picked none that is open. */
export const pickedOf = (i: SetItem): Act | undefined => i.acts.find((a) => a.needs?.suggestion);

/** Whether a pick takes the work the set shares. */
export const takesWork = (a: Act): boolean => a.needs?.inputs.some((i) => i.kind === 'work') ?? false;

/** A pick's own inputs: everything it needs but the work, which the set says once. */
export const ownNeeds = (a: Act): Act => (a.needs ? { ...a, needs: { ...a.needs, inputs: a.needs.inputs.filter((i) => i.kind !== 'work') } } : a);

/** What still keeps a pick from being sent, in words; none when it can go. */
export function lacks(p: SetPick, work: SetWork): string | undefined {
  const m = missingOf(ownNeeds(p.act), p.vals);
  if (m.inputs.length) return `needs ${m.inputs.join(', and ')}`;
  if (p.act.needsNote && !p.note.trim()) return 'needs a note';
  if (takesWork(p.act) && (!work.value || (work.value.startsWith(NEW_WORK) && !work.title.trim()))) return 'needs the work it becomes';
  return undefined;
}

const asText = (e: unknown): string => (e instanceof Error && e.message ? e.message : 'That did not go through.');

/** Sends every pick, and says for each request why it did not go; `landed` is told of each as it goes. */
export async function sendSet(picks: readonly SetPick[], set: { readonly need: string; readonly work: SetWork }, sent: SetSent, post: PostBatch, landed: (p: SetPick) => void, newKey: () => string = () => crypto.randomUUID()): Promise<Map<string, string>> {
  const refused = new Map<string, string>();
  const title = set.work.title.trim();
  const files = set.work.value.startsWith(NEW_WORK) && picks.some((p) => takesWork(p.act));
  let made: string | undefined;
  let why = 'The work it becomes was not filed.';
  if (files) {
    const as = JSON.stringify([set.work.value, title]);
    if (sent.made?.as !== as) {
      try {
        const [r] = await post([{ verb: 'put', key: `${newKey()}:file`, kind: set.work.value.slice(NEW_WORK.length), title, body: set.need }]);
        if (!r?.key || r.status === 'refused') throw new Error(r?.line);
        sent.made = { as, key: r.key };
        sent.linked.clear();
      } catch (e) {
        why = `The work it becomes was not filed: ${asText(e)}`;
      }
    }
    made = sent.made?.as === as ? sent.made.key : undefined;
  }
  for (const p of picks) {
    const { key: item } = p.item;
    const work = takesWork(p.act);
    if (work && files && !made) {
      refused.set(item, why);
      continue;
    }
    const key = newKey();
    const links = work && made && !sent.linked.has(item) ? [{ verb: 'link', key: `${key}:link:came-from`, item: made, rel: 'came-from', target: item }] : [];
    try {
      const results = await post([...links, ...needsBatch(p.act, item, p.note.trim(), { ...p.vals, ...(work ? { work: set.work.value } : {}) }, key).actions]);
      if (links.length && results[0]?.status !== 'refused') sent.linked.add(item);
      const no = results.find((r) => r.status === 'refused');
      if (no) throw new Error(no.line);
      landed(p);
    } catch (e) {
      refused.set(item, asText(e));
    }
  }
  return refused;
}
