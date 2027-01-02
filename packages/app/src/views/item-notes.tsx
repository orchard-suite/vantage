/**
 * The notes of an item on its page (VAN-5017): a fold like the page's
 * others, whose line says what waits even while it is open, over the notes
 * every page draws. The agents' turns open to what each of their tries
 * brought. What the reader has not seen is held here, over the fold, so a
 * fold shut and opened again still marks it.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { RequestSide } from '../../../hub/src/web/public-item.ts';
import { Notes, useSince } from '../kit/notes.tsx';
import { MyChats } from './item-chats.tsx';
import { Fold } from './item-fold.tsx';
import { SendHelp } from './item-help.tsx';
import { Runs } from './item-runs.tsx';
import { SendOn } from './item-send-on.tsx';

type Ran = NonNullable<NonNullable<ItemModel['agents']>['runs']>;

/** The agents' work in a line: its tries, or, where a run worked it with no claim, the run at work now, else the last to stop. */
export function workLine(p: Pick<Ran, 'rounds' | 'total' | 'lane'>): { readonly head: string; readonly at: string } {
  if (p.rounds[0] || !p.lane) return { head: `${p.total} ${p.total === 1 ? 'try' : 'tries'}`, at: p.rounds[0]?.at ?? '' };
  const working = p.lane.runs.find((r) => r.state === 'working');
  const last = working ?? [...p.lane.runs].sort((a, b) => b.end.localeCompare(a.end))[0];
  return last ? { head: `${working ? 'At work now:' : 'Last worked by'} ${last.title}`, at: working ? last.start : last.end } : { head: '', at: '' };
}

export function ItemNotes({ m, ask }: { readonly m: ItemModel; readonly ask?: RequestSide | undefined }) {
  const n = m.notes;
  const since = useSince(m.key, n.since);
  const p = m.agents?.runs;
  const ran = p && (p.rounds.length || p.lane?.runs.length) ? p : undefined;
  return (
    <Fold id="activity" anchor="notes" title="Notes" n={n.rows.filter((r) => r.group !== 'work').length} right={n.says} stays holds={['activity', 'runs', 'history', 'for-agent', ...n.rows.map((r) => r.anchor)]} lead={<MyChats itemKey={m.key} />}>
      <Notes
        m={n}
        since={since}
        under={
          <>
            {ask?.help ? <SendHelp api={m.api} help={ask.help} /> : null}
            {ask?.sendOn ? <SendOn item={m.key} /> : null}
          </>
        }
        work={ran ? { ...workLine(ran), body: <Runs p={ran} /> } : undefined}
      />
    </Fold>
  );
}
