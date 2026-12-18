/**
 * The preview hub's journal: Ada's month so far, one page a day, each
 * written in sittings through the day by a few writers, as her journal job
 * and her laptop's agent write it, so the Journal tab's ribbon, pulse, and
 * history have a real month to draw. A day is written through the hub's own
 * API; only each version's writer and time are set after, since a seed
 * cannot wait a day for its clock.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { dayOf, instantOf } from '../packages/hub/src/day.ts';
import { shiftDay } from '../packages/hub/src/web/journal-days.ts';

type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const WRITERS = ['the journal job', 'vantage on a laptop', 'the close-out job'] as const;

const TOPICS = [
  'Beacon roadmap walk with Sam',
  'The Desk hover card ships',
  'Checkout latency after the cache change',
  'Payments program: the refund flow review',
  'Why the release pipeline took so long, and the fix that rebuilt it around its own images',
  'Offsite agenda for March',
  'Cy picks up the inventory sync',
  'Storefront search: the ranking test is back',
  'On-call handover and two quiet pages',
  'Vendor contract renewal for the warehouse scanners',
  'The loyalty pilot numbers',
  'Hiring: two loops for the platform role',
  'A rollback of the tax tables, and why it held',
  'Docs: the onboarding guide gets its second pass',
  'Shipping labels print twice on the old printers',
];

const SENTENCES = [
  'Sam walked the plan and the order held.',
  'The check ran twice and both runs agreed.',
  'Cy found the cause in the sync logs, a retry that never backed off.',
  'Nothing waits on Ada here; the next step belongs to the team.',
  'The numbers moved less than the dashboard first said, once the test traffic was left out.',
  'A follow-up is filed for next week, with the owner named.',
  'The vendor answered by noon and the renewal goes ahead at the same price.',
  'Two questions stay open, and both are written down where the team reads them.',
];

/** A day's subjects, each a few sentences, as many as the day was busy. */
function pageOf(day: string, subjects: number): string[] {
  const seed = Number(day.slice(8));
  return Array.from({ length: subjects }, (_, i) => {
    const title = TOPICS[(seed * 7 + i) % TOPICS.length]!;
    const body = Array.from({ length: 3 + ((seed + i) % 9) }, (_, j) => SENTENCES[(seed + i * 3 + j) % SENTENCES.length]).join(' ');
    return `## ${title}\n\n${body}\n`;
  });
}

/** How busy each day of the month was: subjects on the page, or none for a day off. */
const busy = (day: string): number => {
  const n = Number(day.slice(8));
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  if (n % 11 === 4) return 0;
  return weekday === 0 || weekday === 6 ? 2 + (n % 3) : 5 + ((n * 5) % 22);
};

export async function seedJournal(t: TestApp, call: Call, ada: { readonly headers: Record<string, string>; readonly id: string }): Promise<void> {
  const today = dayOf();
  const home = (await t.ctx.db.query<{ id: string }>("select id from workspaces where kind = 'personal' and owner_user_id = $1", [ada.id]))[0]!.id;
  for (let day = `${today.slice(0, 7)}-01`; day < today; day = shiftDay(day, 1)) {
    const parts = pageOf(day, busy(day));
    if (!parts.length) continue;
    // A sitting writes a few subjects; the next one adds more, as the day goes on.
    let minute = 6 * 60 + 40 + (Number(day.slice(8)) % 5) * 9;
    for (let upto = 1; upto <= parts.length; upto += 1 + (upto % 3)) {
      const text = `# ${day}\n\n${parts.slice(0, Math.min(upto, parts.length)).join('\n')}`;
      await call(ada.headers, 'POST', '/text/write', { writes: [{ address: `~/journal/${day}`, text }] });
      const writer = WRITERS[(upto + Number(day.slice(8))) % WRITERS.length]!;
      const at = instantOf(Date.parse(`${day}T00:00:00Z`) + minute * 60_000);
      await t.ctx.db.query('update journal_versions set agent = $3, created_at = $4 where id = (select id from journal_versions where workspace_id = $1 and day = $2 order by created_at desc, id desc limit 1)', [home, day, writer, at]);
      minute += 18 + ((upto * 37) % 140);
    }
    // The close-out job reads the day once more after midnight.
    const last = `# ${day}\n\n${parts.join('\n')}\nClosed out after midnight; nothing left open.\n`;
    await call(ada.headers, 'POST', '/text/write', { writes: [{ address: `~/journal/${day}`, text: last }] });
    await t.ctx.db.query('update journal_versions set agent = $3, created_at = $4 where id = (select id from journal_versions where workspace_id = $1 and day = $2 order by created_at desc, id desc limit 1)', [home, day, 'the close-out job', instantOf(Date.parse(`${day}T00:00:00Z`) + (24 * 60 + 95) * 60_000)]);
  }
}
