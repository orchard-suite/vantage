/**
 * How a builder's work went, under the title of its conversation (VAN-5106):
 * the pulse its item's card draws, the lane alone. `named` says the job, the
 * item, and whether it is at work over the lane, where the title does not.
 * Any other conversation has none.
 */
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { Pulse, useStretches } from '../../kit/stretches.tsx';
import { Mark } from '../list/row-parts.tsx';

export function BuilderPulse({ of, named = false }: { readonly of: ConversationSummary | undefined; readonly named?: boolean }) {
  const mark = of?.mark?.works === 'start' ? of.mark : undefined;
  const all = useStretches(mark?.key, undefined, of?.state);
  if (!mark || (!named && !all.length)) return null;
  return (
    <div className="sdock-pulse" data-builder-pulse={mark.key}>
      {named ? (
        <span className="sdock-mark">
          <Mark mark={mark} />
          {of?.state === 'working' ? <span className="text-accent-ink">Working</span> : null}
        </span>
      ) : null}
      <Pulse all={all} size="chat" />
    </div>
  );
}
