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

/** A document as another names it: its space and its slug. */
export const DOCUMENT_REF = /^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;

/** What a field of a page holds (VAN-3046): words, a day, one of a few choices, people of the directory, things of the hub, or who keeps the page. */
export const FIELD_TYPES = ['text', 'date', 'choice', 'person', 'link', 'owner'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
/** A field's id, as a page's `fields:` names it. */
export const FIELD_ID = /^[a-z][a-z0-9-]*$/;

export const PageFieldSchema = z
  .object({
    id: z.string().regex(FIELD_ID, 'lower case letters, digits, and -').describe('What a page names it by, under its own fields'),
    name: z.string().min(1).max(40).describe('What a reader sees'),
    type: z.enum(FIELD_TYPES).describe('text; date, a day as YYYY-MM-DD; choice, one of choices; person, an email or a list of them, shown with their role and manager; link, the key of an item or a record or the address of a page, or a list of them; owner, who keeps the page, which nobody types'),
    choices: z.array(z.string().min(1)).min(1).optional().describe('For a choice: the values it may take'),
  })
  .strict();
export type PageField = z.output<typeof PageFieldSchema>;

/** What a page says for one field: one value, or a list. */
export const FieldValueSchema = z.union([z.string().max(2000), z.number(), z.array(z.string().max(300)).max(100)]);
export type FieldValue = z.output<typeof FieldValueSchema>;

export const PageTemplateSchema = z
  .object({
    line: z.string().min(1).describe('When to use it, in one line'),
    audience: z.string().min(1).describe('Who reads a page made from it'),
    optional: z.array(z.string().min(1)).optional().describe('The anchors of the sections a page may leave out; every other ## section is required'),
    fields: z.array(PageFieldSchema).max(12).optional().describe('What a page made from it says about itself beside its words, in the order a reader sees them: a date, its attendees, a status. When a page was last updated is read from its versions, never a field'),
  })
  .strict();

export type PageTemplate = z.output<typeof PageTemplateSchema>;
export type PageTemplateBlock = z.input<typeof PageTemplateSchema>;
