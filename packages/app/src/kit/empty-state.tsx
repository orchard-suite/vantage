/**
 * What an empty spot says (VAN-5066 point 1), the same everywhere: what
 * would be here, how it fills, and one act. A question hands the chief of staff,
 * or Sprout's open conversation, the words for the person to send; a page is a link. The
 * words are the estate's (`shell.empty`), so a widget, a home page, and a
 * space's page never write their own. `failed` says the read did not come
 * back, in plain words, never the error itself.
 */
import { CHIEF_SPOTS, type EmptySpot } from '../../../hub/src/widgets/empty.ts';
import { WIDGETS, type WidgetKind } from '../../../hub/src/widgets/kinds.ts';
import { meets } from '../../../hub/src/widgets/needs.ts';
import { AskChief } from '../frame/ask-chief.tsx';
import { dock } from '../frame/dock-store.ts';
import { useFrame } from '../lib/frame.ts';
import { Icon } from './icon.tsx';

/** Whether a widget kind applies to the reader yet; one they showed anyway draws its empty state until it does. */
export const useApplies = (kind: WidgetKind): boolean => meets(WIDGETS[kind].need, useFrame().shell.facts);

const HANDS = "Puts the question in Sprout's open conversation, for you to send.";

export function EmptyState({ spot, failed = false, size = 'm', primary = false }: { readonly spot: EmptySpot; readonly failed?: boolean; readonly size?: 's' | 'm' | 'l'; /** Its act is what the whole page is for. */ readonly primary?: boolean }) {
  const w = useFrame().shell.empty[spot];
  if (failed)
    return (
      <p className={`es es-${size} es-failed`} role="status">
        <Icon name="warn" size={14} />
        {w.failed}
      </p>
    );
  const act = w.act;
  return (
    <div className={`es es-${size}`}>
      <p className="es-what">{w.what}</p>
      <p className="es-start">{w.start}</p>
      {act ? (
        'ask' in act && CHIEF_SPOTS.has(spot) ? (
          <AskChief ask={act.ask} size={13}>
            {act.label}
          </AskChief>
        ) : 'ask' in act ? (
          <button type="button" className="btn sm" title={HANDS} onClick={() => dock.handOver(act.ask)}>
            <Icon name="chat" size={13} />
            {act.label}
          </button>
        ) : (
          <a className={primary ? 'btn primary' : 'btn sm'} href={act.href}>
            {act.label}
            {primary ? null : <Icon name="right" size={12} />}
          </a>
        )
      ) : null}
    </div>
  );
}
