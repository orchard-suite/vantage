/**
 * What one person's agent starts with (VAN-5048), as an administrator sees
 * it: the very stack that agent loads (sprout/stack.ts), for their chat,
 * their chief of staff, or a builder that works for them, in any space.
 * No word of the person's own is ever in it, and neither is the hash that
 * stands for its version: only how long it is (VAN-2038). A space's words
 * are there for a reader who may open that space.
 */
import { BUDGET } from '@vantage/mcp';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { accessibleWorkspaces } from '../../authz.ts';
import { cardsOf, cardText } from '../../cards/fields.ts';
import { pointersTold } from '../../cards/told.ts';
import { audit } from '../../audit.ts';
import { forbidden, notFound } from '../../http.ts';
import { personPrincipal } from '../../models/desk.ts';
import { readPrefs } from '../../prefs/repo.ts';
import { can } from '../../roles.ts';
import { declaredBuilders } from '../../sprout/named-builders.ts';
import { countOwn } from '../../sprout/own-words.ts';
import { chiefNow } from '../../sprout/skills/chief.ts';
import { builderStack, personStack, type Stack } from '../../sprout/stack.ts';
import type { StackPart } from '../../sprout/stack-text.ts';
import { factsText } from '../../sprout/stack-who.ts';
import { shedEntries } from '../../toolshed/handed.ts';
import { clockText } from '../changes-data.ts';
import { spaceName } from '../library.ts';
import { BUILDER, CHIEF } from './paths.ts';
import type { PersonPick, PersonStack, PersonWords, StackPiece } from './person-shape.ts';
import { ORG, OWN, PERSONAS, sourceOf, SPACES, treeOf, unitsOf } from './reads.ts';

interface Where extends PersonPick {
  /** The reader may open it, so its words may show. */
  readonly open: boolean;
}

/** Where an agent of theirs may work: each team space they may open, and each area of one the reader may open too, so no area is named to somebody it hides from. */
export async function wheresFor(ctx: AppContext, reader: Principal, id: string): Promise<readonly Where[]> {
  const as = await personPrincipal(ctx.dbRead, id);
  const none: Where = { value: '', label: 'In no space', open: true };
  if (!as) return [none];
  const [theirs, mine] = await Promise.all([accessibleWorkspaces(ctx.dbRead, as), accessibleWorkspaces(ctx.dbRead, reader)]);
  const open = new Set(mine.map((w) => w.id));
  const named = new Map(theirs.map((w) => [w.id, spaceName(w, id)]));
  const all = theirs.filter((w) => !w.disabled_at && (w.kind === 'team' || (w.area_of !== null && w.owner_user_id === null && open.has(w.id))));
  return [none, ...all.map((w): Where => ({ value: w.slug, label: w.area_of ? `${named.get(w.area_of) ?? w.slug}: ${w.area_name}` : named.get(w.id)!, open: open.has(w.id) })).sort((a, b) => a.label.localeCompare(b.label))];
}

/** The stack of the agent asked for: a chat where none is said. */
async function stackOf(ctx: AppContext, orgId: string, as: Principal, agent: string, space: string): Promise<Stack> {
  const at = space ? { space } : {};
  if (!agent) return personStack(ctx, as, at);
  if (agent === CHIEF) return personStack(ctx, as, { ...at, chief: await chiefNow(ctx, orgId) });
  const name = agent.startsWith(BUILDER) ? agent.slice(BUILDER.length) : '';
  if (!name || !(await declaredBuilders(ctx, orgId)).some((b) => b.name === name)) throw notFound(`the agent ${agent}`);
  return builderStack(ctx, as, name, at);
}

export async function personReads(ctx: AppContext, reader: Principal, id: string, o: { readonly agent?: string | undefined; readonly at?: string | undefined } = {}): Promise<PersonStack> {
  const budget = BUDGET.standing.stack;
  const as = await personPrincipal(ctx.db, id);
  if (!as || as.orgId !== reader.orgId) return { budget, total: 0, parts: [], from: [] };
  const where = o.at ? (await wheresFor(ctx, reader, id)).find((w) => w.value === o.at) : undefined;
  if (o.at && !where) throw notFound('that space, or one of theirs');
  const [stack, entries, scopes] = await Promise.all([stackOf(ctx, reader.orgId, as, o.agent ?? '', o.at ?? ''), shedEntries(ctx, reader.orgId), treeOf(ctx.dbRead, reader.orgId)]);
  const unit = unitsOf(scopes);
  const layered = entries.some((e) => e.layer);
  const held = stack.handed.entries.map((e) => entries.find((x) => x.name === e.pack) ?? { name: e.pack, unit: e.pack, above: [], layer: undefined });
  /** The organization's own entry stands with the organization's words. */
  const isRoot = (e: (typeof held)[number]): boolean => !e.above.length && !e.layer && (unit(e.unit)?.top ?? false);
  const entryOf = (layer: string): string | undefined => (layered ? held.find((e) => e.layer === layer)?.name : held.find((e) => e.name === layer)?.name);
  const pieceOf = (x: StackPart): StackPiece => {
    const said = { layer: x.layer, chars: x.text.length };
    switch (x.layer) {
      case 'estate': return { ...said, source: ORG, name: x.name, version: x.version, text: x.text };
      case 'persona': return { ...said, source: PERSONAS, name: x.name, version: x.version, text: x.text };
      case 'domain': {
        const entry = entryOf(x.name);
        return { ...said, ...(entry ? { source: sourceOf(entry) } : {}), name: x.name, version: x.version, text: x.text };
      }
      case 'space':
      case 'area': return { ...said, source: SPACES, name: where?.label ?? x.name, ...(where?.open ? { version: x.version, text: x.text } : { shut: true as const }) };
      // Neither their words nor the hash of them: how long they are is all an administrator gets here.
      case 'person': return { ...said, source: OWN, name: x.name };
      case 'role': return { ...said, name: x.name, text: x.text };
    }
  };
  return {
    budget,
    total: stack.parts.reduce((n, x) => n + x.text.length, 0),
    parts: stack.parts.map(pieceOf),
    from: [...new Set(held.map((e) => (isRoot(e) ? ORG : sourceOf(e.name))))],
  };
}

/** What a card's title says of somebody else. */
const THEIRS: Readonly<Record<string, string>> = { 'About me': 'About them', 'How to talk to me': 'How to talk to them', 'My work': 'Their work', 'My week': 'Their week' };

/** A card's text without its first heading, where that says its title again. */
function withoutHead(text: string, title: string): string {
  const [first = '', ...rest] = text.trim().split('\n');
  return first.replace(/^#+\s*/, '') === title && first.startsWith('#') ? rest.join('\n').trim() : text.trim();
}

/**
 * Opens a person's own words to an administrator (VAN-2038 point 7): a
 * System or Platform admin alone, in their own name, and each opening is a
 * line of the log with the reader on it.
 */
export async function openWords(ctx: AppContext, reader: Principal, id: string, now = new Date()): Promise<PersonWords> {
  if (!can(reader, 'people', 'act')) throw forbidden("only a System admin or a Platform admin opens a person's own instructions; how long they are is on the page");
  const as = await personPrincipal(ctx.db, id);
  if (!as || as.orgId !== reader.orgId) throw notFound('that person');
  await audit(ctx.db, ctx.log, { orgId: reader.orgId, who: reader.userId, what: 'words.read_as', surface: reader.surface, target: `user:${id}`, details: { about: id } });
  const prefs = await readPrefs(ctx.db, id);
  const { form, lines } = await pointersTold(ctx, as, prefs);
  const facts = factsText(prefs['person.facts']);
  await countOwn(ctx, id);
  return {
    at: clockText(now),
    parts: [
      ...(facts ? [{ title: 'Facts about them', text: facts }] : []),
      ...cardsOf(form).flatMap((c) => {
        const title = THEIRS[c.title] ?? c.title;
        const text = withoutHead(cardText(c, prefs['sprout.cards'][c.id], form) ?? '', title);
        return text ? [{ title, text }] : [];
      }),
      ...(prefs['sprout.instructions'].trim() ? [{ title: 'Note', text: prefs['sprout.instructions'].trim() }] : []),
      ...(lines.length ? [{ title: 'What Vantage adds', text: lines.join('\n') }] : []),
    ],
  };
}
