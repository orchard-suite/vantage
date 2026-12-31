/**
 * A page template (VAN-3046): a page that says what a page of its kind must
 * hold. A document with a `template:` block and one page is a template: its
 * `##` headings are the sections every page made from it must have, and the
 * words under each tell the writer what goes there. A page made from one
 * names it, `template: runbook`, or `template: shop/release-note@2`.
 */
import { z } from 'zod';

/** A template as a page names it: one Vantage ships, by its id, or a space's own by its document's address, with the edition it pins. */
export const TEMPLATE_REF = /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9-]*(?:@\d+)?)?$/;

export const PageTemplateSchema = z
  .object({
    line: z.string().min(1).describe('When to use it, in one line'),
    audience: z.string().min(1).describe('Who reads a page made from it'),
    optional: z.array(z.string().min(1)).optional().describe('The anchors of the sections a page may leave out; every other ## section is required'),
  })
  .strict();

export type PageTemplate = z.output<typeof PageTemplateSchema>;
export type PageTemplateBlock = z.input<typeof PageTemplateSchema>;
