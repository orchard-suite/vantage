/**
 * A panel's Vantage source (VAN-5072): the hub's own numbers over the
 * dashboard's range, read as the person. Agent runs count what the Floor
 * would list for them; shipped counts what Today's Shipped counts.
 */
import { meant } from '@vantage/render/chart';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { floorCounts } from '../../floor/read.ts';
import { ENDED_WORD } from '../../floor/words.ts';
import { shippedLately } from '../../desk/panel.ts';
import { RANGE_MS, type Range } from '../../dashboards/range.ts';
import type { Frame, FrameColumn } from './frame.ts';
import { METRIC_WORD, type VantageMetric } from './names.ts';
import { buildersHref } from '../../floor/words.ts';

/** Every day of the range, oldest first, so a quiet day shows as zero and not as missing. */
function days(since: number, now: number, zone: string): string[] {
  const out: string[] = [];
  for (let t = since; t <= now; t += 86_400_000) out.push(new Date(t).toLocaleDateString('en-CA', { timeZone: zone }));
  return [...new Set(out)];
}

/** How a run's end is colored: one that finished went well, one cut off is worth a look, and one that stopped answering did not go well. */
const ENDED_MEANS: FrameColumn['means'] = { [ENDED_WORD['finished']!]: meant('ok'), [ENDED_WORD['restarted']!]: meant('look'), [ENDED_WORD['lost']!]: meant('off'), [ENDED_WORD['lapsed']!]: meant('off') };

const counted = (title: string, rows: readonly { readonly key: string; readonly n: number }[], means?: FrameColumn['means']): Frame => ({ columns: [{ id: 'key', title, ...(means ? { means } : {}) }, { id: 'n', title: 'Runs', kind: 'number' }], rows: rows.map((r) => ({ key: r.key, values: [r.key, r.n] })), kept: rows.length });

export async function vantageFrame(ctx: AppContext, p: Principal, metric: VantageMetric, range: Range, zone: string, now: number): Promise<{ readonly frame: Frame; readonly title: string; readonly href?: string }> {
  const since = now - RANGE_MS[range];
  const title = METRIC_WORD[metric];
  if (metric === 'shipped') {
    const rows = await shippedLately(ctx, p, new Date(since));
    const per = new Map<string, number>();
    for (const s of rows) {
      const d = new Date(s.at).toLocaleDateString('en-CA', { timeZone: zone });
      per.set(d, (per.get(d) ?? 0) + 1);
    }
    const all = days(since, now, zone);
    return { title, frame: { columns: [{ id: 'day', title: 'Day', kind: 'datetime' }, { id: 'n', title: 'Shipped', kind: 'number' }], rows: all.map((d) => ({ key: d, values: [d, per.get(d) ?? 0] })), kept: all.length } };
  }
  if (metric === 'agent-runs') {
    const got = new Map((await floorCounts(ctx, p, new Date(since), zone, 'day')).map((r) => [r.key, r.n]));
    const all = days(since, now, zone);
    return { title, href: buildersHref(), frame: { columns: [{ id: 'day', title: 'Day', kind: 'datetime' }, { id: 'n', title: 'Runs', kind: 'number' }], rows: all.map((d) => ({ key: d, values: [d, got.get(d) ?? 0] })), kept: all.length } };
  }
  const by = metric === 'agent-runs-by-job' ? 'job' : 'state';
  const rows = (await floorCounts(ctx, p, new Date(since), zone, by)).sort((a, b) => b.n - a.n);
  const named = by === 'job' ? rows : [...rows.reduce((m, r) => m.set(ENDED_WORD[r.key] ?? r.key, (m.get(ENDED_WORD[r.key] ?? r.key) ?? 0) + r.n), new Map<string, number>())].map(([key, n]) => ({ key, n }));
  return { title, href: buildersHref(), frame: counted(by === 'job' ? 'Job' : 'How it ended', named, by === 'job' ? undefined : ENDED_MEANS) };
}
