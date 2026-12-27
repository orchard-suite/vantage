/**
 * Orchestrate as the address asks for it, before the hub answers. The head
 * holds every open row whatever the zoom, so a switch between the map and
 * the List, a zoom to a program or an epic, and a change of what the page
 * shows are drawn at once from the rows at hand; the hub's own answer
 * follows and says the same. The board, which the epic lines under the map
 * need, is read apart (VAN-3180).
 */
import { useRef } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { LENSES } from '../../../hub/src/web/orchestrate-work-model.ts';
import type { FilterBar } from '../../../hub/src/web/work-bulk.ts';
import type { OrchestrateBoard, OrchestrateHead, OrchestratePage, PlaceWork } from '../../../hub/src/web/orchestrate-zoom.ts';
import { get } from '../lib/api.ts';
import { BOARDS } from '../lib/started.ts';
import { placeAt, type Field } from './orchestrate-field.ts';
import { hrefTo } from './orchestrate-model.ts';

/** The filter with the page's place moved: its chips and its Clear open the new place. */
function filterAt(f: FilterBar, keep: Readonly<Record<string, string | undefined>>): FilterBar {
  const kept = Object.fromEntries(Object.entries({ ...f.keep, ...keep }).filter((e): e is [string, string] => Boolean(e[1])));
  const moved = (href: string): string => {
    const query = new URL(href, location.origin).searchParams.get('query');
    return `${f.action}?${new URLSearchParams({ ...kept, ...(query === null ? {} : { query }) }).toString()}`;
  };
  return { ...f, keep: kept, tokens: f.tokens.map((t) => ({ ...t, drop: moved(t.drop) })), ...(f.clear ? { clear: moved(f.clear) } : {}) };
}

/** The page at `href` where the rows at hand can say it, else the page as the hub last answered. */
export function headAt(z: OrchestratePage, f: Field, href: string): OrchestratePage {
  const u = new URL(href, 'http://hub');
  const q = u.searchParams;
  const mode = q.get('mode') ?? (z.base.startsWith('/w/') ? 'ours' : 'mine');
  const look = z.looks.find((l) => l === q.get('look')) ?? z.look;
  const at = q.get('at') ?? undefined;
  const lens = LENSES.find((l) => l === q.get('lens')) ?? 'everything';
  if (look === z.look && at === z.at && lens === z.lens) return z;
  if (u.pathname !== z.base || mode !== z.mode || (q.get('query') ?? '') !== (z.work.filter?.query ?? '')) return z;
  // The Builders, the Timeline, a stop, a sprint, and one item need the hub's board.
  const drawn = (l: OrchestrateHead['look']): boolean => l === 'epics' || l === 'list';
  if (q.has('stop') || z.stopped || !drawn(look) || !drawn(z.look)) return z;
  const p = placeAt(f, at);
  if (!p) return z;
  const { at: _at, lane: _lane, epic: _epic, item: _item, sprint: _sprint, ...rest } = z;
  const epic = p.zoom === 'epic' ? f.epics.get(p.at!) : undefined;
  const head: OrchestratePage = {
    ...rest,
    zoom: p.zoom,
    look,
    lens,
    stop: 'lineup',
    ...(p.at ? { at: p.at } : {}),
    ...(p.lane ? { lane: p.lane } : {}),
    ...(epic ? { epic: { key: epic.key, title: epic.title, href: epic.href, state: '' } } : {}),
    filter: filterAt(z.filter, { at: p.at, look, lens: lens === 'everything' ? undefined : lens }),
  };
  const top = z.crumbs[0]?.label ?? 'All programs';
  const path = [{ label: top, at: undefined }, ...(p.lane ? [{ label: f.lanes.get(p.lane) ?? p.lane, at: p.lane }] : []), ...(epic ? [{ label: epic.title, at: epic.key }] : [])];
  return { ...head, crumbs: path.map((c, i) => (i === path.length - 1 ? { label: c.label } : { label: c.label, href: hrefTo(head, c.at ? { at: c.at } : {}) })) };
}

/** Where one board sits in the cache: the board of all programs, or of the place a key names. */
const boardKey = (space: string, mode: string, at: string): readonly [...typeof BOARDS, string, string, string] => [...BOARDS, space, mode, at];

/** Whether a board draws a key's whole program: a board of every program draws the all zoom, and an outline (VAN-3180) only the program it kept whole. */
export function covers(b: OrchestrateBoard, key: string | undefined): boolean {
  if (!b.schedule.outline || key === undefined) return true;
  const p = b.schedule.programs.find((x) => x.id === key || x.cards[key] || x.streams.some((s) => s.key === key));
  return p !== undefined && p.counts === undefined;
}

export interface BoardRead {
  readonly board?: OrchestrateBoard;
  /** It could not be read, in the hub's words. */
  readonly error?: string;
}

/** The board that draws a key's place (none for the all zoom), read once it is wanted unless the page's own board or the one at hand draws it. */
export function useBoard(z: OrchestratePage, wanted: boolean, at: string | undefined, near?: OrchestrateBoard): BoardRead {
  const held = [z.board, near].find((b) => b && covers(b, at));
  const q = useQuery({
    queryKey: boardKey(z.space, z.mode, at ?? ''),
    queryFn: ({ signal }) => get<OrchestrateBoard>(`/api/v1/orchestrate/board?${new URLSearchParams({ space: z.space, mode: z.mode, ...(at ? { at } : {}) }).toString()}`, signal),
    enabled: wanted && !held,
    staleTime: 30_000,
    retry: false,
  });
  const board = held ?? q.data;
  return { ...(board ? { board } : {}), ...(!board && q.error ? { error: q.error.message } : {}) };
}

/** The places whose rows were read since the page opened, and the ones still on the way. */
export interface PlacesRead {
  readonly loaded: ReadonlyMap<string, PlaceWork>;
  readonly loading: ReadonlySet<string>;
}

/** The rows of each place the page drew as counts and a person opened (VAN-3180): read once a place opens, and again with the page. */
export function usePlaceWork(z: OrchestratePage, lanes: readonly string[]): PlacesRead {
  const query = z.work.filter?.query ?? '';
  const qs = useQueries({
    queries: (z.work.sums ? lanes : []).map((at) => ({
      // Under the page's own key, so a reload of the page reads them again.
      queryKey: ['page', 'place', z.space, z.mode, query, at],
      queryFn: ({ signal }: { signal: AbortSignal }) => get<PlaceWork>(`/api/v1/orchestrate/work?${new URLSearchParams({ space: z.space, mode: z.mode, at, ...(query ? { query } : {}) }).toString()}`, signal),
      staleTime: 30_000,
      retry: false,
    })),
  });
  // The same rows read keep the same answer, so the work drawn from them is not worked out again.
  const held = useRef<{ key: string; data: readonly (PlaceWork | undefined)[]; read: PlacesRead }>({ key: '', data: [], read: { loaded: new Map(), loading: new Set() } });
  const data = qs.map((q) => q.data);
  const loading = new Set(qs.flatMap((q, i) => (q.isPending ? [lanes[i]!] : [])));
  const key = `${lanes.join('\n')}\n${[...loading].join('\n')}`;
  const same = key === held.current.key && data.length === held.current.data.length && data.every((d, i) => d === held.current.data[i]);
  if (!same) held.current = { key, data, read: { loaded: new Map(data.flatMap((d, i) => (d ? [[lanes[i]!, d] as const] : []))), loading } };
  return held.current.read;
}
