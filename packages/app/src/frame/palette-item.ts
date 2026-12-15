/**
 * The palette's commands for the item in view (VAN-3060): the row or card
 * that had focus when the palette opened, else the one open in the peek,
 * else the item whose page this is. Each command is a call the item's own
 * page would make, through the same verbs: a move open to the reader that
 * needs no note, and Rename.
 */
import { useEffect, useState } from 'react';
import { get } from '../lib/api.ts';

/** A call to the hub, and the words for the person once it lands. */
export interface ItemCall {
  readonly method: 'POST' | 'PUT';
  readonly url: string;
  readonly body: Readonly<Record<string, unknown>>;
  readonly done: string;
}

export interface ItemCommand {
  readonly label: string;
  /** The call, or for Rename, the call made once the person gives the new title. */
  readonly call: ItemCall | ((title: string) => ItemCall);
}

const KEY = /^[A-Z][A-Z0-9]*-\d+$/;

/** The key of the item in view when the palette opens, or none. */
export function itemInView(doc: Document = document): string | null {
  const focused = (doc.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-key]')?.dataset['key'];
  const peeked = doc.querySelector<HTMLElement>('[data-key][aria-current="true"]')?.dataset['key'];
  const paged = /\/work\/([^/?#]+)/.exec(doc.location?.pathname ?? '')?.[1];
  const key = focused ?? peeked ?? (paged ? decodeURIComponent(paged) : undefined);
  return key && KEY.test(key) ? key : null;
}

interface CardPart {
  readonly key: string;
  readonly title: string;
  /** Each move open to the reader, as `label → state (needs …)`. */
  readonly moves: readonly string[];
}

/** The commands for one item's card: each move that needs no note, then Rename. */
export function commandsOf(c: CardPart): ItemCommand[] {
  const at = `/api/v1/items/${encodeURIComponent(c.key)}`;
  const moves = c.moves.flatMap((m): ItemCommand[] => {
    const hit = /^(.+?) → (\S+)$/.exec(m);
    if (!hit) return [];
    const [, label, to] = hit;
    return [{ label: `${c.key}: ${label} (to ${to})`, call: { method: 'POST', url: `${at}/move`, body: { to }, done: `${c.key} moved to ${to}` } }];
  });
  const rename: ItemCommand = { label: `${c.key}: rename "${c.title}"`, call: (title) => ({ method: 'PUT', url: '/api/v1/items', body: { item: c.key, title }, done: `${c.key} renamed` }) };
  return [...moves, rename];
}

/** The commands for the item in view, read when the palette opens. */
export function useItemCommands(open: boolean): ItemCommand[] {
  const [cmds, setCmds] = useState<ItemCommand[]>([]);
  useEffect(() => {
    if (!open) return setCmds([]);
    const key = itemInView();
    if (!key) return setCmds([]);
    const stop = new AbortController();
    get<{ card: CardPart }>(`/api/v1/items/${encodeURIComponent(key)}`, stop.signal)
      .then((a) => setCmds(commandsOf(a.card)))
      .catch(() => setCmds([]));
    return () => stop.abort();
  }, [open]);
  return cmds;
}
