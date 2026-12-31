/**
 * The Friction room (VAN-3196), as friction-room.ts lays it out: what the
 * hub and its agents cost people in attention. Six numbers at the top,
 * each with what it is held to (VAN-5067); then what to tune first, each
 * line with the press that changes it; every kind of card with the
 * setting that makes it; the cards by day with each release on its day;
 * the people, for a reader who may see numbers about a person; the
 * finders; and what the hub did by itself.
 */
import { useState, type ReactNode } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { RoomAct } from '../../../hub/src/web/friction-room.ts';
import { tabsAt } from '../../../hub/src/web/settings-model.ts';
import { PageHeader } from '../kit/marks.tsx';
import { TabHead } from './sprout-tabs.tsx';
import { Picker } from '../kit/picker.tsx';
import { CallButton } from '../kit/settings.tsx';
import { Chart } from '../widgets/chart.tsx';
import { CHART_HEIGHT } from '../widgets/panel.tsx';
import { FrictionBody, Points } from './friction.tsx';

type Room = ViewOf<'admin-friction'>;

/** How many rows a table shows before it offers the rest. */
const FIRST_ROWS = 8;

const finderUrl = (finder: string, to: 'off' | 'on'): string => `/api/v1/admin/finders/${encodeURIComponent(finder)}/${to}`;

function Act({ act }: { readonly act: RoomAct }) {
  if (act.kind === 'link')
    return (
      <a className="btn sm" href={act.href}>
        {act.label}
      </a>
    );
  return <CallButton label={act.label} method="POST" url={finderUrl(act.finder, act.to)} {...(act.to === 'off' ? { body: { why: 'People left its cards' } } : {})} />;
}

/** A table that shows its first rows, then the rest on a press. */
function Table({ head, nums, rows, more }: { readonly head: readonly string[]; readonly nums: readonly number[]; readonly rows: readonly (readonly ReactNode[])[]; readonly more: (n: number) => string }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  const num = (i: number): { className?: string } => (nums.includes(i) ? { className: 'n' } : {});
  return (
    <>
      <div className="fr-scroll">
        <table className="run-items an-table">
          <thead>
            <tr>
              {head.map((h, i) => (
                <th key={h} {...num(i)}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r, i) => (
              <tr key={i}>
                {r.map((x, j) => (
                  <td key={j} {...num(j)}>
                    {x}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > FIRST_ROWS && !all ? (
        <p className="runs-note">
          <button type="button" className="btn sm" onClick={() => setAll(true)}>
            {more(rows.length - FIRST_ROWS)}
          </button>
        </p>
      ) : null}
    </>
  );
}

const Box = ({ id, title, children }: { readonly id?: string; readonly title: string; readonly children: ReactNode }) => (
  <section className="runs-box" {...(id ? { id } : {})}>
    <h2>{title}</h2>
    {children}
  </section>
);

export function FrictionRoomView({ view: v }: { readonly view: Room }) {
  const plural = (n: number, one: string, many: string): string => `${n} more ${n === 1 ? one : many}`;
  return (
    <>
      <TabHead
        tabs={tabsAt('/admin/friction')}
        inBar
        title="Friction"
        about={v.lead}
        actions={
          <>
            <Picker label="Whose score" options={v.teams} />
            <Picker label="Days" options={v.windows} align="right" />
          </>
        }
      />
      <div className="an-tiles fr-tiles fr-three">
        {v.tiles.map((t) => (
          <div key={t.what}>
            <b>{t.n}</b>
            <span>{t.what}</span>
            {t.note ? <span {...(t.bad ? { className: 'fr-bad' } : {})}>{t.note}</span> : null}
          </div>
        ))}
      </div>
      <Box title="Tune these first">
        {v.tune.length ? (
          v.tune.map((t) => (
            <div key={t.title} className="fr-tune">
              <div>
                <b>{t.title}</b> <span>{t.line}</span>
              </div>
              {t.act ? <Act act={t.act} /> : null}
            </div>
          ))
        ) : (
          <p className="runs-empty">Nothing stands out in these days.</p>
        )}
      </Box>
      <Box title="Every kind of card, and the setting that makes it">
        {v.kinds.length ? (
          <Table
            head={['Card', 'Group', 'Cards', 'People', 'Acted on', 'Middle wait', 'Setting']}
            nums={[2, 3, 4, 5]}
            more={(n) => plural(n, 'kind', 'kinds')}
            rows={v.kinds.map((k) => [
              k.what,
              <span className="fr-dim">{k.group}</span>,
              k.open,
              k.people,
              k.acted,
              k.wait,
              k.setting.href ? (
                <a className="fr-knob" href={k.setting.href}>
                  {k.setting.words}
                </a>
              ) : (
                <span className="fr-dim">{k.setting.words}</span>
              ),
            ])}
          />
        ) : (
          <p className="runs-empty">No cards counted yet: each card is followed from the next time its person's Inbox is built.</p>
        )}
      </Box>
      <Points points={v.points} whose="Each number is everyone's summed; each person sees only their own." />
      {v.corrections ? (
        <Box id="corrections" title="What people correct Sprout on">
          <p className="runs-note">{v.corrections.line}</p>
          {v.corrections.rows.length ? (
            <Table
              head={['Kind', 'Times', '30 days before', 'Thumbs down']}
              nums={[1, 2, 3]}
              more={(n) => plural(n, 'kind', 'kinds')}
              rows={v.corrections.rows.map((k) => [
                k.said.length ? (
                  <details className="fr-latest">
                    <summary>{k.what}</summary>
                    {k.said.map((s) => (
                      <p key={s} className="runs-note">
                        {s}
                      </p>
                    ))}
                  </details>
                ) : (
                  k.what
                ),
                k.times,
                k.before,
                k.downs,
              ])}
            />
          ) : (
            <p className="runs-empty">Nothing people wrote groups into a kind yet.</p>
          )}
          <p className="runs-note">Vantage writes each line itself, with no name and no quote. It never says who.</p>
        </Box>
      ) : null}
      <Box title={v.chart.title}>
        <Chart kind={v.chart.kind} data={v.chart.data} height={CHART_HEIGHT} label={v.chart.title} />
        {v.chart.turned.map((t) => (
          <p key={t} className="runs-note fr-turned">
            {t}
          </p>
        ))}
        {v.chart.note ? <p className="runs-note">{v.chart.note}</p> : null}
      </Box>
      {v.persons ? (
        <Box title="People, the most cards that are not theirs to do first">
          {v.persons.length ? (
            <Table
              head={['Person and team', 'Truly need them', 'Their own move', 'Not theirs to do', 'Questions per 100']}
              nums={[1, 2, 3, 4]}
              more={(n) => plural(n, 'person', 'people')}
              rows={v.persons.map((p) => [
                <>
                  <a href={p.href}>
                    <b>{p.name}</b>
                  </a>
                  {p.teams ? <span className="fr-dim"> · {p.teams}</span> : null}
                </>,
                p.real,
                p.gate,
                p.upkeep,
                p.rate,
              ])}
            />
          ) : (
            <p className="runs-empty">Nobody counted in these days.</p>
          )}
          <p className="runs-note">Press a person to open their score as they see it.</p>
        </Box>
      ) : null}
      <Box id="finders" title="Upkeep finders">
        {v.finders ? (
          <Table
            head={['Finder', 'Made', 'Acted on', 'Dismissed', 'Ignored', 'Open', 'Runs']}
            nums={[1, 2, 3, 4, 5]}
            more={(n) => plural(n, 'finder', 'finders')}
            rows={v.finders.map((f) => [f.about, f.made, f.acted, f.dismissed, f.ignored, f.open, 
              <span className="fr-run">
                {f.off ?? 'on'}
                {f.turn ? <CallButton label={f.turn === 'off' ? 'Turn off' : 'Turn on'} method="POST" url={finderUrl(f.id, f.turn)} /> : null}
              </span>,
            ])}
          />
        ) : (
          <p className="runs-empty">Not counted: the finders could not be read.</p>
        )}
      </Box>
      <Box title="What the hub did by itself">
        <Table head={['In these days', 'How many']} nums={[1]} more={(n) => plural(n, 'line', 'lines')} rows={v.did.lines.map(([what, n]) => [what, n])} />
        {v.did.latest.length ? (
          <details className="fr-latest">
            <summary>The newest wording fixes</summary>
            {v.did.latest.map((l) => (
              <p key={`${l.record}${l.when}${l.line}`} className="runs-note">
                <b>{l.record}</b> on {l.when}: {l.line}
              </p>
            ))}
          </details>
        ) : null}
        <p className="runs-note">
          The last {v.window} days, in {v.zone}.
        </p>
      </Box>
    </>
  );
}

export function FrictionPersonView({ view: v }: { readonly view: ViewOf<'admin-friction-person'> }) {
  return (
    <>
      <PageHeader tile={{ form: 'icon', icon: 'wrench' }} title={`Friction, as ${v.name} sees it`} />
      <FrictionBody f={v.friction} />
    </>
  );
}
