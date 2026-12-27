/**
 * The hub writes an insight's title for a person new to the program
 * (VAN-0023): every item or record its detector names by key is named by
 * what it is and its own title, whole ("decision record "Claims expire""),
 * which a newcomer can read, while the title stays one line a newcomer
 * reads at once; past that, by what it is alone ("a decision record"), and
 * the body names it. A key the hub cannot find stays as it is.
 */
import type { Db } from '../db/db.ts';
import { WRITTEN_TITLE_MAX } from '../tracking/state.ts';
import { keysIn } from '../writing/title.ts';

/** What an item is called by the kind it builds on, where its title does not fit. */
const NOUNS: Readonly<Record<string, string>> = {
  'roadmap-item': 'a roadmap item',
  goal: 'a goal',
  milestone: 'a milestone',
  insight: 'a finding',
  risk: 'a risk',
  unknown: 'a question',
  'follow-up': 'a follow-up',
  request: 'a request',
  order: 'a past order',
  plan: 'a plan',
  proposal: 'a proposal',
  task: 'a task',
};

export interface Named {
  readonly title: string;
  /** What it is, in a few words. */
  readonly noun: string;
}

/** The title of each item and record named by these keys that the hub holds, and what each is. */
export async function titlesOf(db: Db, orgId: string, keys: readonly string[]): Promise<Map<string, Named>> {
  if (!keys.length) return new Map();
  const rows = await db.query<{ key: string; title: string; root: string | null }>(
    `select i.key, i.title, k.root from items i join item_kinds k on k.id = i.kind_id where i.org_id = $1 and i.key = any($2::text[])
     union all
     select g.prefix || '-' || lpad(d.number::text, 4, '0') as key, d.title, 'record' as root from decisions d join decision_registries g on g.id = d.registry_id
      where d.org_id = $1 and g.prefix || '-' || lpad(d.number::text, 4, '0') = any($2::text[])`,
    [orgId, keys],
  );
  return new Map(rows.map((r) => [r.key, { title: r.title, noun: r.root === 'record' ? 'a decision record' : (NOUNS[r.root ?? ''] ?? 'a work item') }]));
}

const KEY = /\b[A-Z][A-Z0-9]{1,9}-\d+\b/g;

/** A title with each key named: by what it is and its title, whole, while the line fits; else by what it is. */
export async function namedTitle(db: Db, orgId: string, title: string): Promise<string> {
  if (!keysIn(title).length) return title;
  const names = await titlesOf(db, orgId, keysIn(title));
  const whole = new Set<string>();
  const write = (): string => title.replace(KEY, (k) => (whole.has(k) ? `${names.get(k)!.noun.replace(/^an? /, '')} "${names.get(k)!.title}"` : (names.get(k)?.noun ?? k)));
  for (const k of keysIn(title).filter((x) => names.has(x))) {
    whole.add(k);
    if (write().length > WRITTEN_TITLE_MAX) whole.delete(k);
  }
  const out = write();
  return out.charAt(0).toUpperCase() + out.slice(1);
}
