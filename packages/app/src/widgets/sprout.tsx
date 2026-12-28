/**
 * The chief of staff on Today (VAN-5057 point 3), beside the next ask: what
 * it is doing, its news, and one button for the time of day, which sends in
 * one press. The questions beside it come from the page's own numbers and
 * only fill the message box. It shows the reader's own chief of staff on
 * any board.
 */
import { useContext, useMemo } from 'react';
import type { WidgetData } from '../../../hub/src/web/today-model.ts';
import type { WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import type { ChiefLine, ChiefNews } from '../../../hub/src/sprout/chief-news-shape.ts';
import { dayOf } from '../../../hub/src/day.ts';
import { todayOf } from '../chat/list/sections.ts';
import { CHIEF } from '../chat/list/list-row.tsx';
import { useConversationList } from '../chat/list/use-list.ts';
import { ChiefHead, NewsLines, OpenPill } from '../frame/chief-news.tsx';
import { dock } from '../frame/dock-store.ts';
import { useChiefNews } from '../frame/use-chief-news.ts';
import { Icon } from '../kit/icon.tsx';
import { CustomizeContext, Head } from './frame.tsx';

/** The hour, on the reader's clock, from which the day is being closed. */
const LATE = 16;

interface Lead {
  readonly label: string;
  /** What the press sends. */
  readonly say: string;
}

const START: Lead = { label: 'Start my day', say: 'Start my day. Read my Inbox and my journal, tell me what waits on me, and say what to do first.' };
const CATCH_UP: Lead = { label: 'Catch me up', say: 'Catch me up. What shipped, what is stuck, and what needs me now?' };
const WRAP_UP: Lead = { label: 'Wrap up my day', say: 'Wrap up my day. What got done, what is left, and what should start tomorrow?' };

/** The button for the moment: the day not begun, under way, or late. */
export function leadAt(hour: number, started: boolean): Lead {
  return hour >= LATE ? WRAP_UP : started ? CATCH_UP : START;
}

/** What the chief of staff is doing, in one line: work under way first, then what its day brought. */
export function chiefSays(o: { readonly started: boolean; readonly loading: boolean; readonly working: number; readonly late: boolean; readonly news: ChiefNews | undefined }): string {
  const n = (what: ChiefLine['what']): number => o.news?.lines.filter((l) => l.what === what).length ?? 0;
  const [shipped, stopped] = [n('shipped'), n('stopped')];
  if (o.loading) return 'Reading its day';
  if (!o.started) return 'Not started today';
  if (o.working && !o.late) return `Working on ${o.working} ${o.working === 1 ? 'thing' : 'things'}`;
  const brought = [shipped ? `${shipped} shipped` : '', stopped ? `${stopped} stopped` : ''].filter(Boolean).join(', ');
  if (!brought) return o.working ? `Working on ${o.working} ${o.working === 1 ? 'thing' : 'things'}` : 'No news yet today';
  return shipped ? brought.replace('shipped', 'shipped today') : `${brought} today`;
}

/** Opens today's conversation with the keys in its message box, whether or not the dock was open. */
function tell(): void {
  dock.open(null);
  requestAnimationFrame(() => document.querySelector<HTMLElement>('.sdock [contenteditable=true],.sdock textarea')?.focus());
}

export function ChiefWidget({ data, size }: { readonly data: WidgetData['sprout']; readonly size: WidgetSize }) {
  const editing = useContext(CustomizeContext) !== undefined;
  const { conversations, loading } = useConversationList();
  const chief = useMemo(() => todayOf(conversations, dayOf()), [conversations]);
  const news = useChiefNews(chief);
  const hour = new Date().getHours();
  const late = hour >= LATE;
  const lead = leadAt(hour, chief !== undefined);
  const asks = late ? ['What starts tomorrow?'] : data.questions.slice(0, 2);
  return (
    <section className={`wg wg-sprout wg-${size}`} id="chief" aria-label={CHIEF}>
      {editing ? <Head kind="sprout" size={size} icon="briefcase" /> : null}
      <div className="chf-card">
        <ChiefHead sub={chiefSays({ started: chief !== undefined, loading: loading && !chief, working: data.working, late, news })}>
          <OpenPill onOpen={() => dock.open(null)} />
        </ChiefHead>
        {news?.lines.length ? <NewsLines lines={news.lines} /> : null}
        <div className="chf-acts">
          <button type="button" className="chf-lead" title="Sends it to your chief of staff now." onClick={() => dock.sendChief(lead.say)}>
            {lead.label}
          </button>
          {asks.map((q) => (
            <button key={q} type="button" className="chf-q" title="Puts the question in your chief of staff's chat, for you to send." onClick={() => dock.toChief(q)}>
              {q}
            </button>
          ))}
        </div>
        <button type="button" className="chf-tell" onClick={tell}>
          Tell your chief of staff
          <Icon name="right" size={13} />
        </button>
      </div>
    </section>
  );
}
