/**
 * A space's parts at their small size, as the column beside its next
 * moves draws them (VAN-5059 point 12): its two weeks in numbers, its
 * lineup by horizon, its goals furthest behind against their pace, what
 * it decided, the scopes under it worst first, and its library in one
 * line. Each reads the page it links to. Titles wrap and never cut.
 */
import type { WidgetData } from '../../../hub/src/web/today-model.ts';
import type { BuiltElsewhere, UnderRow } from '../../../hub/src/web/space-facts.ts';
import { isUnread } from '../../../hub/src/web/today-model.ts';
import { HEALTH_WORD, UNDER_SHOWN, underTitle } from '../../../hub/src/web/overview.ts';
import { plural } from '../../../hub/src/web/library-model.ts';
import { calendarDay } from '../../../hub/src/day.ts';
import { KeyChip } from '../kit/marks.tsx';
import { EmptyState } from '../kit/empty-state.tsx';
import { GoalBars } from './instruments.tsx';
import { Missing } from './pinned.tsx';
import { None, Part } from './space.tsx';
import type { CoverageShown } from '../../../hub/src/estate/measure.ts';

type Ok<K extends keyof WidgetData> = Exclude<WidgetData[K], { readonly missing: string }>;

const TONE = { 'on track': 'ok', watch: 'risk', 'at risk': 'off' } as const;
const QUIET_WORD = { 'not graded': 'Not graded', 'no space': 'No space' } as const;

/** Its numbers at a glance, as the hub chose them for what the space is, and a tracker's work by step when its work runs there. */
export function PulseWidget({ data }: { readonly data: WidgetData['space-pulse'] }) {
  if (isUnread(data)) return <Missing kind="space-pulse" size="s" icon="chart" why={data.missing} />;
  const p = data.pulse;
  return (
    <>
      <Part kind="space-pulse" size="s" space={data.space} title={p.title} more={p.more}>
        <dl className="sd-pulse">
          {p.figures.map((f) => (
            <div key={f.word}>
              <dt {...(f.tone ? { 'data-tone': f.tone } : {})}>{f.n}</dt>
              <dd>{f.word}</dd>
            </div>
          ))}
        </dl>
        {p.note ? <p className="sd-foot">{p.note}</p> : null}
      </Part>
      {p.steps ? (
        <Part kind="space-pulse" size="s" space={data.space} title={p.steps.title}>
          <p className="sd-flow" role="img" aria-label={p.steps.rows.map((r) => `${r.state}: ${r.n}, ${r.stalled} with no move`).join('; ')}>
            {p.steps.rows.map((r) => (
              <i key={r.state} style={{ flexGrow: r.n, ['--stalled' as string]: `${Math.round((r.stalled / r.n) * 100)}%` }}>
                {r.n}
              </i>
            ))}
          </p>
          <p className="sd-foot">{p.steps.note}</p>
        </Part>
      ) : null}
    </>
  );
}

/** What each owner holds in now against the hours a week it stated (VAN-3050); one that is over reads as a warning. */
const Hours = ({ owners }: { readonly owners: Ok<'space-next'>['capacity'] }) =>
  owners?.map((o) => (
    <p key={o.scope} className="sd-foot" {...(o.over ? { 'data-over': '' } : {})}>
      {`${o.name}: ${o.words}`}
    </p>
  ));

/** Its lineup: from its sprints while it has any open (VAN-3211), else each horizon's open epics in the order they are worked, then how many have none. */
export function LineupSide({ data }: { readonly data: Ok<'space-next'> }) {
  if (data.elsewhere) return <ElsewhereSide data={data} e={data.elsewhere} />;
  if (!data.hasWork) return null;
  // A space with open sprints reads its lineup from them: each heading names the sprint its rows come from.
  if (data.sprintLineup)
    return (
      <Part kind="space-next" size="s" space={data.space} more={{ href: `${data.space.href}/orchestrate`, text: 'Orchestrate' }}>
        {data.sprintLineup.map((b, i) => (
          <div key={b.head} className="sd-hz">
            <p className="sd-hn">{b.head}</p>
            {b.rows.length ? (
              <ul className="sd-rows">
                {b.rows.map((x) => (
                  <li key={x.key}>
                    <KeyChip k={x.key} href={x.href} />
                    <span>{x.title}</span>
                    <span className="sd-s" {...(x.you ? { style: { color: 'var(--group-you)' } } : {})}>
                      {x.says}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <None>Nothing here yet.</None>
            )}
            {i === 0 ? <Hours owners={data.capacity} /> : null}
          </div>
        ))}
      </Part>
    );
  const all = data.lineup ?? [];
  const placed = all.filter((h) => h.horizon !== 'none' && h.open.length);
  const none = all.find((h) => h.horizon === 'none');
  return (
    <Part kind="space-next" size="s" space={data.space} more={{ href: `${data.space.href}/orchestrate`, text: 'Orchestrate' }}>
      {placed.length ? (
        placed.map((h, i) => (
          <div key={h.horizon} className="sd-hz">
            <p className="sd-hn">{h.horizon}</p>
            <ul className="sd-rows">
              {h.open.slice(0, 4).map((x) => (
                <li key={x.key}>
                  <KeyChip k={x.key} {...(x.workspace ? { href: `/w/${encodeURIComponent(x.workspace)}/work/${encodeURIComponent(x.key)}` } : {})} />
                  <span>{x.title}</span>
                  <span className="sd-s">{x.state}</span>
                </li>
              ))}
            </ul>
            {i === 0 ? <Hours owners={data.capacity} /> : null}
          </div>
        ))
      ) : (
        <None>No epic is planned for Now, Next, or Later yet.</None>
      )}
      {none?.total ? <p className="sd-hn">{`No time yet · ${none.total}`}</p> : null}
    </Part>
  );
}

const inWord = (e: BuiltElsewhere): string => (e.spaces.length === 1 ? `${e.rows.length === 1 ? 'In' : e.rows.length === 2 ? 'Both in' : 'All in'} ${e.spaces[0]}.` : `In ${e.spaces.slice(0, -1).join(', ')} and ${e.spaces[e.spaces.length - 1]}.`);

/** Its lineup's work that other spaces hold, for a space whose own work runs in another tracker. */
function ElsewhereSide({ data, e }: { readonly data: Ok<'space-next'>; readonly e: BuiltElsewhere }) {
  return (
    <Part kind="space-next" size="s" space={data.space} title={`Built for ${data.space.name} elsewhere`}>
      <ul className="sd-rows">
        {e.rows.map((x) => (
          <li key={x.key}>
            <KeyChip k={x.key} href={x.href} card={{ title: x.title }} />
            <span>{x.title}</span>
            <span className="sd-s">{x.state}</span>
          </li>
        ))}
      </ul>
      {e.spaces.length ? <p className="sd-foot">{inWord(e)}</p> : null}
    </Part>
  );
}

/** Its goals, the furthest behind first, each against its own pace. */
export function GoalsSide({ data }: { readonly data: Ok<'space-goals'> }) {
  const g = data.pace;
  if (!g?.rows.length) return <Part kind="space-goals" size="s" space={data.space}><EmptyState spot="space-goals" size="s" /></Part>;
  const behind = g.rows.filter((r) => r.behind).length;
  return (
    <Part kind="space-goals" size="s" space={data.space} more={{ href: `${data.space.href}/goals?year=${g.year}`, text: 'Goals' }}>
      <GoalBars g={{ ...g, rows: g.rows.slice(0, 5) }} />
      <p className="sd-foot">{`${behind ? `${behind} of ${g.rows.length} behind` : `All ${g.rows.length} on pace`} · ${plural(g.daysLeft, 'day')} left · the tick is where each should be by now`}</p>
    </Part>
  );
}

/** What it decided this week, or its newest decisions when it decided nothing this week. */
export function DecidedSide({ data }: { readonly data: Ok<'space-decided'> }) {
  const r = data.room;
  const week = r.decidedTotal > 0;
  const rows = week ? r.decided.slice(0, 3) : r.latest;
  return (
    <Part kind="space-decided" size="s" space={data.space} title={week ? 'Decided this week' : 'Decided lately'} {...(week ? { count: r.decidedTotal } : {})} more={{ href: `${data.space.href}/records`, text: 'Records' }}>
      {rows.length ? (
        <ul className="sd-rows">
          {rows.map((d) => (
            <li key={d.ref}>
              <KeyChip k={d.ref} href={d.href} card={{ title: d.title, mark: { seal: d.status } }} />
              <span>{d.title}</span>
              <span className="sd-s">{calendarDay(d.on)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <None>Nothing decided yet.</None>
      )}
    </Part>
  );
}

/** The scopes under the one it serves, worst first, each with its word and why. */
export function UnderWidget({ data }: { readonly data: WidgetData['space-under'] }) {
  if (isUnread(data)) return <Missing kind="space-under" size="s" icon="program" why={data.missing} />;
  const u = data.under;
  if (!u?.rows.length) return null;
  return (
    <Part kind="space-under" size="s" space={data.space} title={underTitle(u.rows.map((r) => r.kind))} more={{ href: u.href, text: `All ${u.rows.length}` }}>
      <ul className="sd-under">
        {u.rows.slice(0, UNDER_SHOWN).map((r) => (
          <li key={r.href} {...(r.quiet ? {} : { 'data-tone': TONE[r.grade] })}>
            <i />
            <a href={r.href}>{r.name}</a>
            <span className="sd-w">{r.quiet ? QUIET_WORD[r.quiet] : HEALTH_WORD[r.grade]}</span>
            {r.next ? (
              <span className="sd-l">
                {`Next: ${r.next.title}${r.next.more ? '. ' : ''}`}
                {r.next.more ? <span className="sd-more">{plural(r.next.more, 'more move')}</span> : null}
              </span>
            ) : r.why ? (
              <span className="sd-l">{r.why}</span>
            ) : null}
          </li>
        ))}
      </ul>
    </Part>
  );
}

/** How much of its boxes and repositories is documented, fresh, and owned (VAN-0004), and what lacks the most. */
export function CoverageRows({ c }: { readonly c: CoverageShown }) {
  const rows = [
    ['Documented', c.documented, 'A page names it'],
    ['Fresh', c.fresh, 'Its page is not out of date'],
    ['Owned', c.owned, 'Someone answers for it'],
  ] as const;
  return (
    <div className="sd-cover">
      <p className="sd-foot">{`Its ${c.parts === 1 ? 'one box or repository' : `${c.parts} boxes and repositories`}`}</p>
      <dl>
        {rows.map(([name, n, why]) => (
          <div key={name} title={why}>
            <dt>{name}</dt>
            <dd>
              <i aria-hidden="true">
                <b style={{ width: `${Math.round((100 * n) / c.parts)}%` }} />
              </i>
              {`${n} of ${c.parts}`}
            </dd>
          </div>
        ))}
      </dl>
      {c.missing.length ? (
        <details>
          <summary>What is missing most</summary>
          <ul>
            {c.missing.map((m) => (
              <li key={m.address ?? m.name}>
                {m.address ? <a href={`/w/${m.address}`}>{m.name}</a> : <span>{m.name}</span>}
                <span className="sd-s">{m.says}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

/** Its library in one line: docs, the standard that binds it, and its records, each a link. */
export function LibrarySide({ data }: { readonly data: Ok<'space-docs'> }) {
  const { library: l, docsTotal } = data;
  const base = data.space.href;
  return (
    <Part kind="space-docs" size="s" space={data.space}>
      <p className="sd-lib">
        <a href={`/library?space=${encodeURIComponent(data.space.slug)}`}>{plural(docsTotal, 'doc')}</a>
        {l.standard !== undefined ? (
          <>
            {' · '}
            <a href={`${base}/standard`}>{`standard ed. ${l.standard}`}</a>
          </>
        ) : null}
        {' · '}
        <a href={`${base}/records`}>{plural(l.records, 'record')}</a>
      </p>
      {l.coverage ? <CoverageRows c={l.coverage} /> : null}
    </Part>
  );
}
