/**
 * What a move needs of its item and its mover: whether each need is met,
 * and how a refusal says one that is not. The gate (gate.ts) asks them.
 */
import { approvalSays } from './approval-read.ts';
import type { Ground } from './ground.ts';
import type { ItemState } from './state.ts';

export interface Given {
  readonly note?: string | undefined;
  readonly revision?: string | undefined;
  /** The day the mover attests the work was done, YYYY-MM-DD (VAN-3038). */
  readonly on?: string | undefined;
  /** The item with the values sent with the move laid on it (move-fields.ts): what its needs are judged over, never who may make it. */
  readonly filled?: ItemState | undefined;
  /** The hub starts the action that fulfils it with this very move (VAN-3163): only the move verb does. */
  readonly starts?: true | undefined;
  /** What the item stands on (VAN-0007): its criteria, the unknowns it waits on, and whether it is stale. */
  readonly ground: Ground;
}

/** Whether a move asks for a note, alone or as one of the needs any one of which meets it. */
export const asksNote = (needs: readonly string[] | undefined): boolean => (needs ?? []).some((n) => n.split('|').includes('note'));

/** One need as a refusal says it, and the line for a person. */
export function needWords(n: string, ground: Ground): { readonly why: string; readonly say: string } {
  if (n.startsWith('label:')) return { why: `label ${n.slice(6)} set first (or sent with the move, in labels)`, say: `Set ${n.slice(6)} first.` };
  if (n.startsWith('link:')) return { why: `a ${n.slice(5)} link first`, say: 'Add the link it needs first.' };
  if (n === 'answered') return { why: `everything it waits on approved, answered, done, or dropped first (${ground.unknowns.join(', ')})`, say: 'Answer what it waits on first.' };
  if (n === 'aligned' && ground.alignment) return { why: "its alignment to change first: it was weighed against its program's lines and goes against one (VAN-3151, read <key>#alignment), so its owner rules, then it is weighed again as it then reads", say: 'It goes against a line. Its owner rules first.' };
  if (n === 'approved') return { why: `its approval first (VAN-3155). ${(approvalSays(ground.approval) ?? '').replace(/\.$/, '')}`, say: approvalSays(ground.approval) ?? 'Its approvers answer first.' };
  const words: Readonly<Record<string, { why: string; say: string }>> = {
    note: { why: 'a note', say: 'Add a note first.' },
    revision: { why: 'the content revision it is about', say: 'Add the version first.' },
    owner: { why: 'an owner named first (owner: me, an email, or team:<slug>)', say: 'Set an owner first.' },
    scope: { why: 'a scope named first (scope: <id> from the scope tree)', say: 'Set an area first.' },
    criteria: { why: 'a Done when list first: the bullets under a "## Done when" heading in its body are its criteria', say: 'Say what done looks like first.' },
    aligned: { why: 'an alignment first (VAN-3148): its asker\'s lane in this space is weighed (guide#lanes), so it is weighed against what the program wrote down before this move; guide#alignment says how, and vantage_item {"actions":[{"item":"<key>","align":{"verdict":"fits","brief":"..."}}]} writes it', say: 'Align it first.' },
    work: { why: 'the work it became named first (VAN-3155): file work that links came-from it, or link what exists as its proof (an item, ticket:<connector>#<key>, a commit, or a release)', say: 'Name the work it becomes first.' },
    action: { why: 'to be accepted by itself (VAN-3163): its type is fulfilled by an action, and only the move verb starts it: {"actions":[{"item":"<key>","move":"accepted"}]}', say: 'Accept it on its own page, so its action starts.' },
    cited: { why: 'an alignment against a quoted line first (VAN-3149): a decline an agent makes alone quotes the line and names its record, with align and line', say: 'Quote the line it goes against first.' },
    proof: { why: 'its proof linked first: a commit that names it, or a proof link to what shows it done (an item, ticket:<connector>#<key>, a check, or a release)', say: 'Link its proof first.' },
    ticked: { why: `every line of its Done when ticked with its evidence first (VAN-3135); not yet: ${unticked(ground).join('; ')}`, say: 'Tick every line with its evidence first.' },
  };
  return words[n] ?? { why: n, say: `Add ${n} first.` };
}

/** A need's words with the item's key in the calls they name. */
export const keyed = (w: { readonly why: string; readonly say: string }, key: string): { readonly why: string; readonly say: string } => ({ why: w.why.replaceAll('<key>', key), say: w.say });

/** Whether one need, never a choice of several, is met by the item and what the mover gives. */
export function met(n: string, was: ItemState, given: Given): boolean {
  const item = given.filled ?? was;
  if (n === 'note') return !!given.note?.trim();
  if (n === 'revision') return !!given.revision?.trim();
  if (n === 'owner') return !!item.owner;
  if (n === 'scope') return !!item.scope;
  if (n.startsWith('label:')) return (item.labels[n.slice(6)] ?? '') !== '';
  if (n.startsWith('link:')) return item.links.some((l) => l.rel === n.slice(5));
  if (n === 'criteria') return given.ground.criteria > 0;
  if (n === 'ticked') return unticked(given.ground).length === 0;
  if (n === 'proof') return item.links.some((l) => l.rel === 'proof');
  if (n === 'answered') return given.ground.unknowns.length === 0;
  // Weighed and it fits; unweighed, only an ask from inside the team passes (VAN-3148).
  if (n === 'aligned') return given.ground.alignment ? given.ground.alignment.verdict === 'fits' : !given.ground.outside;
  // Every approver its type names said yes to it as it reads now (VAN-3155 point 8).
  if (n === 'approved') return given.ground.approval?.waits.length === 0;
  // The work a request became (VAN-3155): an item that came from it, or what it names as proof.
  if (n === 'work') return given.ground.became > 0 || item.links.some((l) => l.rel === 'proof');
  if (n === 'action') return given.starts === true;
  if (n === 'cited') return given.ground.alignment?.verdict === 'against' && given.ground.alignment.cited;
  return true;
}

/** The open lines of a Done when that hold up a check (VAN-3135): every one not marked as waiting on a person, as `n. words`. */
export const unticked = (ground: Pick<Ground, 'open'>): string[] => [...ground.open];
