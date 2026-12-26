/**
 * Orchestrate as the address asks for it, before the hub answers. The head
 * holds every open row whatever the zoom, so a switch between the map and
 * the List, a zoom to a program or an epic, and a change of what the page
 * shows are drawn at once from the rows at hand; the hub's own answer
 * follows and says the same. The board, which the epic lines under the map
 * need, is read apart (VAN-3180).
 */
import { useQuery } from '@tanstack/react-query';
import { LENSES } from '../../../hub/src/web/orchestrate-work-model.ts';
import type { FilterBar } from '../../../hub/src/web/work-bulk.ts';
import type { OrchestrateBoard, OrchestrateHead, OrchestratePage } from '../../../hub/src/web/orchestrate-zoom.ts';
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

/** Where one board sits in the cache. */
const boardKey = (space: string, mode: string): readonly [...typeof BOARDS, string, string] => [...BOARDS, space, mode];

export interface BoardRead {
  readonly board?: OrchestrateBoard;
  /** It could not be read, in the hub's words. */
  readonly error?: string;
}

/** The board of a page that opened without it, read once it is wanted. */
export function useBoard(z: OrchestratePage, wanted: boolean): BoardRead {
  const q = useQuery({
    queryKey: boardKey(z.space, z.mode),
    queryFn: ({ signal }) => get<OrchestrateBoard>(`/api/v1/orchestrate/board?${new URLSearchParams({ space: z.space, mode: z.mode }).toString()}`, signal),
    enabled: wanted && !z.board,
    staleTime: 30_000,
    retry: false,
  });
  const board = z.board ?? q.data;
  return { ...(board ? { board } : {}), ...(!board && q.error ? { error: q.error.message } : {}) };
}
