/**
 * The line that says a chat went on with another model, or another level
 * of thought: what answered before, and what answers now. It names the
 * model each turn ran on, never the pick, so it says only what happened.
 */
import { claudeName } from '../../../../hub/src/sprout/model-name.ts';
import type { Effort } from '../../../../hub/src/sprout/contract.ts';
import { EFFORT_LABELS } from './effort.ts';

/** What a turn ran on: its model's id, empty where its host never said, and the level picked for it. */
interface Ran {
  readonly model: string;
  readonly level?: Effort | undefined;
}

/** A model as a person reads it: a family's bare name with its capital. */
const nameOf = (model: string): string => claudeName(model) ?? (/^[a-z]+$/.test(model) ? model.charAt(0).toUpperCase() + model.slice(1) : model);

/** Whether two ids are two models. A host may say a family's name, such as opus, before it knows which of the family runs. */
const differ = (a: string, b: string): boolean => (claudeName(a) && claudeName(b) ? nameOf(a) !== nameOf(b) : !a.includes(b) && !b.includes(a));

/** From which to which, or nothing where both ran on the same. */
export function switchedLine(from: Ran | undefined, to: Ran): string | undefined {
  if (!from || !to.model) return undefined;
  const [model, level] = [differ(from.model, to.model), from.level !== to.level];
  if (!model && !level) return undefined;
  const say = (r: Ran): string => [...(model ? [nameOf(r.model)] : []), ...(level ? [`${r.level ? EFFORT_LABELS[r.level] : 'Default'} thinking`] : [])].join(', ');
  return `${say(from)} → ${say(to)}`;
}
