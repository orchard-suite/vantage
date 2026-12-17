/**
 * A Confluence mirror's mapping (VAN-3202). It names which pages are
 * template pages, kept as items of the mirror's own type rather than as
 * pages: each rule matches by a title pattern, by the page or folder a page
 * sits under at any depth (a title pattern too, or an id), or both, and
 * places what the page holds as an import mapping places a ticket
 * (`tracking/import-map.ts`), its fields being the page's headings and the
 * cells of its two-column tables. Only a leaf page is ever an item: a page
 * with pages under it is part of the tree, a folder, whatever its title. A
 * page no rule matches is a page. A mapping with no rules keeps every page
 * as a page and makes no item.
 */
import { parse } from 'yaml';
import { z } from 'zod';
import type { WikiNode } from '@vantage/connectors';
import { HttpError } from '../http.ts';
import { checkMapping, type Mapping } from '../tracking/import-map.ts';

const MatchSchema = z
  .object({
    title: z.string().trim().min(1).optional().describe('A title pattern; * stands for any words: "Release approval: *"'),
    under: z.string().trim().min(1).optional().describe('A page or folder the page sits under, at any depth: its id, or a title pattern where * stands for any words: "*CAB and Release Management*"'),
  })
  .strict()
  .refine((m) => m.title !== undefined || m.under !== undefined, 'a match names a title, a page it sits under, or both');

export type WikiMatch = z.output<typeof MatchSchema>;

export interface WikiRule {
  readonly match: WikiMatch;
  readonly mapping: Mapping;
  /** Whether the rule names the field its state is read from. */
  readonly stated: boolean;
}

export interface WikiMapping {
  readonly items: readonly WikiRule[];
}

const RuleSchema = z.object({ match: MatchSchema }).passthrough();
const WikiMappingSchema = z.object({ items: z.array(RuleSchema).max(50).default([]) }).strict();

/** A rule's own placement, with the state field a template page seldom has made optional. */
const ruleMapping = (rest: Record<string, unknown>): Mapping => checkMapping({ state: 'Status', states: {}, ...rest });

/** The mapping a page's document is read by: it maps no one, so every person is found by their account. */
export const plainMapping = (): Mapping => ruleMapping({});

/** The mapping a Confluence mirror keeps, read; throws 400 with the reason when it is not one. */
export function parseWikiMapping(text: string): WikiMapping {
  let raw: unknown;
  try {
    raw = text.trim() ? parse(text) : {};
  } catch (err) {
    throw new HttpError(400, `the mapping is not YAML: ${(err as Error).message}`);
  }
  const got = WikiMappingSchema.safeParse(raw ?? {});
  if (!got.success) throw new HttpError(400, `the mapping does not fit: ${got.error.issues.map((i) => `${i.path.join('.') || 'mapping'}: ${i.message}`).join('; ')}`);
  return { items: got.data.items.map(({ match, ...rest }) => ({ match, mapping: ruleMapping(rest), stated: 'state' in rest })) };
}

const tests = new Map<string, RegExp>();

/** A title pattern as a test: case and spacing aside, * stands for anything. */
function titleTest(pattern: string): RegExp {
  let got = tests.get(pattern);
  if (!got) {
    const parts = pattern.trim().toLowerCase().split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));
    got = new RegExp(`^${parts.join('.*')}$`);
    tests.set(pattern, got);
  }
  return got;
}

/** The nodes with nodes under them, by tree: a node among them is a folder of the tree, never an item. */
const parentsOf = new WeakMap<ReadonlyMap<string, WikiNode>, ReadonlySet<string>>();

function parents(byId: ReadonlyMap<string, WikiNode>): ReadonlySet<string> {
  let got = parentsOf.get(byId);
  if (!got) {
    got = new Set([...byId.values()].flatMap((n) => (n.parent && !n.restricted ? [n.parent] : [])));
    parentsOf.set(byId, got);
  }
  return got;
}

/** Which rule, if any, makes a node an item; the first that matches wins. Only a leaf page is ever one. */
export function ruleFor(rules: readonly WikiRule[], node: WikiNode, byId: ReadonlyMap<string, WikiNode>): WikiRule | undefined {
  if (node.kind !== 'page' || node.restricted || parents(byId).has(node.id)) return undefined;
  const above: WikiNode[] = [];
  for (let at = node.parent ? byId.get(node.parent) : undefined, seen = new Set<string>(); at && !seen.has(at.id); at = at.parent ? byId.get(at.parent) : undefined) {
    seen.add(at.id);
    above.push(at);
  }
  const titled = (pattern: string | undefined, title: string): boolean => pattern === undefined || titleTest(pattern).test(title.trim().toLowerCase());
  return rules.find(({ match: { title, under } }) => titled(title, node.title) && (under === undefined || above.some((a) => a.id === under || titled(under, a.title))));
}
