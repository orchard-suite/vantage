/**
 * A panel of one section of an Orrery report (`source: { report: { key,
 * section } }`): the section of its newest edition, drawn as Markdown by
 * Orrery, read as the person who opens the dashboard through the catalog's
 * `for=`, as the report widget reads a report. Its head says which edition
 * it is, and it opens that edition in Orrery. A section the edition does
 * not hold says so in place, with the sections it does.
 */
import { z } from 'zod';
import { HttpError } from '../../http.ts';
import type { Reader } from './orrery.ts';

const SectionSchema = z
  .object({
    report: z.object({ key: z.string(), title: z.string() }).loose(),
    edition: z.object({ number: z.number(), publishedAt: z.string(), period: z.string().optional() }).loose(),
    section: z.string(),
    markdown: z.string().nullable(),
    sections: z.array(z.string()).default([]),
  })
  .loose();

/** A report section as a panel draws it, or why it shows none. */
export type SectionRead = { readonly title: string; readonly note: string; readonly hint: string; readonly href?: string } | { readonly missing: string };

/** The day an edition was published, as its head says it. */
const dayText = (iso: string): string => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

export async function reportSection(r: Reader, key: string, section: string): Promise<SectionRead> {
  let got: z.infer<typeof SectionSchema>;
  try {
    got = SectionSchema.parse(await r.call('GET', `/v1/reports/${encodeURIComponent(key)}/section?name=${encodeURIComponent(section)}`));
  } catch (err) {
    if (err instanceof HttpError && (err.status === 404 || err.status === 403)) return { missing: `${key} is not a report you may read in Orrery, or it has no edition yet` };
    throw err;
  }
  const href = r.page(`/reports/${encodeURIComponent(got.report.key)}?edition=${got.edition.number}`);
  const hint = `Edition ${got.edition.number}, ${dayText(got.edition.publishedAt)}`;
  const note = got.markdown ?? `Edition ${got.edition.number} of ${got.report.title} has no section "${section}".${got.sections.length ? ` Its sections are ${got.sections.map((s) => `"${s}"`).join(', ')}.` : ''}`;
  return { title: `${got.report.title}: ${got.section}`, note, hint, ...(href ? { href } : {}) };
}
