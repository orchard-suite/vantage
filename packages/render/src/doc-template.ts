/**
 * The check on a page made from a template (VAN-3046): each `##` section
 * the template requires is on the page, found by its anchor, and a section
 * that still says what the template said is not written yet.
 */
import { fieldProblem, fieldsOf, SHIPPED_TEMPLATES, type Diagnostic, type Model, type TemplateText } from '@vantage/model';
import type { DocPage } from './doc.ts';
import { renderDoc } from './doc.ts';

/** Where a space's own templates come from, by the address a page names. */
export interface TemplateSource {
  get(ref: string): TemplateText | undefined;
  /** The template of the folder the document sits in, whose fields its pages carry too. */
  readonly folder?: TemplateText | undefined;
}

/** One section a template gives a page. */
export interface TemplateSection {
  readonly id: string;
  readonly heading: string;
  readonly required: boolean;
  /** What the template says the writer puts there, as plain text. */
  readonly says: string;
}

const pageOf = (markdown: string): DocPage => renderDoc('page', markdown);

/** The sections of a template, in its order: its `##` headings, each required unless the template says it may be left out. */
export function templateSections(t: Pick<TemplateText, 'text' | 'optional'>): TemplateSection[] {
  const page = pageOf(t.text);
  const top = new Set(page.headings.filter((h) => h.level === 2).map((h) => h.id));
  return page.sections.filter((s) => top.has(s.id)).map((s) => ({ id: s.id, heading: s.heading, required: !t.optional?.includes(s.id), says: s.text }));
}

/** The sections a template requires that a page has no heading for. */
export function missingSections(sections: readonly TemplateSection[], page: Pick<DocPage, 'headings'>): TemplateSection[] {
  const has = new Set(page.headings.map((h) => h.id));
  return sections.filter((s) => s.required && !has.has(s.id));
}

/** The sections of a page that still say only what the template said. */
export function unwrittenSections(sections: readonly TemplateSection[], page: Pick<DocPage, 'sections'>): TemplateSection[] {
  const now = new Map(page.sections.map((s) => [s.id, s.text]));
  return sections.filter((s) => s.says !== '' && now.get(s.id) === s.says);
}

/** The template a document holds: its one page and what its `template:` block says; undefined for a document that is none. */
export function templateFrom(model: Model, textOf: (view: Extract<Model['views'][number], { kind: 'doc' }>) => string | undefined): TemplateText | undefined {
  if (!model.template) return undefined;
  const views = model.views.filter((v) => v.kind === 'doc');
  const text = views.length === 1 ? textOf(views[0]!) : undefined;
  return text === undefined ? undefined : { ...model.template, title: model.title, text };
}

const names = (list: readonly TemplateSection[]): string => list.map((s) => `${s.heading} (#${s.id})`).join(', ');

export function templateDiagnostics(model: Model, pages: ReadonlyMap<string, DocPage>, source: TemplateSource | undefined): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (model.template) {
    const views = model.views.filter((v) => v.kind === 'doc');
    const page = views.length === 1 && model.views.length === 1 ? pages.get(views[0]!.id) : undefined;
    if (!page) out.push({ severity: 'error', code: 'template-page', message: `a page template holds one page, and this document holds ${model.views.length} views`, path: 'template', hint: 'Keep one kind: doc view, the page a new one starts as' });
    else {
      const ids = new Set(page.headings.filter((h) => h.level === 2).map((h) => h.id));
      if (!ids.size) out.push({ severity: 'error', code: 'template-page', message: 'the page template has no ## section, so it asks nothing of a page', path: `views.${views[0]!.id}`, hint: 'Give the page a ## heading for each section, and say under it what goes there' });
      for (const id of model.template.optional ?? []) if (!ids.has(id)) out.push({ severity: 'error', code: 'template-page', message: `the page template lets a page leave out #${id}, and it has no such section`, path: 'template.optional', hint: `Its sections: ${[...ids].map((x) => `#${x}`).join(', ') || 'none'}` });
    }
  }
  const twice = model.template?.fields?.find((f, i, all) => all.findIndex((x) => x.id === f.id) < i);
  if (twice) out.push({ severity: 'error', code: 'template-field', message: `the page template defines the field ${twice.id} twice`, path: 'template.fields' });
  for (const f of model.template?.fields ?? []) if ((f.type === 'choice') !== (f.choices !== undefined)) out.push({ severity: 'error', code: 'template-field', message: f.choices ? `the field ${f.id} lists choices, and it is a ${f.type}` : `the field ${f.id} is a choice, and it lists none`, path: 'template.fields', hint: 'A field of type choice lists its choices, and no other type does' });
  for (const v of model.views) if (v.kind === 'doc') out.push(...fieldDiagnostics(v, source));
  for (const v of model.views) {
    if (v.kind !== 'doc' || v.template === undefined) continue;
    const page = pages.get(v.id);
    if (!page) continue;
    const shipped = Object.hasOwn(SHIPPED_TEMPLATES, v.template) ? SHIPPED_TEMPLATES[v.template] : undefined;
    const t = shipped ?? source?.get(v.template);
    const path = `views.${v.id}`;
    if (!t) {
      // A folder on a disk cannot see a space's templates; the hub checks those.
      if (source || !v.template.includes('/')) out.push({ severity: 'warning', code: 'template-unknown', message: `page ${v.id} names the template ${v.template}, and no template of that name reaches this space`, path: `${path}.template`, hint: 'vantage_outline page-templates lists the ones you may name' });
      continue;
    }
    const sections = templateSections(t);
    const missing = missingSections(sections, page);
    if (missing.length) out.push({ severity: 'warning', code: 'template-section-missing', message: `page ${v.id} was made from the template ${t.title} and lacks ${missing.length === 1 ? 'a section' : 'sections'} it requires: ${names(missing)}`, path, targets: missing.map((s) => s.id), hint: 'Write each as a ## heading; a heading in other words keeps its place with the anchor, ## Your words {#anchor}' });
    const unwritten = unwrittenSections(sections, page);
    if (unwritten.length) out.push({ severity: 'info', code: 'template-section-unwritten', message: `page ${v.id} still says only what its template said under ${names(unwritten)}`, path, targets: unwritten.map((s) => s.id), hint: 'Put the page\'s own words there, or take an optional section out' });
  }
  return out;
}

/** What is wrong with the values a page gives its fields. A value is never a reason to refuse a save: a template that changes would hold every page made from it. */
function fieldDiagnostics(v: Extract<Model['views'][number], { kind: 'doc' }>, source: TemplateSource | undefined): Diagnostic[] {
  const own = v.template === undefined ? undefined : (Object.hasOwn(SHIPPED_TEMPLATES, v.template) ? SHIPPED_TEMPLATES[v.template] : source?.get(v.template));
  // A folder on a disk knows neither a space's templates nor the folder the page sits in; the hub checks those.
  const known = source !== undefined;
  const fields = fieldsOf(own?.fields, source?.folder?.fields);
  return Object.entries(v.fields ?? {}).flatMap(([id, value]): Diagnostic[] => {
    const field = fields.find((f) => f.id === id);
    const path = `views.${v.id}.fields.${id}`;
    if (!field) return known ? [{ severity: 'warning', code: 'template-field-unknown', message: `page ${v.id} gives a value for ${id}, and neither its template nor its folder's defines that field`, path, hint: fields.length ? `Its fields: ${fields.map((f) => f.id).join(', ')}` : 'Name a template with fields, or set one on its folder' }] : [];
    const wrong = fieldProblem(field, value);
    return wrong ? [{ severity: 'warning', code: 'template-field-value', message: `page ${v.id}: ${field.name} ${wrong}`, path, ...(field.type === 'owner' ? { hint: 'Set who keeps a page at its own address with /stale after it: { op: set, path: owner }' } : {}) }] : [];
  });
}
