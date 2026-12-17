/**
 * Analytics' numbers as widgets (VAN-5059 point 10): which numbers there
 * are, and the ref a pinned one keeps, which names the number, the zoom it
 * counts over, and whether it counts the reader's own: `shipped@beacon`,
 * `runs@~?mine`.
 */

/** The week's numbers, one tile each, in the order Analytics draws them. */
export const TILES = ['runs', 'shipped', 'ship-time', 'releases', 'came-back', 'wait', 'commits'] as const;
export type TileId = (typeof TILES)[number];

const MINE = '?mine';
const TILE_NAME: Readonly<Record<TileId, string>> = { runs: 'Runs', shipped: 'Items shipped', 'ship-time': 'Median from taking it to shipped', releases: 'Releases', 'came-back': 'Came back', wait: 'Median wait on asks and approvals', commits: 'Commits on default branches' };

/** A tile's ref: which number, at which zoom, and whether only the reader's own. */
export const tileRef = (tile: TileId, zoom: string, mine: boolean): string => `${tile}@${zoom}${mine ? MINE : ''}`;

export function tileOfRef(ref: string): { readonly tile: TileId; readonly zoom: string; readonly mine: boolean } | undefined {
  const at = ref.indexOf('@');
  const tile = ref.slice(0, at);
  if (at < 1 || !(TILES as readonly string[]).includes(tile)) return undefined;
  const mine = ref.endsWith(MINE);
  const zoom = ref.slice(at + 1, mine ? -MINE.length : undefined);
  return zoom ? { tile: tile as TileId, zoom, mine } : undefined;
}

/** Whether a ref names a tile, and how to write one when it does not. */
export function tileRefProblem(ref: string): string | undefined {
  return tileOfRef(ref) ? undefined : `names one of the week's numbers at a zoom, <tile>@<zoom>, such as shipped@~ or runs@beacon?mine; the tiles are ${TILES.join(', ')}`;
}

/** The tiles a person may pin from the gallery: each of the week's numbers over every space they belong to. */
export const tileChoices = (): { readonly id: string; readonly title: string }[] => TILES.map((id) => ({ id: tileRef(id, '~', false), title: `${TILE_NAME[id]}, my spaces` }));
