/**
 * What people ask Sprout for that nothing here makes (ORC-0069 point 10):
 * each miss is counted by the kind of thing it would have made, from a
 * closed list, and holds nothing of who asked, where, or in what words.
 * The organization's admins read the counts and learn what is worth
 * building next.
 */
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';

/** The kinds of thing a person may ask for, each as its count reads. */
export const GAPS = {
  deck: 'A deck of slides',
  document: 'A document',
  spreadsheet: 'A spreadsheet',
  report: 'A report or a dashboard',
  analysis: 'An analysis of data',
  research: 'Research on a subject',
  website: 'A website or a page',
  app: 'An app or a tool',
  'code-change': 'A change to code',
  automation: 'A job that runs by itself',
  design: 'A design or a drawing',
  image: 'A picture',
  video: 'A video',
  audio: 'A sound recording',
  message: 'A message or a campaign',
  booking: 'A booking or a purchase',
  other: 'Something else',
} as const;
export type Gap = keyof typeof GAPS;
export const GAP_KINDS = Object.keys(GAPS) as [Gap, ...Gap[]];

/** Counts one miss. */
export async function countGap(db: Db, orgId: string, makes: Gap): Promise<void> {
  await db.query('insert into sprout_gaps (id, org_id, makes) values ($1, $2, $3)', [`gap_${randomId()}`, orgId, makes]);
}

/** One kind of thing people asked for that nothing here makes, and how often. */
export interface GapCount {
  readonly makes: string;
  readonly times: number;
}

/** The counts of the days from one through another in a zone, the most asked first. */
export async function gapsIn(db: Db, orgId: string, s: { readonly from: string; readonly to: string }, zone: string): Promise<GapCount[]> {
  const rows = await db.query<{ makes: string; times: number }>("select makes, count(*)::int as times from sprout_gaps where org_id = $1 and at >= $2::date::timestamp at time zone $4 and at < ($3::date + 1)::timestamp at time zone $4 group by makes order by times desc, makes", [orgId, s.from, s.to, zone]);
  return rows.map((r) => ({ makes: (GAPS as Readonly<Record<string, string>>)[r.makes] ?? r.makes, times: r.times }));
}
