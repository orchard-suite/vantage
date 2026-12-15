/**
 * The widgets that point at one thing (VAN-5058 point 5, VAN-5059 point
 * 2): an item, a program, and an Orrery saved query, each as the reader
 * sees it now. A thing the reader may not open, or that is gone, says so
 * in place, and the dashboard still draws. The Orrery widget shows the
 * query's rows as Orrery shows them to the reader, and opens the query in
 * Orrery.
 */
import type { OrreryRows, PinnedItem, TodayProgram, Unread } from '../../../hub/src/web/today-model.ts';
import { isUnread } from '../../../hub/src/web/today-model.ts';
import { WIDGETS, type WidgetKind, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { Icon, type IconName } from '../kit/icon.tsx';
import { Time } from '../kit/time.tsx';
import { whenText } from '../../../hub/src/day.ts';
import { named } from '../lib/people.ts';
import { Head } from './frame.tsx';
import { GRADE, Split } from './instruments.tsx';

/** What a widget says when it cannot show its thing. */
export function Missing({ kind, size, icon, why }: { readonly kind: WidgetKind; readonly size: WidgetSize; readonly icon: IconName; readonly why: string }) {
  return (
    <section className={`wg wg-ins wg-pin wg-${kind} wg-${size}`} aria-label={WIDGETS[kind].name}>
      <Head kind={kind} size={size} icon={icon} />
      <p className="wg-miss">
        <Icon name="warn" size={14} />
        {why}
      </p>
    </section>
  );
}

const pct = (n: number): string => `${Math.round(n * 100)}%`;

export function ItemWidget({ data, size }: { readonly data: PinnedItem | Unread; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="item" size={size} icon="flag" why={data.missing} />;
  const met = data.criteria?.filter((c) => c.met).length ?? 0;
  return (
    <section className={`wg wg-ins wg-pin wg-item wg-${size}`} aria-label={`${data.key} ${data.title}`}>
      <Head kind="item" size={size} icon="flag" title={`${data.kindName} ${data.key}`} more={{ href: data.href, text: 'Open' }} />
      <a className="wg-pt" href={data.href}>
        {data.title}
      </a>
      <p className="wg-pst">
        <span className={`wg-cls c-${data.cls}`}>{data.state}</span>
        {data.turn ? <span>{named(data.turn)}</span> : null}
      </p>
      {data.goal ? (
        <div className={`wg-pbar${data.goal.behind ? ' behind' : ''}`} role="img" aria-label={`${pct(data.goal.progress)} done${data.goal.pace !== undefined ? `, ${pct(data.goal.pace)} expected by now` : ''}${data.goal.behind ? ', behind pace' : ''}`}>
          <i style={{ width: pct(data.goal.progress) }} />
          {data.goal.pace !== undefined ? <b style={{ left: pct(data.goal.pace) }} /> : null}
        </div>
      ) : null}
      {size === 'm' && data.criteria?.length ? (
        <div className="wg-body">
          <p className="wg-crh">{`Done when: ${met} of ${data.criteria.length} met`}</p>
          <ul className="wg-crit">
            {data.criteria.map((c, i) => (
              <li key={i} className={c.met ? 'met' : undefined}>
                <Icon name={c.met ? 'check' : 'minus'} size={13} />
                <span>{c.text}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export function ProgramWidget({ data, size }: { readonly data: TodayProgram | Unread; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="program" size={size} icon="program" why={data.missing} />;
  const open = data.split['not-started'] + data.split['in-progress'];
  return (
    <section className={`wg wg-ins wg-pin wg-program wg-${size}`} aria-label={data.name}>
      <Head kind="program" size={size} icon="program" title={data.name} more={{ href: data.href, text: 'Open' }} />
      <p className="wg-pst">
        <span className={`wg-grade g-${GRADE[data.grade]}`}>{data.grade}</span>
        <span>{data.why || (open ? `${open} open, ${data.split.done} done` : 'Nothing open')}</span>
      </p>
      {size === 'm' ? (
        <div className="wg-body">
          <Split s={data.split} />
        </div>
      ) : null}
    </section>
  );
}

export function OrreryWidget({ data, size }: { readonly data: OrreryRows | Unread; readonly size: WidgetSize }) {
  if (isUnread(data)) return <Missing kind="orrery" size={size} icon="table" why={data.missing} />;
  const cut = data.kept - data.rows.length;
  return (
    <section className={`wg wg-ins wg-pin wg-orrery wg-${size}`} aria-label={data.title}>
      <Head kind="orrery" size={size} icon="table" title={data.title} count={data.kept} {...(data.href ? { more: { href: data.href, text: 'Open in Orrery' } } : {})} />
      {data.rows.length ? (
        <div className="wg-tbl" tabIndex={0} role="region" aria-label={`${data.title}, ${data.kept} rows`}>
          <table>
            <thead>
              <tr>
                {data.columns.map((c) => (
                  <th key={c.id} scope="col">
                    {c.title}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.key}>
                  {r.values.map((v, i) => (
                    <td key={i}>{data.columns[i]?.time && v ? <Time at={v}>{whenText(v)}</Time> : v}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="wg-miss">Nothing matches it now.</p>
      )}
      {cut > 0 ? (
        data.href ? (
          <a className="wg-all" href={data.href}>
            {`${cut} more in Orrery`}
            <Icon name="right" size={12} />
          </a>
        ) : (
          <p className="wg-all">{`${cut} more in Orrery`}</p>
        )
      ) : null}
    </section>
  );
}
