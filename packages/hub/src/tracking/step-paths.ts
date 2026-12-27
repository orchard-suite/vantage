/**
 * A step is only for a presence (ORC-2007). An act an action in the
 * estate's catalog does is an approval: the agent asks for the action's
 * run, and its approval goes to the person, who presses Approve once. So
 * the step door reads the actions the step's person may run, as Orrery
 * lists them for them, and refuses a step whose title names one, with the
 * action to ask for in its place. The title alone says the act: a body's
 * many words share enough with some action to refuse a fair step. It reads them through the catalog's
 * `for=`, never with a reach of the hub's own (ORC-1031).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { orreryActions } from '../widgets/orrery-actions.ts';

/** Words that say nothing about which act a step or an action is. */
const FILLER: ReadonlySet<string> = new Set(['the', 'and', 'for', 'with', 'into', 'from', 'this', 'that', 'your', 'you', 'its', 'our', 'their', 'them', 'then', 'run', 'runs', 'please', 'once', 'now', 'all', 'any', 'one', 'new', 'via', 'using', 'use', 'when', 'where', 'what', 'who']);

/** A text's words that can name an act: lowercase, three letters or more, a plain plural folded to its one. */
export function actWords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return new Set(words.filter((w) => w.length >= 3 && !FILLER.has(w)).map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)));
}

/** The share of an action's title a step must name, and the fewest words it must share. */
const SHARE = 0.6;
const SHARED_MIN = 2;

/** The action whose title a step's title names, most closely, or nothing. */
export function actionFor<A extends { readonly title: string }>(step: string, actions: readonly A[]): A | undefined {
  const said = actWords(step);
  let best: { readonly a: A; readonly share: number } | undefined;
  for (const a of actions) {
    const named = actWords(a.title);
    if (named.size < SHARED_MIN) continue;
    const shared = [...named].filter((w) => said.has(w)).length;
    const share = shared / named.size;
    if (shared >= SHARED_MIN && share >= SHARE && (!best || share > best.share)) best = { a, share };
  }
  return best?.a;
}

/**
 * The steps an action does, each with the action, for the person the
 * agent acts for. A hub that reads no catalog, or a catalog that does not
 * answer, refuses nothing: the presence rule alone holds then.
 */
export async function actionSteps(ctx: AppContext, p: Principal, steps: readonly { readonly title: string }[]): Promise<{ readonly title: string; readonly action: { readonly id: string; readonly title: string } }[]> {
  if (!steps.length) return [];
  let actions: { readonly id: string; readonly title: string }[];
  try {
    // The list names each action's section after its title; the act is in the title alone.
    actions = (await orreryActions(ctx, p)).map((a) => ({ id: a.id, title: a.title.replace(/\s*\([^)]*\)$/, '') }));
  } catch (err) {
    ctx.log.warn('step.actions.unread', { error: err instanceof Error ? err.message : String(err) });
    return [];
  }
  return steps.flatMap((s) => {
    const action = actionFor(s.title, actions);
    return action ? [{ title: s.title, action }] : [];
  });
}
