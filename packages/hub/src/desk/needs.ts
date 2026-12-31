/**
 * What a Desk act needs before it can land (VANR-392, VAN-5039): the
 * move's `needs` in the kind, less what the item already meets, as inputs
 * the card shows. Nothing here names a kind or a move: a choice label is
 * a choice, an owner is a person, a scope is a scope, a link is a key, and
 * a Done when list is lines of text, started from what the body says. A
 * need no card can meet (an answered unknown, ticked lines) is a page
 * need: it names its fix, and the act waits on it, so no press ends in a
 * refusal the card could have known.
 */
import type { AppContext } from '../context.ts';
import type { Found } from '../tracking/access.ts';
import type { LabelType } from '../../../model/src/schema-labels.ts';
import { approversLeft } from '../tracking/approval-read.ts';
import type { Ground } from '../tracking/ground.ts';
import { moveNeeds, unmetNeeds, type Members } from '../tracking/gate.ts';
import { asked, setsWords } from '../tracking/move-form.ts';
import { bodyOf } from '../tracking/item-turn.ts';
import { listScopes, workspaceScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { suggestionOn } from '../tracking/suggest.ts';
import { WORK_ROOTS } from '../tracking/request-set.ts';

/** One value the card asks for, named by the need it meets. */
export type NeedInput = (
  | { readonly need: string; readonly kind: 'label'; readonly name: string; readonly title: string; readonly type: LabelType; readonly choices?: readonly string[] }
  | { readonly need: 'owner'; readonly kind: 'owner'; readonly title: string; readonly options: readonly Option[] }
  | { readonly need: 'scope'; readonly kind: 'scope'; readonly title: string; readonly options: readonly Option[] }
  | { readonly need: string; readonly kind: 'link'; readonly rel: string; readonly title: string }
  /** The work a request becomes (VAN-3155): `new:<kind>` files it in one of `kinds`, linked came-from the request; a key or `ticket:<connector>#<key>` names work that exists, as its proof. */
  | { readonly need: 'work'; readonly kind: 'work'; readonly title: string; readonly kinds: readonly Option[] }
  /** Its Done when list, one line each; `base` is the body the lines join, so a body changed since is refused, never overwritten. */
  | { readonly need: 'criteria'; readonly kind: 'criteria'; readonly title: string; readonly base: string }
) & {
  readonly suggested?: Suggested;
  /** What the item holds for it now, as the input's value. */
  readonly value?: string;
  /** The move's form shows it, and the move goes without it (VAN-3175 point 5). */
  readonly optional?: true;
};

/** The needs only the item's own page meets. Each names its fix, so a card never shows one without the step that meets it. */
export type PageNeedName = 'ticked' | 'answered' | 'revision' | 'aligned' | 'approved' | 'cited';

/** A need only the item's page meets: what it is, in a line and in a few words, and the step that meets it. */
export interface PageNeed {
  readonly need: string;
  readonly words: string;
  readonly short: string;
  /** The step that meets it, as a button says it. */
  readonly fix: string;
  /** The part of the item's page where it is met, as its anchor. */
  readonly section?: string;
}

/** A value proposed for a need (VANR-391), which the card fills in and its reader may change. */
export interface Suggested {
  readonly value: string;
  readonly why: string;
}

export interface Option {
  readonly value: string;
  readonly name: string;
}

/** What an act needs: inputs on the card, a note, and what only the item's own page can give. */
export interface ActNeeds {
  readonly inputs: readonly NeedInput[];
  readonly note: boolean;
  /** Its form asks for a note, which the move goes without. */
  readonly says?: true;
  /** What the move itself sets on the item, in words. */
  readonly sets?: string;
  /** Needs the card cannot meet, each with its fix; while any is here, the act waits. */
  readonly elsewhere: readonly PageNeed[];
  /** The move's needs the item meets already, in a few words each. */
  readonly met: readonly string[];
  /** Who proposed the values filled in, the item it may repeat, and what it could not tell (VANR-391). */
  readonly suggestion?: { readonly by: string; readonly duplicate?: string; readonly unsure?: string; /** The note it wrote for the move: its analysis and why it picks it (VAN-3134). */ readonly note?: string };
}

const PAGE: Readonly<Record<PageNeedName, Omit<PageNeed, 'need'>>> = {
  ticked: { words: 'every line of its Done when ticked with its evidence', short: 'every line ticked', fix: 'Tick its Done when', section: 'criteria' },
  answered: { words: 'everything it waits on answered, done, or dropped', short: 'what it waits on answered', fix: 'Answer what it waits on', section: 'frontier' },
  revision: { words: 'the version of the content it is about', short: 'its version', fix: 'Name the version' },
  aligned: { words: 'an alignment: it is weighed against what the program wrote down first', short: 'an alignment', fix: 'Weigh it against the program', section: 'alignment' },
  approved: { words: 'a yes from everyone who approves it', short: 'its approvers said yes', fix: 'See who it waits for' },
  cited: { words: 'the line it goes against, quoted', short: 'the line quoted', fix: 'Quote the line it goes against', section: 'alignment' },
};

const pageNeed = (n: string): PageNeed => (n in PAGE ? { need: n, ...PAGE[n as PageNeedName] } : { need: n, words: n, short: n, fix: 'Add it on its page' });

/** The title of a Done when input. */
const DONE_WHEN = 'Done when';

/**
 * What a body says done is, where it says it in a sentence and not as a
 * list ("Done when built and shipped."): the words after it, as one line
 * to start the list from. A body with a Done when heading says it as a list.
 */
export function doneWhenSaid(body: string): string | undefined {
  if (/^#{1,2} done when\b/im.test(body)) return undefined;
  const m = /(?:^|[.!?]\s+|\n)done when:?\s+([^.\n]+)/i.exec(body);
  const words = m?.[1]?.trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : undefined;
}

/** What a link need asks for, in a person's words: the item, never its key. */
const LINK_TITLE: Readonly<Record<string, string>> = { duplicates: 'The item it repeats', 'part-of': 'The item it is part of', 'waits-on': 'The item it waits on', relates: 'A related item', decision: 'The decision behind it', 'came-from': 'Where it came from', follows: 'The goal it carries on' };

/** The people an owner may be: the reader, then everyone the workspace grants by name, and its owner. */
async function owners(ctx: AppContext, f: Found): Promise<Option[]> {
  const rows = await ctx.dbRead.query<{ id: string; email: string; name: string }>(
    `select u.id, u.email, coalesce(nullif(u.display_name, ''), u.email) as name from users u
      where u.org_id = $1 and u.disabled_at is null and u.email is not null
        and (u.id in (select subject_id from grants where workspace_id = $2 and subject_kind = 'user') or u.id = (select owner_user_id from workspaces where id = $2))
      order by 2 limit 50`,
    [f.item.orgId, f.item.workspaceId],
  );
  return [{ value: 'me', name: 'You' }, ...rows.filter((r) => r.id !== f.caller.userId).map((r) => ({ value: r.email, name: r.name }))];
}

/** The scopes an item may serve, its workspace's own first. */
async function scopes(ctx: AppContext, f: Found): Promise<Option[]> {
  const [all, byWorkspace] = await Promise.all([listScopes(ctx.dbRead, f.item.orgId, (await scopeSetting(ctx.dbRead, f.item.orgId)).source), workspaceScopes(ctx.dbRead, f.item.orgId)]);
  const own = byWorkspace.get(f.item.workspaceId);
  const options = all.map((s) => ({ value: s.id, name: s.name }));
  return own ? [...options.filter((o) => o.value === own), ...options.filter((o) => o.value !== own)] : options;
}

/** The kinds of work in a request's space that its work may be filed as (VAN-3155). */
async function workKinds(ctx: AppContext, f: Found): Promise<Option[]> {
  const rows = await ctx.dbRead.query<{ address: string; name: string }>('select address, name from item_kinds where workspace_id = $1 and root = any($2::text[]) order by address', [f.item.workspaceId, WORK_ROOTS]);
  return rows.map((r) => ({ value: r.address, name: r.name }));
}

/** One need as the card meets it, or the words for one it cannot. */
async function inputOf(ctx: AppContext, f: Found, need: string, ground: Ground): Promise<NeedInput | PageNeed | 'note'> {
  const alts = need.split('|');
  if (alts.includes('note')) return 'note';
  const n = alts.find((a) => a === 'owner' || a === 'scope' || a.startsWith('label:') || a.startsWith('link:')) ?? alts[0]!;
  if (n === 'owner') return { need: 'owner', kind: 'owner', title: 'Owner', options: await owners(ctx, f) };
  if (n === 'scope') return { need: 'scope', kind: 'scope', title: 'Team or program', options: await scopes(ctx, f) };
  if (n.startsWith('label:')) {
    const l = f.kind.definition.labels.find((x) => x.name === n.slice(6));
    if (!l) return pageNeed(`the label ${n.slice(6)}`);
    return { need: n, kind: 'label', name: l.name, title: l.title ?? l.name.charAt(0).toUpperCase() + l.name.slice(1), type: l.type, ...(l.choices ? { choices: l.choices } : {}) };
  }
  if (n.startsWith('link:')) return { need: n, kind: 'link', rel: n.slice(5), title: LINK_TITLE[n.slice(5)] ?? `Its ${n.slice(5)} link` };
  if (n === 'work') return { need: 'work', kind: 'work', title: 'The work it becomes', kinds: await workKinds(ctx, f) };
  if (n === 'criteria' && !f.kind.definition.owner) {
    const base = await bodyOf(ctx, f.item);
    const said = doneWhenSaid(base);
    return { need: 'criteria', kind: 'criteria', title: DONE_WHEN, base, ...(said ? { suggested: { value: said, why: 'From its description. Put each line on its own row.' } } : {}) };
  }
  const left = n === 'approved' && ground.approval ? approversLeft(ground.approval) : '';
  return left ? { ...pageNeed(n), words: `a yes from ${left}` } : pageNeed(n);
}

/** A need in a few words, for the list of what a move has. */
function shortOf(f: Found, n: string): string | undefined {
  const x = n.split('|').find((a) => a !== 'note');
  if (!x) return undefined;
  if (x === 'owner') return 'an owner';
  if (x === 'scope') return 'a scope';
  if (x === 'criteria') return 'a Done when list';
  if (x === 'work') return 'the work it became';
  if (x.startsWith('label:')) return (f.kind.definition.labels.find((l) => l.name === x.slice(6))?.title ?? x.slice(6)).toLowerCase();
  if (x.startsWith('link:')) return (LINK_TITLE[x.slice(5)] ?? `its ${x.slice(5)} link`).toLowerCase();
  return pageNeed(x).short;
}

/** What the item holds for a field now, as its input's value: a label as text, a scope by its id, an owner as the choices name one. */
async function heldIn(ctx: AppContext, f: Found, i: NeedInput): Promise<string | undefined> {
  if (i.kind === 'label') return f.item.labels[i.name] === undefined ? undefined : String(f.item.labels[i.name]);
  if (i.kind === 'scope') return f.item.scope ?? undefined;
  const o = i.kind === 'owner' ? f.item.owner : null;
  if (!o) return undefined;
  if (o.kind === 'user' && o.id === f.caller.userId) return 'me';
  const rows = await ctx.dbRead.query<{ value: string | null }>(o.kind === 'user' ? 'select email as value from users where id = $1' : "select 'team:' || slug as value from teams where id = $1", [o.id]);
  return rows[0]?.value ?? undefined;
}

/** An input filled in with what the item holds, which is always among its choices, so a form never changes a value by leaving it out. */
async function withHeld(ctx: AppContext, f: Found, i: NeedInput): Promise<NeedInput> {
  const value = await heldIn(ctx, f, i);
  if (value === undefined) return i;
  if ((i.kind === 'owner' || i.kind === 'scope') && !i.options.some((o) => o.value === value)) return { ...i, value, options: [...i.options, { value, name: value }] };
  return { ...i, value };
}

/** What the move to `to` asks for, as a card or a form shows it: the fields the move's form shows and each need the item does not meet, filled in with what the item holds. Nothing to ask, no answer. */
export async function needsOf(ctx: AppContext, f: Found, to: string, members: Members, ground: Ground): Promise<ActNeeds | undefined> {
  const def = f.kind.definition;
  // A pair proof and a person both draw is the person's move here: proof makes its own.
  const pair = def.moves.filter((m) => m.from === f.item.state && m.to === to);
  const move = pair.find((m) => !(m.who ?? []).includes('proof')) ?? pair[0];
  if (!move) return undefined;
  const unmet = unmetNeeds(def, move, f.item, f.caller, members, ground);
  const g = await suggestionOn(ctx.dbRead, f.item);
  const mine = g?.to === to ? g : undefined;
  // The fields of its form the item's needs do not name: shown, and the move goes without them where it does not need them.
  const shown = asked(move, []).filter((n) => !unmet.some((u) => u.split('|').includes(n)));
  if (!unmet.length && !shown.length && !mine) return undefined;
  const inputs: NeedInput[] = [];
  const elsewhere: PageNeed[] = [];
  let note = false;
  const must = moveNeeds(def, move, f.item, f.caller, members);
  // A form's own fields stand in the order the kind names them, each other need after.
  const named = asked(move, []);
  const at = (n: string): number => {
    const i = named.findIndex((x) => n.split('|').includes(x));
    return i < 0 ? named.length : i;
  };
  // A label every new item names is never cleared, so a form that shows its value keeps one there.
  const kept = (n: string): boolean => def.labels.some((l) => l.required && n === `label:${l.name}` && f.item.labels[l.name] !== undefined);
  const all = [...unmet, ...shown.filter((x) => x !== 'note')].sort((a, b) => at(a) - at(b));
  for (const n of all) {
    const need = unmet.includes(n);
    const got = await inputOf(ctx, f, n, ground);
    const i = typeof got === 'object' && 'kind' in got ? { ...(await withHeld(ctx, f, got)), ...(need || must.includes(n) || kept(n) ? {} : { optional: true as const }) } : got;
    const v = mine && typeof i === 'object' ? mine.values[i.need] : undefined;
    if (i === 'note') note = true;
    else if (!('kind' in i)) elsewhere.push(i);
    else inputs.push(v !== undefined ? { ...i, suggested: { value: String(v), why: mine!.why[i.need] ?? '' } } : i);
  }
  // Every move takes a note, so the agent's analysis rides along on one that needs none too.
  const said = mine?.values['note'];
  const suggestion = mine ? { by: mine.by, ...(typeof said === 'string' ? { note: said } : {}), ...(mine.duplicate ? { duplicate: mine.duplicate } : {}), ...(mine.unsure ? { unsure: mine.unsure } : {}) } : undefined;
  const met = must.filter((n) => !unmet.includes(n)).flatMap((n) => shortOf(f, n) ?? []);
  const sets = setsWords(move);
  return { inputs, note, ...(shown.includes('note') ? { says: true as const } : {}), ...(sets ? { sets } : {}), elsewhere, met, ...(suggestion ? { suggestion } : {}) };
}
