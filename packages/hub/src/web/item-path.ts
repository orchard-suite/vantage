/**
 * The path to an item's done as its page draws it beside the forecast
 * (VAN-3182): the person steps first, then each lane with its steps in the
 * order they run, in agent time. path.ts works it out; `#path` reads the
 * same answer as text.
 */
import { minutesText } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Found } from '../tracking/access.ts';
import { HIDDEN, LANE_STEPS, PATH_LANES, looseName, pathFor, personLine } from '../tracking/path.ts';
import type { PathLine, StepWhy } from '../tracking/path-plan.ts';
import { escapeHtml } from './html.ts';
import { itemUrl } from './work-views.ts';

export interface PathStepView {
  readonly key?: string;
  readonly url?: string;
  readonly title: string;
  readonly state: string;
  readonly cls: 'not-started' | 'in-progress';
  readonly why: StepWhy;
  /** When it ends from now, likely, in agent time. */
  readonly ends: string;
}

export interface PathView {
  /** "4 steps in 2 lanes, after 1 person step" */
  readonly head: string;
  /** Its finish and its whole work, in agent time. */
  readonly time: string;
  /** Steps only a person takes, as HTML with their links; `act` marks one its person does (approve, answer, rule, hand out), not a wait. */
  readonly person: readonly { readonly html: string; readonly act: boolean }[];
  readonly lanes: readonly { readonly name: string; readonly url?: string; readonly note: string; readonly steps: readonly PathStepView[]; readonly more: number }[];
  readonly moreLanes: number;
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** The path for the item page, or none for an item with nothing before it. */
export async function pathView(ctx: AppContext, p: Principal, f: Found): Promise<PathView | undefined> {
  const { path, items } = await pathFor(ctx, p, f);
  if (path.done) return undefined;
  const steps = path.lanes.reduce((n, l) => n + l.steps.length, 0);
  // An item alone in its lane, with no person step, has no path worth drawing: its forecast says it.
  if (steps <= 1 && !path.person.length) return undefined;
  const link = (id: string): string => {
    const it = items.get(id);
    return it?.visible ? `<a href="${escapeHtml(itemUrl(it.workspace, it.key))}">${escapeHtml(it.title)}</a>` : escapeHtml(HIDDEN);
  };
  const lineLink = (l: PathLine): string => (l.top ? `<a href="${escapeHtml(itemUrl(l.top.workspace, l.top.key))}">${escapeHtml(l.top.title)}</a>` : escapeHtml(looseName(l)));
  return {
    head: `${plural(steps, 'step')} in ${plural(path.lanes.length, 'lane')}${path.person.length ? `, after ${plural(path.person.length, 'person step')}` : ''}`,
    time: `Done ${minutesText(path.likely)} to ${minutesText(path.late)} of agent time after the lanes move; ${minutesText(path.work)} of work in all.`,
    person: path.person.map((s) => ({ html: personLine(s, link, lineLink, escapeHtml), act: s.kind !== 'held' && s.kind !== 'day' })),
    lanes: path.lanes.slice(0, PATH_LANES).map((l) => ({
      ...(l.line?.top ? { name: l.line.top.title, url: itemUrl(l.line.top.workspace, l.line.top.key) } : { name: l.line ? looseName(l.line).replace(/^the /, 'The ') : 'In no initiative' }),
      note: l.line ? `${l.line.running ? 'Running' : 'Not handed out'}, ${l.line.limit ? `${l.line.limit} at a time` : 'no limit'}` : 'Its own lane',
      steps: l.steps.slice(0, LANE_STEPS).map((s) => {
        const it = items.get(s.id)!;
        return {
          ...(it.visible ? { key: it.key, url: itemUrl(it.workspace, it.key), title: it.title } : { title: HIDDEN }),
          state: it.state,
          cls: it.started ? ('in-progress' as const) : ('not-started' as const),
          why: s.why,
          ends: minutesText(s.likely),
        };
      }),
      more: Math.max(0, l.steps.length - LANE_STEPS),
    })),
    moreLanes: Math.max(0, path.lanes.length - PATH_LANES),
  };
}
