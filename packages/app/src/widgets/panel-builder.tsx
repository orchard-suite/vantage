/**
 * The panel builder (VAN-5072): three steps, where its rows come from, how
 * it draws them, and its words and width, beside the panel as it will
 * read, drawn live by the hub as the person building it. Its Text tab is
 * the widget as the dashboard's text keeps it, which an agent writes too;
 * a change there checks and reads the same way. A section has only words.
 */
import { Alert } from '../kit/alert.tsx';
import { useEffect, useRef, useState } from 'react';
import type { WidgetIn } from '../../../hub/src/dashboards/model.ts';
import { RANGES, RANGE_WORD, type DashboardVar, type Range } from '../../../hub/src/dashboards/range.ts';
import type { Unread } from '../../../hub/src/web/today-model.ts';
import type { PanelData } from '../../../hub/src/widgets/panel/frame.ts';
import { type PanelSource, type PanelView } from '../../../hub/src/widgets/panel/spec.ts';
import { SHOWS, TONES, TOTALS, WIDTHS, WIDTH_WORD, sourceKind, unpicked, viewFor, ysOf, type Show, type Tone, type Width } from '../../../hub/src/widgets/panel/names.ts';
import { SHOW_WORD, TOTAL_WORD } from '../../../hub/src/widgets/panel/words.ts';
import { isChartKind } from '../../../render/src/chart/index.ts';
import { send } from '../lib/api.ts';
import { Icon } from '../kit/icon.tsx';
import { SlotWordsContext } from './frame.tsx';
import { PanelWidget } from './panel.tsx';
import { SourceStep } from './panel-source.tsx';

/** A panel or a section as the builder holds it while it changes. */
export interface Draft {
  readonly kind: 'panel' | 'section';
  readonly title?: string | undefined;
  readonly subtitle?: string | undefined;
  readonly width?: Width | undefined;
  /** The time it reads over in place of the dashboard's. */
  readonly range?: Range | undefined;
  readonly source?: PanelSource | undefined;
  readonly view?: PanelView | undefined;
}

interface Previewed {
  readonly widget: WidgetIn;
  readonly text: string;
  readonly panel?: PanelData | Unread;
}

/** How long the builder waits after a change before it reads the panel again. */
const SETTLE_MS = 350;

const STEPS = ['Source', 'View', 'Words', 'Text'] as const;
type Step = (typeof STEPS)[number];

/** The widget a draft saves as: only what it sets. */
export function draftWidget(d: Draft): WidgetIn {
  const words = { ...(d.title ? { title: d.title } : {}), ...(d.subtitle ? { subtitle: d.subtitle } : {}) };
  if (d.kind === 'section') return { kind: 'section', ...words };
  return { kind: 'panel', ...words, ...(d.width ? { width: d.width } : {}), ...(d.range ? { range: d.range } : {}), ...(d.source ? { source: d.source } : {}), ...(d.view ? { view: d.view } : {}) };
}

/** A widget the hub checked, as a draft again. */
const fromWidget = (w: WidgetIn): Draft => ({ kind: w.kind === 'section' ? 'section' : 'panel', title: w.title, subtitle: w.subtitle, width: w.width, range: w.range, source: w.source, view: w.view });

/** The views a source can draw: a note draws as itself, and only a list draws Orrery's grid. */
const showsFor = (s: PanelSource | undefined): readonly Show[] => (!s || 'note' in s ? [] : SHOWS.filter((v) => v !== 'grid' || 'list' in s || 'query' in s || 'ask' in s));

/** Whether a view chosen for one source still fits the next: the same kind of source, reading the same thing. */
const keepsView = (was: PanelSource, s: PanelSource): boolean => sourceKind(was) === sourceKind(s) && !('spend' in was && 'spend' in s && was.spend.what !== s.spend.what);

/** The views that draw a name and a number for each row. */
const named = (show: Show): boolean => show === 'meters' || show === 'share';

/** What a person can say a value means, in the words the builder uses. */
const TONE_WORD: Readonly<Record<Tone, string>> = { good: 'Good', warn: 'Warning', bad: 'Bad', info: 'Info' };
/** The most values the builder asks about, largest first as the chart draws them. */
const MOST_MEANT = 12;

/** The values a panel draws in a color of their own: a slice, a part, a bar of one series, or a series; and each the view already colors, so it can be taken back. */
function coloredValues(panel: PanelData | Unread | undefined, view: PanelView): readonly string[] {
  const data = panel && 'chart' in panel ? panel.chart : undefined;
  const byLabel = view.show === 'pie' || view.show === 'donut' || (data?.series.length === 1 && !(panel && 'ranged' in panel && panel.ranged));
  const drawn = panel && 'share' in panel && panel.share ? panel.share.parts.map((p) => p.name) : data ? (byLabel ? data.labels : data.series.map((s) => s.name)) : [];
  return [...new Set([...drawn.filter((n) => n !== 'Other').slice(0, MOST_MEANT), ...Object.keys(view.colors ?? {})])];
}

/** What each value means, where the person says so; left alone, its field or its word says it (`panel/meanings.ts`). */
function Meanings({ values, colors, put }: { readonly values: readonly string[]; readonly colors: Readonly<Record<string, string>>; readonly put: (colors: PanelView['colors']) => void }) {
  const say = (value: string, color: string): void => {
    const { [value]: _was, ...rest } = colors;
    const next = color ? { ...rest, [value]: color } : rest;
    put(Object.keys(next).length ? next : undefined);
  };
  return (
    <div className="pb-f">
      <span>What each value means</span>
      <ul className="pb-means">
        {values.map((v) => {
          const color = colors[v] ?? '';
          const own = color.startsWith('#');
          return (
            <li key={v}>
              <label>
                <span>{v}</span>
                <select className="field" value={color} onChange={(e) => say(v, e.target.value)}>
                  <option value="">Automatic</option>
                  {TONES.map((t) => (
                    <option key={t} value={t}>
                      {TONE_WORD[t]}
                    </option>
                  ))}
                  {own ? <option value={color}>Its own color, {color}</option> : null}
                </select>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ViewStep({ view, set, columns, shows, values }: { readonly values: readonly string[]; readonly view: PanelView; readonly set: (v: PanelView) => void; readonly columns: readonly { readonly id: string; readonly title: string }[]; readonly shows: readonly Show[] }) {
  const put = (next: Partial<PanelView>): void => {
    const merged: Record<string, unknown> = { ...view, ...next };
    for (const k of Object.keys(merged)) if (merged[k] === undefined || merged[k] === '') delete merged[k];
    set(merged as PanelView);
  };
  const chart = isChartKind(view.show);
  const ys = ysOf(view);
  const col = (label: string, key: 'x' | 'split', blank: string) => (
    <label className="pb-f">
      {label}
      <select className="field" value={view[key] ?? ''} onChange={(e) => put({ [key]: e.target.value || undefined })}>
        <option value="">{blank}</option>
        {columns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="pb-step">
      <div className="pb-shows" role="radiogroup" aria-label="How it draws">
        {shows.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={s === view.show} className="pb-show" onClick={() => put({ show: s })}>
            {SHOW_WORD[s]}
          </button>
        ))}
      </div>
      {chart || named(view.show) || view.show === 'stat' || view.show === 'gauge' ? (
        <>
          {named(view.show) ? col(view.show === 'meters' ? 'Each row is' : 'Each part is', 'x', 'Its first column') : null}
          {chart ? col(view.show === 'pie' || view.show === 'donut' ? 'Each slice is' : 'Along the bottom', 'x', 'Its first column') : null}
          <div className="pb-f">
            <span>Numbers it draws</span>
            <ul className="pb-checks pb-cols">
              {columns.map((c) => (
                <li key={c.id}>
                  <label>
                    <input type="checkbox" checked={ys.includes(c.id)} onChange={() => {
                      const next = ys.includes(c.id) ? ys.filter((y) => y !== c.id) : [...ys, c.id].slice(0, 8);
                      put({ y: next.length === 0 ? undefined : next.length === 1 ? next[0] : next });
                    }} />
                    {c.title}
                  </label>
                </li>
              ))}
            </ul>
          </div>
          {chart ? col('A series for each', 'split', 'Each number its own series') : null}
          {(chart || view.show === 'share') && values.length ? <Meanings values={values} colors={view.colors ?? {}} put={(colors) => put({ colors })} /> : null}
          <div className="pb-row">
            {named(view.show) ? null : (
              <label className="pb-f">
                Where values share a stop
                <select className="field" value={view.total ?? ''} onChange={(e) => put({ total: (e.target.value || undefined) as PanelView['total'] })}>
                  <option value="">Add them up</option>
                  {TOTALS.filter((t) => t !== 'sum').map((t) => (
                    <option key={t} value={t}>
                      {TOTAL_WORD[t]}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="pb-f">
              Unit
              <input className="field" maxLength={12} value={view.unit ?? ''} onChange={(e) => put({ unit: e.target.value || undefined })} placeholder="ms, %, req" />
            </label>
            {view.show === 'gauge' ? (
              <label className="pb-f">
                Most
                <input className="field" type="number" min={0} value={view.max ?? ''} onChange={(e) => put({ max: Number(e.target.value) > 0 ? Number(e.target.value) : undefined })} placeholder="100" />
              </label>
            ) : null}
          </div>
        </>
      ) : null}
      <label className="pb-f pb-narrow">
        {chart ? 'Most bars, slices, or series' : 'Rows it shows'}
        <input className="field" type="number" min={1} max={200} value={view.rows ?? ''} onChange={(e) => put({ rows: Number(e.target.value) >= 1 ? Math.min(200, Number(e.target.value)) : undefined })} placeholder={chart ? '8' : '25'} />
      </label>
    </div>
  );
}

function WordsStep({ d, set }: { readonly d: Draft; readonly set: (d: Draft) => void }) {
  return (
    <div className="pb-step">
      <label className="pb-f">
        Title
        <input className="field" maxLength={120} value={d.title ?? ''} onChange={(e) => set({ ...d, title: e.target.value })} placeholder={d.kind === 'section' ? 'Reliability' : 'What its source is called'} required={d.kind === 'section'} />
      </label>
      <label className="pb-f">
        A line under it
        <input className="field" maxLength={200} value={d.subtitle ?? ''} onChange={(e) => set({ ...d, subtitle: e.target.value })} placeholder="What it shows, and why it matters" />
      </label>
      {d.kind === 'panel' ? (
        <div className="pb-f">
          <span>Width</span>
          <span className="pb-shows" role="radiogroup" aria-label="Width">
            {WIDTHS.map((w) => (
              <button key={w} type="button" role="radio" aria-checked={(d.width ?? '1/2') === w} className="pb-show" onClick={() => set({ ...d, width: w })}>
                {WIDTH_WORD[w]}
              </button>
            ))}
          </span>
        </div>
      ) : null}
      {d.kind === 'panel' ? (
        <div className="pb-f">
          <span>Time</span>
          <span className="pb-shows" role="radiogroup" aria-label="Time">
            <button type="button" role="radio" aria-checked={!d.range} className="pb-show" onClick={() => set({ ...d, range: undefined })}>
              The dashboard's
            </button>
            {RANGES.map((r) => (
              <button key={r} type="button" role="radio" aria-checked={d.range === r} className="pb-show" onClick={() => set({ ...d, range: r })}>
                {RANGE_WORD[r]}
              </button>
            ))}
          </span>
        </div>
      ) : null}
    </div>
  );
}

export function PanelBuilder({ start, here, range, picks, vars, save, close }: { readonly start: Draft; readonly here?: string | undefined; readonly range: Range; readonly picks: Readonly<Record<string, readonly string[]>>; readonly vars: readonly DashboardVar[]; readonly save: (w: WidgetIn) => void; readonly close: () => void }) {
  const [d, setD] = useState<Draft>(start);
  const [step, setStep] = useState<Step>(start.kind === 'section' ? 'Words' : start.source ? 'View' : 'Source');
  const [got, setGot] = useState<Previewed | string | undefined>(undefined);
  const [columns, setColumns] = useState<readonly { readonly id: string; readonly title: string }[]>([]);
  const [text, setText] = useState<string | undefined>(undefined);
  const view = d.view ?? (d.source ? viewFor(d.source) : { show: 'table' as const });
  const widget = draftWidget({ ...d, ...(d.source ? { view } : {}) });
  const key = JSON.stringify(widget);
  const asked = useRef(0);
  // The panel as it will read, again a moment after each change.
  const lacks = d.source ? unpicked(d.source) : undefined;
  useEffect(() => {
    const n = ++asked.current;
    if (lacks) return setGot(lacks);
    if (d.kind === 'panel' && !d.source) return setGot(undefined);
    const t = setTimeout(() => {
      send<Previewed>('POST', '/api/v1/dashboards/panel/preview', { widget, ...(here ? { workspace: here } : {}), range, picks })
        .then((r) => n === asked.current && setGot(r))
        .catch((e: Error) => n === asked.current && setGot(e.message || 'That did not read.'));
    }, SETTLE_MS);
    return () => clearTimeout(t);
    // The widget's text is what changed.
  }, [key]);
  // The columns a view picks from: the source's first row, as a table.
  const sourceKey = JSON.stringify(d.source ?? null);
  useEffect(() => {
    if (!d.source || 'note' in d.source || lacks) return setColumns([]);
    const stop = { done: false };
    send<Previewed>('POST', '/api/v1/dashboards/panel/preview', { widget: { kind: 'panel', source: d.source, view: { show: 'table', rows: 1 } }, ...(here ? { workspace: here } : {}), range, picks })
      .then((r) => stop.done || setColumns(r.panel && 'frame' in r.panel && r.panel.frame ? r.panel.frame.columns : []))
      .catch(() => stop.done || setColumns([]));
    return () => void (stop.done = true);
  }, [sourceKey]);
  const useText = (): void => {
    if (text === undefined) return;
    send<Previewed>('POST', '/api/v1/dashboards/panel/preview', { text, ...(here ? { workspace: here } : {}), range, picks })
      .then((r) => (setD(fromWidget(r.widget)), setText(undefined), setGot(r)))
      .catch((e: Error) => setGot(e.message || 'That text did not read.'));
  };
  // The hub checked it when it read it: a widget its rules refuse answers why, in place of the panel.
  const ready = d.kind === 'section' ? Boolean(d.title?.trim()) : Boolean(d.source) && typeof got === 'object';
  const steps = d.kind === 'section' ? (['Words', 'Text'] as const) : STEPS;
  return (
    <section className="pb" aria-label={d.kind === 'section' ? 'Section' : 'Panel'}>
      <header className="pb-h">
        <h2>{start.source || start.title ? `Change this ${d.kind}` : d.kind === 'section' ? 'Add a section' : 'Build a panel'}</h2>
        <nav className="pb-tabs" role="tablist">
          {steps.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={s === step} disabled={s === 'View' && showsFor(d.source).length === 0} onClick={() => setStep(s)}>
              {s}
            </button>
          ))}
        </nav>
        <span className="pb-g" />
        <button type="button" className="btn ghost" onClick={close}>
          Cancel
        </button>
        <button type="button" className="btn primary" disabled={!ready} onClick={() => save(widget)}>
          <Icon name="check" size={13} />
          {start.source || start.title ? 'Save' : 'Add'}
        </button>
      </header>
      <div className="pb-body">
        <div className="pb-form">
          {step === 'Source' ? <SourceStep source={d.source} set={(s) => setD({ ...d, source: s, view: d.source && keepsView(d.source, s) ? d.view : undefined })} vars={vars} /> : null}
          {step === 'View' && d.source ? <ViewStep view={view} set={(v) => setD({ ...d, view: v })} columns={columns} shows={showsFor(d.source)} values={coloredValues(typeof got === 'object' ? got.panel : undefined, view)} /> : null}
          {step === 'Words' ? <WordsStep d={d} set={setD} /> : null}
          {step === 'Text' ? (
            <div className="pb-step">
              <label className="pb-f">
                As the dashboard's text keeps it
                <textarea className="field pb-code" rows={14} spellCheck={false} value={text ?? (typeof got === 'object' ? got.text : '')} onChange={(e) => setText(e.target.value)} />
              </label>
              <button type="button" className="btn" disabled={text === undefined} onClick={useText}>
                Use this text
              </button>
            </div>
          ) : null}
        </div>
        <div className="pb-preview" aria-label="How it will read">
          {d.kind === 'section' ? (
            <header className="db-sec">
              <span className="db-sec-t">
                <h2>{d.title || 'Section title'}</h2>
              </span>
              {d.subtitle ? <p>{d.subtitle}</p> : null}
            </header>
          ) : typeof got === 'string' ? (
            got === lacks ? (
              <p className="pb-wait">{got}</p>
            ) : (
              <Alert tone="bad" closable={false}>
                {got}
              </Alert>
            )
          ) : got?.panel ? (
            <SlotWordsContext.Provider value={{ title: d.title || undefined, subtitle: d.subtitle || undefined }}>
              <PanelWidget data={got.panel} size="m" />
            </SlotWordsContext.Provider>
          ) : (
            <p className="pb-wait">{d.source ? 'Reading' : 'Pick where its rows come from.'}</p>
          )}
        </div>
      </div>
    </section>
  );
}
