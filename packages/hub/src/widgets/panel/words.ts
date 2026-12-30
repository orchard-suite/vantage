/** A panel in words, for an outline and the builder's summary (VAN-5072): what it reads, and how it draws it. Pure. */
import { RANGE_WORD } from '../../dashboards/range.ts';
import { CHART_WORD, isChartKind } from '@vantage/render/chart';
import { type PanelSource, type PanelSpec, type PanelView } from './spec.ts';
import { METRIC_WORD, SPEND_WORD, sourceKind, ysOf, type Show, type SourceKind, type Total } from './names.ts';

export function sourceWords(s: PanelSource): string {
  if ('list' in s) return `the ${s.list.blueprints.join(' and ')} list in Orrery${s.list.sort?.length ? `, by ${s.list.sort.map((o) => `${o.field}${o.desc ? ' high to low' : ''}`).join(', then ')}` : ''}`;
  if ("trend" in s) return `${s.trend.field} of ${s.trend.pick.length ? `${s.trend.pick.length} ` : "the first "}${s.trend.blueprint} in Orrery, each a series`;
  if ('query' in s) return `the Orrery saved query ${s.query}`;
  if ('ask' in s) return 'a query made here, asked of Orrery';
  if ('dataset' in s) return `the Orrery dataset ${s.dataset}`;
  if ('vantage' in s) return METRIC_WORD[s.vantage].toLowerCase();
  if ('spend' in s) return `what AI cost ${s.spend.scope}: ${SPEND_WORD[s.spend.what].toLowerCase()}`;
  if ('items' in s) return `the items that match ${s.items.query}`;
  if ('report' in s) return `the ${s.report.section} section of the Orrery report ${s.report.key}`;
  return 'a note';
}

export function viewWords(v: PanelView): string {
  const what = isChartKind(v.show) ? `a ${CHART_WORD[v.show].toLowerCase()} chart` : v.show === 'grid' ? "Orrery's grid" : v.show === 'stat' ? 'one number' : v.show === 'headline' ? 'the first row\'s numbers' : v.show === 'meters' ? 'a bar for each row' : v.show === 'share' ? 'one bar split in parts' : `a ${v.show}`;
  const ys = ysOf(v);
  return [what, ys.length ? `of ${ys.join(', ')}` : '', v.x ? `along ${v.x}` : '', v.split ? `split by ${v.split}` : ''].filter(Boolean).join(' ');
}

export const panelWords = (p: PanelSpec): string => (sourceKind(p.source) === 'note' ? 'a note' : sourceKind(p.source) === 'report' ? sourceWords(p.source) : `${sourceWords(p.source)}, drawn as ${viewWords(p.view)}${p.range ? `, over the ${RANGE_WORD[p.range].toLowerCase()}` : ''}`);

/** Each view's name in the builder. */
export const SHOW_WORD: Readonly<Record<Show, string>> = { grid: "Orrery's grid", table: 'Table', list: 'List', stat: 'One number', headline: 'Headline numbers', gauge: 'Gauge', meters: 'Bars beside a limit', share: 'One bar, split', ...CHART_WORD };

/** Each source's name in the builder, and what it reads. */
export const SOURCE_WORD: Readonly<Record<SourceKind, { readonly name: string; readonly says: string }>> = {
  list: { name: 'A list in Orrery', says: 'One or more blueprints, sorted and narrowed as in Orrery' },
  trend: { name: 'A trend', says: 'One trend field of the resources you pick, each a series' },
  query: { name: 'A saved query', says: 'An Orrery query you saved or that was shared with you' },
  dataset: { name: 'A dataset', says: 'A table Orrery publishes from outside the catalog' },
  vantage: { name: 'Vantage', says: "The hub's own numbers: agent runs and shipped work" },
  spend: { name: 'AI spend', says: 'What AI cost a department and all under it, from this hub' },
  ask: { name: 'A query here', says: 'An Orrery query written here, as Orrery takes it' },
  note: { name: 'A note', says: 'A few lines of text, such as what the board is for' },
  items: { name: 'Items here', says: "This hub's items, by an item query, as the reader may see them" },
  report: { name: 'A report section', says: "One section of an Orrery report's newest edition" },
};

export const TOTAL_WORD: Readonly<Record<Total, string>> = { sum: 'Add them up', avg: 'Average', min: 'Lowest', max: 'Highest', count: 'Count', last: 'Newest' };
