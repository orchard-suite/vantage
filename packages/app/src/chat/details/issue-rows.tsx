// upstream: t3code thread.issues@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/**
 * The items the conversation changed, from T3's linked issue rows: each one
 * the hub's tools changed in a call that finished, and the item the
 * conversation was opened from, with its key, its title, and its state as
 * the hub says them now. The first five show; the rest wait behind a
 * button. A row opens the item's page.
 */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { Conversation } from '../state/conversation.ts';
import { hubThing, hubToolAction, hubToolTargets } from '../work-log/hub-tool-sentences.ts';
import { cn } from '../ui/cn.ts';
import { FlagIcon } from '../ui/icons.tsx';
import { DETAILS_ICON_CLASS, RowStatus, ThreadDetailsLink, ThreadDetailsMoreButton, ThreadDetailsSection } from './details-parts.tsx';
import { hubFetch } from '../../lib/door.ts';

const ITEM_KEY = /^[A-Z][A-Z0-9]{1,11}-\d{1,9}$/;
const ITEM_PAGE = /\/work\/([A-Z][A-Z0-9]{1,11}-\d{1,9})(?:[/?#]|$)/;
const COLLAPSED_COUNT = 5;

export interface ChangedItem {
  readonly key: string;
  /** It was opened from it, rather than changed. */
  readonly about: boolean;
}

/** The items a conversation touched, newest first: the ones it changed, then the one it was opened from. */
export function changedItems(c: Pick<Conversation, 'entries'> | undefined): readonly ChangedItem[] {
  if (!c) return [];
  const seen = new Map<string, ChangedItem>();
  for (const e of c.entries.toReversed()) {
    if (e.kind === 'tool' && e.ended !== undefined && !e.ended.error && hubToolAction(e.name) === 'edit') {
      for (const target of hubToolTargets(e.input)) {
        const key = hubThing(target).toUpperCase();
        if (ITEM_KEY.test(key) && !seen.has(key)) seen.set(key, { key, about: false });
      }
    }
  }
  const aboutEntry = c.entries.find((e) => e.kind === 'about');
  const aboutKey = aboutEntry?.kind === 'about' ? ITEM_PAGE.exec(aboutEntry.about.href)?.[1] : undefined;
  if (aboutKey !== undefined && !seen.has(aboutKey)) seen.set(aboutKey, { key: aboutKey, about: true });
  return [...seen.values()];
}

interface ItemRow {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: string;
  readonly workspace: string;
}

/** The hub's one read for many items by key, with only the fields a row shows. */
export const itemsQueryPath = (keys: readonly string[]): string => `/api/v1/items?${new URLSearchParams({ query: `key: ${keys.join(',')}`, fields: 'key,title,state,class,workspace' })}`;

async function readItems(keys: readonly string[], signal: AbortSignal): Promise<ReadonlyMap<string, ItemRow>> {
  const res = await hubFetch(itemsQueryPath(keys), { signal, headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`The hub answered ${res.status}`);
  const body = (await res.json()) as { readonly rows?: readonly ItemRow[] };
  return new Map((body.rows ?? []).map((r) => [r.key, r]));
}

export const itemHref = (row: Pick<ItemRow, 'workspace' | 'key'>): string => `/w/${encodeURIComponent(row.workspace)}/work/${encodeURIComponent(row.key)}`;

export function ThreadDetailsIssueRows({ conversation, compact }: { readonly conversation: Conversation | undefined; readonly compact: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const items = changedItems(conversation);
  const keys = items.map((i) => i.key);
  const read = useQuery({ queryKey: ['sprout-details-items', keys], queryFn: ({ signal }) => readItems(keys, signal), enabled: keys.length > 0, staleTime: 30_000 });
  // An item the hub no longer shows this person is left out, once the hub has answered.
  const known = read.data ? items.filter((i) => read.data.has(i.key)) : items;
  if (known.length === 0) return null;
  const limit = compact ? 1 : COLLAPSED_COUNT;
  const shown = expanded ? known : known.slice(0, limit);
  return (
    <ThreadDetailsSection headingId="thread-details-issues-heading" title="Changed items" showHeading={!compact}>
      <ul data-thread-details-issue-list className="m-0 flex max-h-60 list-none flex-col overflow-y-auto p-0">
        {shown.map((item) => {
          const row = read.data?.get(item.key);
          const done = row?.class === 'done';
          return (
            <li key={item.key}>
              <ThreadDetailsLink href={row ? itemHref(row) : undefined} aria-label={`Item ${item.key}: ${row?.title ?? 'loading'}`} className={cn(row ? undefined : 'pointer-events-none')}>
                <FlagIcon className={cn(DETAILS_ICON_CLASS, done && 'text-ok-ink')} />
                <span className="shrink-0 font-mono text-muted text-xs">{item.key}</span>
                <span className="min-w-0 flex-1 truncate text-ink">{row?.title ?? ''}</span>
                {row ? <RowStatus>{item.about ? `Opened from · ${row.state}` : row.state}</RowStatus> : null}
              </ThreadDetailsLink>
            </li>
          );
        })}
      </ul>
      {known.length > limit ? <ThreadDetailsMoreButton expanded={expanded} remaining={known.length - limit} onToggle={() => setExpanded((v) => !v)} /> : null}
    </ThreadDetailsSection>
  );
}
