/**
 * An Orrery report on a dashboard (VAN-5064 point 3): small, its newest
 * edition's headline numbers; medium, its newest editions; large, its two
 * newest side by side. Every edition opens in Orrery, the report's home.
 */
import { calendarDay, dayOf } from '../../../hub/src/day.ts';
import { WebLink } from '../kit/web-link.tsx';
import { isUnread, type OrreryReport, type ReportEdition, type Unread } from '../../../hub/src/web/today-model.ts';
import type { WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { Time } from '../kit/time.tsx';
import { Head } from './frame.tsx';
import { Headline } from './panel.tsx';
import { Missing } from './pinned.tsx';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** An edition by the period it covers, a month in words, else the day it was published. */
function editionName(e: ReportEdition): string {
  const m = e.period ? /^(\d{4})-(\d{2})$/.exec(e.period) : null;
  if (m) return `${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
  return e.period ?? calendarDay(dayOf(e.at));
}

function EditionLink({ e }: { readonly e: ReportEdition }) {
  const name = editionName(e);
  return e.href ? (
    <WebLink href={e.href}>
      {name}
    </WebLink>
  ) : (
    <span>{name}</span>
  );
}

function Newest({ e }: { readonly e: ReportEdition }) {
  return (
    <>
      <Headline stats={e.numbers} />
      <p className="rp-of">
        <EditionLink e={e} />
        {', published '}
        <Time at={e.at}>{calendarDay(dayOf(e.at))}</Time>
      </p>
    </>
  );
}

function Editions({ editions }: { readonly editions: readonly ReportEdition[] }) {
  return (
    <ul className="oa-list">
      {editions.map((e) => (
        <li key={e.number} className="oa-row rp-row">
          <span className="rp-name">
            <EditionLink e={e} />
          </span>
          <Time at={e.at}>{calendarDay(dayOf(e.at))}</Time>
          {e.summary ? <span className="rp-said">{e.summary}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function SideBySide({ newer, older }: { readonly newer: ReportEdition; readonly older: ReportEdition }) {
  return (
    <div className="rp-wrap">
      <table className="rp-side">
        <thead>
          <tr>
            <td />
            <th scope="col">
              <EditionLink e={older} />
            </th>
            <th scope="col">
              <EditionLink e={newer} />
            </th>
          </tr>
        </thead>
        <tbody>
          {newer.numbers.map((n, i) => (
            <tr key={`${n.caption ?? ''}${i}`}>
              <th scope="row">{n.caption}</th>
              <td>{older.numbers[i]?.text ?? 'None'}</td>
              <td>{n.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ReportWidget({ data, size }: { readonly data: OrreryReport | Unread; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="report" size={size} icon="page" why={data.missing} />;
  const [newer, older] = data.editions;
  const more = data.compare ? { href: data.compare, text: 'Compare in Orrery' } : data.href ? { href: data.href, text: 'Open in Orrery' } : undefined;
  return (
    <section className={`wg wg-ins wg-pin wg-report wg-${size}`} aria-label={data.title}>
      <Head kind="report" size={size} icon="page" title={data.title} {...(more ? { more } : {})} />
      {!newer ? (
        <p className="oa-what">Nothing published yet.</p>
      ) : size === 's' ? (
        <Newest e={newer} />
      ) : size === 'l' && older ? (
        <SideBySide newer={newer} older={older} />
      ) : (
        <Editions editions={data.editions} />
      )}
    </section>
  );
}
