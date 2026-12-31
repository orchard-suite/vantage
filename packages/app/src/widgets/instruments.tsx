/**
 * The instruments (VAN-5057 point 4): the journal (VAN-5080), agents, what they delivered
 * (VAN-5071), goals, upkeep, shipped, and programs. Each is a number, one sentence, and a small picture; at its
 * medium size, or opened in place, the list behind the number. Each links
 * the page that holds all of it. One that does not apply to the reader yet,
 * shown anyway, says what would be there and how it fills (VAN-5066).
 */
import { RunLaneFit } from '../kit/run-lane.tsx';
import type { TodayGoals, TodayProgram, TodayRun, WidgetData } from '../../../hub/src/web/today-model.ts';
import type { WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { deskHref, INBOX } from '../../../hub/src/web/desk-model.ts';
import { Icon } from '../kit/icon.tsx';
import { Ago } from '../views/desk-marks.tsx';
import { Upkeep } from '../views/desk.tsx';
import { Few, Instrument, Spark } from './frame.tsx';
import { Mini, goalRow } from './mini.tsx';
import { useApplies } from '../kit/empty-state.tsx';
import { buildersHref } from '../../../hub/src/floor/words.ts';

/** How many rows an instrument lists before the rest wait behind a press, so the side ends near the asks. */
const KEEP = 4;

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

const RUN_WORD: Readonly<Record<TodayRun['state'], string>> = {
  working: 'Working',
  waiting: 'Waiting',
  stopped: 'Stopped',
  finished: 'Finished',
  failed: 'Failed',
};

/** The reader's runs since yesterday as a row of marks, one for each, in its state's color. */
function RunMarks({ runs }: { readonly runs: readonly TodayRun[] }) {
  return (
    <span className="wg-marks" role="img" aria-label={runs.map((r) => `${r.who} ${RUN_WORD[r.state].toLowerCase()}`).join(', ')}>
      {runs.map((r) => (
        <i key={r.id} className={`rs-${r.state}`} />
      ))}
    </span>
  );
}

/** A run's words, each item key kept whole on one line. */
function Keyed({ text }: { readonly text: string }) {
  return (
    <>
      {text.split(/\b([A-Z][A-Z0-9]*-\d+)\b/).map((part, i) =>
        i % 2 ? (
          <span key={i} className="wg-kw">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** The order runs list in: the ones that need the reader first. */
const RUN_FIRST: Readonly<Record<TodayRun['state'], number>> = {
  failed: 0,
  stopped: 1,
  waiting: 2,
  working: 3,
  finished: 4,
};

export function AgentsWidget({ data, size }: { readonly data: WidgetData['agents']; readonly size: WidgetSize }) {
  const { working, waiting, failed, stopped } = data;
  const trouble = failed + stopped;
  // The number is what needs the reader when anything does, else what works now.
  const line = trouble
    ? [failed && stopped ? `${failed} failed and ${stopped} stopped` : failed ? 'failed' : 'stopped before finishing', working ? `${working} working now` : '', waiting ? `${waiting} waiting` : ''].filter(Boolean).join('; ')
    : [working ? 'working now' : 'None working now', waiting ? `${waiting} waiting` : ''].filter(Boolean).join(', ');
  const runs = [...data.runs].sort((a, b) => RUN_FIRST[a.state] - RUN_FIRST[b.state]);
  const applies = useApplies('agents');
  return (
    <Instrument kind="agents" size={size} icon="bee" empty={!applies && !data.runs.length} n={trouble || working} line={`${line}.`} warn={trouble > 0} opened={trouble > 0} viz={data.runs.length ? <RunMarks runs={runs} /> : undefined} more={{ href: buildersHref(), text: 'Orchestrate' }}>
      {data.runs.length ? (
        <Few items={runs} keep={KEEP} word="runs" beyond={{ total: data.total, href: buildersHref(), where: 'Orchestrate' }}>
          {(shown) => (
            <ul className="wg-runs">
              {shown.map((r) => (
                <li key={r.id} className={`rs-${r.state}`}>
                  <span className="wg-rs">
                    <i />
                    {RUN_WORD[r.state]}
                  </span>
                  <span className="wg-rt">
                    <a href={r.href}>{r.who}</a> <Keyed text={r.text} />
                  </span>
                  <Ago at={r.at} />
                </li>
              ))}
            </ul>
          )}
        </Few>
      ) : (
        <p className="wg-none">No agent has worked for you since yesterday.</p>
      )}
    </Instrument>
  );
}

/** What the reader's jobs made today, newest first, each opening what it made; one not yet opened is marked new. */
export function DeliveredWidget({ data, size }: { readonly data: WidgetData['delivered']; readonly size: WidgetSize }) {
  const applies = useApplies('delivered');
  const fresh = data.rows.filter((d) => d.fresh).length;
  const newest = data.rows[0];
  const line = !newest ? 'Nothing delivered yet today.' : size === 's' ? `today, newest ${newest.job} ${newest.title}` : fresh ? `today, ${fresh} not opened yet.` : 'today, the newest first.';
  return (
    <Instrument kind="delivered" size={size} icon="page" empty={!applies && !data.rows.length} n={data.total} line={line} more={{ href: `${INBOX}?part=delivered`, text: 'Delivered' }}>
      {data.rows.length ? (
        <Few items={data.rows} keep={KEEP} word="deliveries" beyond={{ total: data.total, href: `${INBOX}?part=delivered`, where: 'Delivered' }}>
          {(shown) => (
            <ul className="wg-runs">
              {shown.map((d) => (
                <li key={d.run} className={d.fresh ? 'dv-new' : undefined}>
                  <span className="wg-rs">{d.fresh ? 'New' : 'Opened'}</span>
                  <span className="wg-rt">
                    {d.job} <a href={d.href}>{d.title}</a>
                    {d.times > 1 ? `, ${d.times} runs` : null}
                  </span>
                  <Ago at={d.at} />
                </li>
              ))}
            </ul>
          )}
        </Few>
      ) : null}
    </Instrument>
  );
}

/** The reader's journal today: how many subjects, when it was last written, and each subject opening the day. */
export function JournalWidget({ data, size }: { readonly data: WidgetData['journal']; readonly size: WidgetSize }) {
  const n = data.subjects.length;
  const line = data.at ? (
    <>
      {n === 1 ? 'subject today, last written ' : 'subjects today, last written '}
      <Ago at={data.at} />
    </>
  ) : (
    'Nothing written yet today.'
  );
  return (
    <Instrument kind="journal" size={size} icon="clock" n={n} line={line} more={{ href: data.href, text: 'Journal' }}>
      {n ? (
        <Few items={data.subjects} keep={KEEP} word="subjects">
          {(shown) => (
            <ul className="wg-runs wg-subj">
              {shown.map((s, i) => (
                <li key={i}>
                  <a href={data.href}>{s}</a>
                </li>
              ))}
            </ul>
          )}
        </Few>
      ) : null}
    </Instrument>
  );
}

/** Each goal as a bar against its own period's pace, the ones behind it marked; a goal with no period has no tick. */
export function GoalBars({ g }: { readonly g: TodayGoals }) {
  return (
    <ul className="td-goals">
      {g.rows.map((r) => (
        <li key={r.key} className={r.behind ? 'behind' : undefined}>
          <a href={r.href}>{r.title}</a>
          <span className="td-gbar" role="img" aria-label={`${Math.round(r.progress * 100)}% done${r.pace !== undefined ? ` against ${Math.round(r.pace * 100)}% of its period` : ', no period set'}`}>
            <i style={{ width: `${Math.round(r.progress * 100)}%` }} />
            {r.pace !== undefined ? <b style={{ left: `${Math.round(r.pace * 100)}%` }} /> : null}
          </span>
          <span className="td-gp">{`${Math.round(r.progress * 100)}%`}</span>
          {r.behind ? <span className="td-behind">Behind</span> : null}
        </li>
      ))}
    </ul>
  );
}

export function GoalsWidget({ data, size }: { readonly data: WidgetData['goals']; readonly size: WidgetSize }) {
  const behind = data.rows.filter((r) => r.behind).length;
  return (
    <Instrument
      kind="goals"
      size={size}
      icon="target"
      empty={!data.rows.length}
      n={behind}
      warn={behind > 0}
      line={`${behind ? `of ${data.rows.length} behind pace` : `${plural(data.rows.length, 'goal', 'goals')}, all on pace`}${data.across ? ` across ${data.across}` : ''}, ${plural(data.daysLeft, 'day', 'days')} left in ${data.year}.`}
      viz={
        data.rows.length ? (
          <span className="wg-dots" role="img" aria-label={`${behind} of ${data.rows.length} behind pace`}>
            {data.rows.map((r) => (
              <i key={r.key} className={r.behind ? 'behind' : undefined} />
            ))}
          </span>
        ) : undefined
      }
      more={{ href: '/goals', text: 'Goals' }}
    >
      {data.rows.length ? (
        <Few items={[...data.rows].sort((a, b) => Number(b.behind) - Number(a.behind))} keep={KEEP} word="goals">
          {(shown) => <Mini rows={shown.map(goalRow)} />}
        </Few>
      ) : null}
    </Instrument>
  );
}

const UPKEEP_TONE = ['ok', 'blue', 'violet', 'slate', 'faint'] as const;

export function UpkeepWidget({ data, size }: { readonly data: WidgetData['upkeep']; readonly size: WidgetSize }) {
  const n = data.batches.reduce((a, b) => a + b.n, 0);
  const freed = data.batches.find((b) => b.form === 'freed');
  const applies = useApplies('upkeep');
  return (
    <Instrument
      kind="upkeep"
      size={size}
      icon="wrench"
      empty={!applies && !n}
      n={n}
      line={n ? `in ${plural(data.batches.length, 'batch', 'batches')}${freed ? `; ${freed.n} free to start` : ''}.` : 'Nothing to clean up.'}
      viz={
        n ? (
          <span className="wg-stack" role="img" aria-label={data.batches.map((b) => `${b.n} ${b.title}`).join(', ')}>
            {data.batches.map((b, i) => (
              <i key={b.form} className={`t-${UPKEEP_TONE[i % UPKEEP_TONE.length]}`} style={{ flexGrow: b.n }} />
            ))}
          </span>
        ) : undefined
      }
      more={{ href: deskHref('upkeep'), text: 'Upkeep' }}
    >
      {n ? <Upkeep batches={data.batches} here={{ tab: 'upkeep' }} head={false} /> : null}
    </Instrument>
  );
}

/** The hours a day's shipping is drawn over: the working day, widened to the first and last hour anything shipped. */
function shipHours(hours: readonly number[]): readonly [number, number] {
  const on = hours.flatMap((n, h) => (n ? [h] : []));
  return [Math.min(7, on[0] ?? 7), Math.max(19, on.at(-1) ?? 19) + 1];
}

const hourName = (h: number): string => (h % 24 === 0 ? '12 AM' : h === 12 ? 'noon' : `${h % 12} ${h < 12 ? 'AM' : 'PM'}`);

export function ShippedWidget({ data, size }: { readonly data: WidgetData['shipped']; readonly size: WidgetSize }) {
  const [from, to] = shipHours(data.hours);
  const applies = useApplies('shipped');
  return (
    <Instrument
      kind="shipped"
      size={size}
      icon="check"
      empty={!applies && !data.rows.length}
      n={data.rows.length}
      line={data.rows[0] ? (size === 's' ? `closed with proof today, last ${data.rows[0].key}: ${data.rows[0].title}` : 'closed with proof today, the latest first.') : 'Nothing finished yet today.'}
      viz={data.hours.filter(Boolean).length > 1 ? <Spark values={data.hours.slice(from, to)} label={`Shipped by hour, ${hourName(from)} to ${hourName(to)}`} tone="ok" /> : undefined}
    >
      {data.rows.length ? (
        <Few items={data.rows} keep={KEEP} word="shipped">
          {(shown) => <Mini rows={shown.map((x) => ({ key: x.key, href: x.href, title: x.title, ring: 'done', keyed: true }))} />}
        </Few>
      ) : null}
    </Instrument>
  );
}

export const GRADE: Readonly<Record<TodayProgram['grade'], 'ok' | 'warn' | 'bad'>> = {
  'on track': 'ok',
  watch: 'warn',
  'at risk': 'bad',
};

/** A program's work as one bar: done, in progress, not started, and parked. */
export function Split({ s }: { readonly s: TodayProgram['split'] }) {
  const all = s['not-started'] + s['in-progress'] + s.done + s.parked;
  if (!all) return <span className="wg-none">No work yet</span>;
  const parts = [
    ['done', s.done, 'done'],
    ['doing', s['in-progress'], 'in progress'],
    ['todo', s['not-started'], 'not started'],
    ['parked', s.parked, 'parked'],
  ] as const;
  return (
    <span className="wg-split">
      <span className="wg-bar" role="img" aria-label={parts.map(([, n, w]) => `${n} ${w}`).join(', ')}>
        {parts.map(([k, n]) => (n ? <i key={k} className={`p-${k}`} style={{ flexGrow: n }} /> : null))}
      </span>
      <span className="wg-key">
        {parts
          .filter(([, n]) => n)
          .map(([, n, w], i) => `${n}${i ? '' : n === 1 ? ' item' : ' items'} ${w}`)
          .join(' · ')}
      </span>
    </span>
  );
}

export function ProgramsWidget({ data, size }: { readonly data: WidgetData['programs']; readonly size: WidgetSize }) {
  const look = data.rows.filter((p) => p.grade !== 'on track');
  const worst = look[0];
  const fine = data.rows.length - look.length;
  return (
    <Instrument
      kind="programs"
      size={size}
      icon="program"
      empty={!data.rows.length}
      n={look.length || data.rows.length}
      warn={worst !== undefined}
      line={
        worst
          ? `${look.length === 1 ? 'needs' : 'need'} a look: ${worst.name} is ${worst.grade === 'watch' ? 'on watch' : worst.grade}${worst.why ? `, ${worst.why}` : ''}.${fine ? ` ${fine} on track.` : ''}`
          : `${data.rows.length === 1 ? 'program, on track.' : 'programs, all on track.'}`
      }
      viz={
        data.rows.length ? (
          <span className="wg-dots" role="img" aria-label={data.rows.map((p) => `${p.name} ${p.grade}`).join(', ')}>
            {data.rows.map((p) => (
              <i key={p.scope} className={`g-${GRADE[p.grade]}`} />
            ))}
          </span>
        ) : undefined
      }
      more={{ href: '/orchestrate', text: 'Orchestrate' }}
    >
      {data.rows.length ? (
        <Few items={data.rows} keep={3} word="programs">
          {(shown) => <Mini rows={shown.map((p) => ({ key: p.scope, href: p.href, title: p.name, word: p.grade === 'on track' ? 'On track' : `${p.grade === 'watch' ? 'On watch' : 'At risk'}${p.why ? `: ${p.why}` : ''}`, tone: p.grade === 'on track' ? undefined : 'late', health: GRADE[p.grade] }))} />}
        </Few>
      ) : null}
    </Instrument>
  );
}

/** The reader's agents' runs today on the one lane of runs (VAN-5059 point 8), the same bars Today's day and Builders draw. */
export function RunsWidget({ data, size }: { readonly data: WidgetData['runs']; readonly size: WidgetSize }) {
  const applies = useApplies('runs');
  const working = data.runs.filter((r) => r.state === 'working').length;
  const stopped = data.runs.filter((r) => r.state === 'stopped').length;
  const waits = data.runs.filter((r) => r.state === 'waiting').length;
  const line = data.runs.length ? [`${data.runs.length === 1 ? 'piece' : 'pieces'} of work today`, waits ? `${waits} ${waits === 1 ? 'waits' : 'wait'} on you` : '', working ? `${working} working now` : '', stopped ? `${stopped} stopped` : ''].filter(Boolean).join(', ') : 'No agent has run for you today.';
  return (
    <Instrument kind="runs" size={size} icon="bee" empty={!applies && !data.runs.length} n={data.runs.length} line={`${line}.`} warn={stopped > 0} more={{ href: buildersHref(), text: 'Orchestrate' }}>
      {data.runs.length ? <RunLaneFit yours runs={data.runs} from={data.from} to={data.to} /> : null}
    </Instrument>
  );
}
