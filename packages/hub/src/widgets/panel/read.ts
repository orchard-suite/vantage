/**
 * A panel's read (VAN-5072): its source read as the person over the
 * dashboard's range and choices, then shaped by its view. A source the
 * reader may not open, or that is gone, reads as missing and says so in
 * place; one that did not answer is a failed read, and the page still
 * draws.
 */
import { HttpError } from '../../http.ts';
import { timeZone } from '../../day.ts';
import { NO_FILTERS, type PanelFilters } from './filters.ts';
import type { Unread } from '../../web/today-model.ts';
import type { WidgetEnv } from '../read.ts';
import type { Frame, PanelData } from './frame.ts';
import { askQuery, datasetRows, DatasetMissing, distributionOf, listQuery, readerFor, savedQuery, trendRows } from './orrery.ts';
import { shapeFrame, shownRows } from './shape.ts';
import type { PanelSource, PanelSpec, PanelView } from './spec.ts';
import { vantageFrame } from './vantage.ts';
import { spendFrame } from './spend.ts';
import { itemRows } from './items.ts';
import { reportSection } from './report.ts';
import { answerWithout } from './tells.ts';

/** A source with each `$<choice>` filled from what the reader picked: in a trend's picks, every resource picked; in a list's conditions, the first. */
export function filled(s: PanelSource, picks: PanelFilters['picks']): PanelSource {
  const at = (v: unknown): readonly string[] | undefined => (typeof v === 'string' && v.startsWith('$') ? picks[v.slice(1)] : undefined);
  if ('trend' in s) return { trend: { ...s.trend, pick: s.trend.pick.flatMap((k) => at(k) ?? (k.startsWith('$') ? [] : [k])) } };
  if ('list' in s && s.list.where) return { list: { ...s.list, where: s.list.where.flatMap((c) => (typeof c.value === 'string' && c.value.startsWith('$') ? (at(c.value)?.length ? [{ ...c, value: at(c.value)![0] }] : []) : [c])) } };
  return s;
}

/** How many rows a source reads where the view is still to be chosen from them. */
const PICK_ROWS = 200;

interface Read {
  readonly frame?: Frame;
  readonly title: string;
  readonly href?: string;
  readonly answer?: unknown;
  readonly distribution?: unknown;
  /** The range cut the rows it read. */
  readonly ranged?: boolean;
  /** The view that shapes the frame, when the source already added its rows up. */
  readonly view?: PanelView;
  /** Markdown it shows as it is, and what its head says of it. */
  readonly note?: string;
  readonly hint?: string;
}

async function readSource(env: WidgetEnv, s: PanelSource, f: PanelFilters, view: PanelView, now: number, every: boolean): Promise<Read | Unread> {
  // A view the rows will choose may be a chart, which reads every row Orrery gives.
  const limit = every ? undefined : shownRows(view);
  if ('note' in s) return { title: '' };
  if ('vantage' in s) return { ...(await vantageFrame(env.ctx, env.p, s.vantage, f.range, timeZone(), now)), ranged: true };
  if ('spend' in s) return spendFrame(env, s.spend, f.range, now);
  if ('items' in s) return { ...(await itemRows(env.ctx, env.p, s.items, view, limit ?? PICK_ROWS)), title: 'Items' };
  const r = await readerFor(env.ctx, env.p);
  if (!r) return { missing: 'this hub reads no Orrery catalog' };
  if ('report' in s) return reportSection(r, s.report.key, s.report.section);
  if ('trend' in s) return trendRows(r, s.trend);
  if ('query' in s) return savedQuery(r, s.query, limit);
  if ('ask' in s) return { ...(await askQuery(r, s.ask, limit)), title: 'Query' };
  if ('dataset' in s) return { ...(await datasetRows(r, s.dataset, f.range, limit)), ranged: true };
  const by = s.list.over ?? view.x;
  const got = await listQuery(r, s.list, limit, by ? { field: by, range: f.range } : undefined, view);
  // The chips say how the rows it shows share out, so a list narrowed by conditions, words, or the range has none rather than the whole blueprint's.
  const whole = s.list.blueprints.length === 1 && !s.list.where?.length && !s.list.search && !by;
  const distribution = view.show === 'grid' && whole ? await distributionOf(r, s.list.blueprints[0]!).catch(() => undefined) : undefined;
  return { ...got, ...(distribution !== undefined ? { distribution } : {}) };
}

/** `chosen` picks the view from the rows read, where the reader asks for one only the answer can name. */
export async function readPanel(env: WidgetEnv, spec: PanelSpec, given: PanelFilters = NO_FILTERS, chosen?: (f: Frame) => PanelView | undefined): Promise<PanelData | Unread> {
  const f = spec.range ? { ...given, range: spec.range } : given;
  const started = Date.now();
  const now = Date.now();
  const source = filled(spec.source, f.picks);
  try {
    const got = await readSource(env, source, f, spec.view, now, chosen !== undefined);
    if ('missing' in got) return got;
    if ('note' in source) return { name: 'Note', show: spec.view.show, range: f.range, note: source.note };
    if (got.note !== undefined) return { name: got.title, show: spec.view.show, range: f.range, note: got.note, ...(got.hint ? { hint: got.hint } : {}), ...(got.href ? { href: got.href } : {}) };
    const frame = got.frame ?? { columns: [], rows: [], kept: 0 };
    env.ctx.log.debug('widget.panel.read', { source: Object.keys(source)[0], show: spec.view.show, rows: frame.rows.length, ms: Date.now() - started });
    const view = chosen?.(frame) ?? got.view ?? spec.view;
    const shaped = shapeFrame(frame, view, { range: f.range, zone: timeZone(), now });
    return {
      name: got.title,
      show: view.show,
      range: f.range,
      ...(got.ranged || shaped.ranged ? { ranged: true, ...(spec.range ? { own: true } : {}) } : {}),
      ...(got.href ? { href: got.href } : {}),
      ...(got.hint ? { hint: got.hint } : {}),
      ...shaped,
      ...(spec.view.show === 'grid' && got.answer !== undefined ? { grid: { answer: view.caption !== undefined ? answerWithout(got.answer, view.caption) : got.answer, ...(got.distribution !== undefined ? { distribution: got.distribution } : {}) } } : {}),
      ...(frame.rows.length ? {} : { empty: 'Nothing matches yet.' }),
    };
  } catch (err) {
    const error = (err as Error).name === 'TimeoutError' ? 'Orrery did not answer in time' : (err as Error).message;
    if (err instanceof DatasetMissing || (err instanceof HttpError && err.status < 500)) return { missing: error };
    env.ctx.log.warn('widget.panel.failed', { source: Object.keys(source)[0], error, ms: Date.now() - started });
    throw err;
  }
}
