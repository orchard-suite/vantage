/**
 * How the Spaces panel groups spaces (VAN-5017): flat, one heading per
 * scope that owns a space the reader sees, never nested. A heading is the
 * scope's team space: the space it owns outright that bears its name. A program's space sits under the
 * nearest scope above it that is not a program; a space no scope owns sits
 * under the organization. A mirror follows its sister. The reader's
 * restricted area sits under their own space, never under a heading
 * (VAN-2025); a space's areas sit inside their space, by their names
 * (VAN-2033), or as rows of their own when the reader does not see the
 * space they belong to. What the reader hid,
 * and each mirror they hold nothing in and were not granted by name, waits in the hidden list instead.
 */
import type { FrameWorkspace } from './frame-model.ts';
import type { ShellScope, ShellSpace } from './shell-data.ts';
import type { Prefs } from '../prefs/model.ts';

export interface PanelGroup {
  /** The scope the heading names; absent for the spaces no scope places when the tree has no organization. */
  readonly scope?: ShellScope;
  /** The scope's team space: the heading opens it. */
  readonly head?: FrameWorkspace;
  /** Every other space it owns, A to Z, each mirror after its sister. */
  readonly rows: readonly FrameWorkspace[];
}

export interface PanelGroups {
  /** The reader's own space, always first. */
  readonly yours?: FrameWorkspace;
  /** The restricted area inside it, when an admin turned one on for the reader. */
  readonly area?: FrameWorkspace;
  /** The areas inside each space the reader sees, by the space's slug, A to Z by name. */
  readonly areas: Readonly<Record<string, readonly FrameWorkspace[]>>;
  /** Organizations first, then every other heading A to Z. */
  readonly groups: readonly PanelGroup[];
  /** What is out of sight until the reader shows hidden, A to Z. */
  readonly hidden: readonly FrameWorkspace[];
}

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
const same = (a: string, b: string): boolean => a.localeCompare(b, undefined, { sensitivity: 'base' }) === 0;

/** Whether the reader keeps this space out of sight: hidden by hand, or a mirror they hold nothing in, were not granted by name, and never chose to show. */
export function isHidden(slug: string, s: ShellSpace | undefined, hand: Prefs['spaces.hidden']): boolean {
  if (hand.hide.includes(slug)) return true;
  return s?.mirror === true && !s.held && !hand.show.includes(slug);
}

/** The panel's groups for the reader; `open` is the space the page is in, which is never hidden. */
export function panelGroups(workspaces: readonly FrameWorkspace[], spaces: Readonly<Record<string, ShellSpace>>, scopes: readonly ShellScope[], hand: Prefs['spaces.hidden'], open: string | undefined): PanelGroups {
  const byId = new Map(scopes.map((s) => [s.id, s]));
  const bySlug = new Map(workspaces.map((w) => [w.slug, w]));
  // A program is a second axis, never a heading: climb to the scope it works under.
  const home = (id: string | undefined): string | undefined => {
    for (let at = id !== undefined ? byId.get(id) : undefined, n = 0; at && n < 64; at = at.parent !== undefined ? byId.get(at.parent) : undefined, n++) if (at.kind !== 'program') return at.id;
    return undefined;
  };
  const roots = scopes.filter((s) => s.kind === 'organization' && (s.parent === undefined || !byId.has(s.parent)));
  const loose = roots.length === 1 ? roots[0]!.id : '';
  let yours: FrameWorkspace | undefined;
  let area: FrameWorkspace | undefined;
  const placed = new Map<string, FrameWorkspace[]>();
  const sisters = new Map<string, FrameWorkspace[]>();
  const hidden: FrameWorkspace[] = [];
  const areas: Record<string, FrameWorkspace[]> = {};
  for (const w of workspaces) {
    const s = spaces[w.slug];
    if (!yours && s?.personal && s.own) {
      yours = w;
      continue;
    }
    if (s?.area) {
      if (s.own) area = w;
      continue;
    }
    if (s?.within && bySlug.has(s.within.space)) {
      areas[s.within.space] = [...(areas[s.within.space] ?? []), { ...w, name: s.within.name }];
      continue;
    }
    if (w.slug !== open && isHidden(w.slug, s, hand)) {
      hidden.push(w);
      continue;
    }
    if (w.sister && bySlug.has(w.sister)) {
      sisters.set(w.sister, [...(sisters.get(w.sister) ?? []), w]);
      continue;
    }
    const at = home(s?.scope) ?? home(s?.program) ?? loose;
    placed.set(at, [...(placed.get(at) ?? []), w]);
  }
  // A mirror whose sister is out of sight still shows, under the sister's scope.
  for (const [sister, ms] of sisters) {
    if ([...placed.values()].some((ws) => ws.some((w) => w.slug === sister))) continue;
    const s = spaces[sister];
    const at = home(s?.scope) ?? home(s?.program) ?? loose;
    placed.set(at, [...(placed.get(at) ?? []), ...ms]);
    sisters.delete(sister);
  }
  const groups: PanelGroup[] = [];
  for (const [id, ws] of placed) {
    const scope = byId.get(id);
    const own = ws.filter((w) => {
      const s = spaces[w.slug];
      return s !== undefined && s.scope === id && s.program === undefined && !s.mirror && !s.personal && !w.sister;
    });
    const head = scope ? own.find((w) => same(w.name, scope.name)) : undefined;
    const rest = ws.filter((w) => w !== head).sort(byName);
    const rows = [...(head ? (sisters.get(head.slug) ?? []).sort(byName) : []), ...rest.flatMap((w) => [w, ...(sisters.get(w.slug) ?? []).sort(byName)])];
    groups.push({ ...(scope ? { scope } : {}), ...(head ? { head } : {}), rows });
  }
  const rank = (g: PanelGroup): number => (g.scope === undefined ? 2 : g.scope.kind === 'organization' ? 0 : 1);
  groups.sort((a, b) => rank(a) - rank(b) || byName(a.scope ?? { name: '' }, b.scope ?? { name: '' }));
  for (const list of Object.values(areas)) list.sort(byName);
  return { ...(yours ? { yours } : {}), ...(yours && area ? { area } : {}), areas, groups, hidden: hidden.sort(byName) };
}
