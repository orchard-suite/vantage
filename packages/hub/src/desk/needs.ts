/**
 * What a Desk act needs before it can land (VANR-392, VAN-5039): the
 * move's `needs` in the kind, less what the item already meets, as inputs
 * the card shows. Nothing here names a kind or a move: a choice label is
 * a choice, an owner is a person, a scope is a scope, a link is a key. A
 * need no card can meet (a Done when list, an answered unknown) is said in
 * one line, and the act waits on it, so no press ends in a refusal the
 * card could have known.
 */
import type { AppContext } from '../context.ts';
import type { Found } from '../tracking/access.ts';
import type { LabelType } from '../../../model/src/schema-labels.ts';
import type { Ground } from '../tracking/ground.ts';
import { unmetNeeds, type Members } from '../tracking/gate.ts';
import { listScopes, workspaceScopes } from '../scopes/repo.ts';
import { scopeSetting } from '../scopes/setting.ts';
import { suggestionOn } from '../tracking/suggest.ts';

/** One value the card asks for, named by the need it meets. */
export type NeedInput = (
  | { readonly need: string; readonly kind: 'label'; readonly name: string; readonly title: string; readonly type: LabelType; readonly choices?: readonly string[] }
  | { readonly need: 'owner'; readonly kind: 'owner'; readonly title: string; readonly options: readonly Option[] }
  | { readonly need: 'scope'; readonly kind: 'scope'; readonly title: string; readonly options: readonly Option[] }
  | { readonly need: string; readonly kind: 'link'; readonly rel: string; readonly title: string }
) & { readonly suggested?: Suggested };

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
  /** Needs the card cannot meet, in plain words; while any is here, the act waits. */
  readonly elsewhere: readonly string[];
  /** Who proposed the values filled in, the item it may repeat, and what it could not tell (VANR-391). */
  readonly suggestion?: { readonly by: string; readonly duplicate?: string; readonly unsure?: string; /** The note it wrote for the move: its analysis and why it picks it (VAN-3134). */ readonly note?: string };
}

const ELSEWHERE: Readonly<Record<string, string>> = {
  criteria: 'a Done when list, written on its page',
  ticked: 'every line of its Done when ticked with its evidence',
  answered: 'every unknown it waits on answered or dropped',
  revision: 'the version of the content it is about',
  aligned: "an alignment: it is weighed against what the program wrote down first",
  cited: 'the line it goes against, quoted',
};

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

/** One need as the card meets it, or the words for one it cannot. */
async function inputOf(ctx: AppContext, f: Found, need: string): Promise<NeedInput | string | 'note'> {
  const alts = need.split('|');
  if (alts.includes('note')) return 'note';
  const n = alts.find((a) => a === 'owner' || a === 'scope' || a.startsWith('label:') || a.startsWith('link:')) ?? alts[0]!;
  if (n === 'owner') return { need: 'owner', kind: 'owner', title: 'Owner', options: await owners(ctx, f) };
  if (n === 'scope') return { need: 'scope', kind: 'scope', title: 'Scope', options: await scopes(ctx, f) };
  if (n.startsWith('label:')) {
    const l = f.kind.definition.labels.find((x) => x.name === n.slice(6));
    if (!l) return `the label ${n.slice(6)}`;
    return { need: n, kind: 'label', name: l.name, title: l.title ?? l.name.charAt(0).toUpperCase() + l.name.slice(1), type: l.type, ...(l.choices ? { choices: l.choices } : {}) };
  }
  if (n.startsWith('link:')) return { need: n, kind: 'link', rel: n.slice(5), title: LINK_TITLE[n.slice(5)] ?? `Its ${n.slice(5)} link` };
  return ELSEWHERE[n] ?? n;
}

/** What the move to `to` needs that the item does not meet, as the card asks for it. */
export async function needsOf(ctx: AppContext, f: Found, to: string, members: Members, ground: Ground): Promise<ActNeeds | undefined> {
  const def = f.kind.definition;
  const move = def.moves.find((m) => m.from === f.item.state && m.to === to);
  if (!move) return undefined;
  const unmet = unmetNeeds(def, move, f.item, f.caller, members, ground);
  const g = await suggestionOn(ctx.dbRead, f.item);
  const mine = g?.to === to ? g : undefined;
  if (!unmet.length && !mine) return undefined;
  const inputs: NeedInput[] = [];
  const elsewhere: string[] = [];
  let note = false;
  for (const n of unmet) {
    const i = await inputOf(ctx, f, n);
    const v = mine && typeof i === 'object' ? mine.values[i.need] : undefined;
    if (i === 'note') note = true;
    else if (typeof i === 'string') elsewhere.push(i);
    else inputs.push(v !== undefined ? { ...i, suggested: { value: String(v), why: mine!.why[i.need] ?? '' } } : i);
  }
  // Every move takes a note, so the agent's analysis rides along on one that needs none too.
  const said = mine?.values['note'];
  const suggestion = mine ? { by: mine.by, ...(typeof said === 'string' ? { note: said } : {}), ...(mine.duplicate ? { duplicate: mine.duplicate } : {}), ...(mine.unsure ? { unsure: mine.unsure } : {}) } : undefined;
  return { inputs, note, elsewhere, ...(suggestion ? { suggestion } : {}) };
}
