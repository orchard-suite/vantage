/**
 * The preview hub's job runs this month, as the catalog's agent_run entries
 * answer them, for the Money room's Jobs tab: a weekday status job that ran
 * thirty times on the 9th, a nightly review whose new version on the 15th
 * cost far more per run, Ada's classifier with a few runs nobody priced,
 * and a day brief whose runs cost more on the 4th on the same version.
 * The days fall in the preview's time zone, America/Chicago.
 */
import { dayOf } from '../packages/hub/src/day.ts';

type Run = { readonly install: string; readonly person: string | null; readonly day: number; readonly hour: number; readonly minute: number; readonly cost: number | null; readonly version: number; readonly model: string; readonly state: string };

/** The installs the seed made, by template; set once the seed has them. */
export const RUN_INSTALLS: { status?: string; review?: string; classifier?: string; briefs?: readonly { readonly install: string; readonly person: string }[] } = {};

/** A number from 0 to 1 from a string, so the preview draws the same every time. */
function noise(key: string): number {
  const seed = [...key].reduce((s, c) => (s * 31 + c.charCodeAt(0)) % 2147483647, 11);
  return Math.abs(Math.sin(seed) * 10000) % 1;
}

const weekday = (month: string, day: number): boolean => ![0, 6].includes(new Date(`${month}-${String(day).padStart(2, '0')}T12:00:00Z`).getUTCDay());
const near = (key: string, usual: number, spread = 0.3): number => Math.round(usual * (1 - spread / 2 + noise(key) * spread) * 100) / 100;

function runsOf(month: string, today: number): Run[] {
  const out: Run[] = [];
  const { status, review, classifier, briefs = [] } = RUN_INSTALLS;
  for (let day = 1; day <= today; day++) {
    if (status && weekday(month, day)) {
      const n = day === 9 ? 30 : 1;
      for (let i = 0; i < n; i++) out.push({ install: status, person: null, day, hour: 7 + Math.floor((i * 9) / n), minute: (i * 7) % 60, cost: near(`s${day}${i}`, 0.5), version: day < 12 ? 12 : 13, model: 'claude-sonnet-5-5', state: 'done' });
    }
    if (review) {
      const version = day < 15 ? 40 : day === 15 ? 41 : 42;
      for (let i = 0; i < (day % 3 ? 1 : 2); i++) out.push({ install: review, person: null, day, hour: 2, minute: 5 + i * 20, cost: day === 15 && i === 0 ? 19.8 : near(`r${day}${i}`, day === 15 ? 2.6 : 1.5), version, model: 'claude-opus-5-5', state: 'done' });
      if (day === 15) out.push({ install: review, person: null, day, hour: 2, minute: 50, cost: 2.4, version, model: 'claude-opus-5-5', state: 'done' });
    }
    if (classifier) out.push({ install: classifier, person: 'ada@example.com', day, hour: 2, minute: 0, cost: [3, 7, 10, 13].includes(day) ? null : near(`c${day}`, 0.3), version: 3, model: 'claude-sonnet-5-5', state: day === 10 ? 'failed' : 'done' });
    for (const b of briefs)
      for (const hour of [7, 17]) out.push({ install: b.install, person: b.person, day, hour, minute: 0, cost: near(`b${b.person}${day}${hour}`, day === 4 ? 2.5 : 0.15), version: 1, model: 'claude-sonnet-5-5', state: 'done' });
  }
  return out;
}

/** The answer to a catalog query of agent_run, in the columns it asked for. */
export function agentRunAnswer(columns: readonly string[]): { columns: { id: string }[]; rows: { values: unknown[] }[] } {
  const now = dayOf();
  const month = now.slice(0, 7);
  const rows = runsOf(month, Number(now.slice(8))).map((r) => {
    // America/Chicago in winter is six hours behind UTC.
    const at = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, r.day, r.hour + 6, r.minute)).toISOString();
    const v: Record<string, unknown> = { install: r.install, person: r.person, state: r.state, cost_usd: r.cost, requested_at: at, run_id: `run-${r.install}-${r.day}-${r.hour}-${r.minute}`, started_at: at, ended_at: at, version: r.version, model: r.model };
    return { values: columns.map((c) => v[c] ?? null) };
  });
  return { columns: columns.map((id) => ({ id })), rows };
}
