// upstream: t3code thread.right-panel@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * The panel beside each conversation, from T3's right panel store: whether
 * it is open and fills the page, the tabs it holds, and which one shows. A
 * tab is a side chat today; T3's browser, terminal, file, diff, pull
 * request, and device tabs need a machine Sprout does not have. Each
 * conversation keeps its own panel, and the panel outlives a reload.
 */
import { useSyncExternalStore } from 'react';

/** A conversation shown beside the one the panel belongs to: a side chat. */
export interface ThreadSurface {
  readonly id: `thread:${string}`;
  readonly kind: 'thread';
  readonly threadId: string;
}

export type RightPanelSurface = ThreadSurface;

export interface ThreadRightPanelState {
  readonly open: boolean;
  readonly maximized: boolean;
  readonly surfaces: readonly RightPanelSurface[];
  readonly activeSurfaceId: string | null;
}

export const EMPTY_PANEL: ThreadRightPanelState = { open: false, maximized: false, surfaces: [], activeSurfaceId: null };
export const RIGHT_PANEL_STORAGE_KEY = 'sprout.right-panel';

type ByThread = Readonly<Record<string, ThreadRightPanelState>>;

const threadSurface = (threadId: string): ThreadSurface => ({ id: `thread:${threadId}`, kind: 'thread', threadId });

/** Keeps the tabs it can show from what was saved, and drops the rest. */
export function migratePersistedRightPanelState(persisted: unknown): ByThread {
  if (typeof persisted !== 'object' || persisted === null) return {};
  const out: Record<string, ThreadRightPanelState> = {};
  for (const [key, value] of Object.entries(persisted)) {
    if (typeof value !== 'object' || value === null) continue;
    const raw = value as Partial<Record<keyof ThreadRightPanelState, unknown>>;
    const surfaces = Array.isArray(raw.surfaces) ? raw.surfaces.flatMap((s: unknown) => (typeof s === 'object' && s !== null && 'kind' in s && s.kind === 'thread' && 'threadId' in s && typeof s.threadId === 'string' ? [threadSurface(s.threadId)] : [])) : [];
    const activeSurfaceId = typeof raw.activeSurfaceId === 'string' && surfaces.some((s) => s.id === raw.activeSurfaceId) ? raw.activeSurfaceId : (surfaces[0]?.id ?? null);
    out[key] = { open: raw.open === true, maximized: raw.maximized === true, surfaces, activeSurfaceId };
  }
  return out;
}

function read(): ByThread {
  try {
    const raw = localStorage.getItem(RIGHT_PANEL_STORAGE_KEY);
    return raw === null ? {} : migratePersistedRightPanelState(JSON.parse(raw));
  } catch {
    return {};
  }
}

let byThread: ByThread | null = null;
const listeners = new Set<() => void>();
const state = (): ByThread => (byThread ??= read());

function write(next: ByThread): void {
  if (next === byThread) return;
  byThread = next;
  try {
    localStorage.setItem(RIGHT_PANEL_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // A browser that keeps no storage keeps the panels for this visit only.
  }
  for (const listener of listeners) listener();
}

function update(ref: string, updater: (current: ThreadRightPanelState) => ThreadRightPanelState): void {
  const all = state();
  const current = all[ref] ?? EMPTY_PANEL;
  const next = updater(current);
  if (next === current) return;
  const { [ref]: _dropped, ...rest } = all;
  write(next.surfaces.length === 0 && !next.open && !next.maximized ? rest : { ...all, [ref]: next });
}

/** The tab to show once `closed` leave: the active one if it stays, else its nearest neighbor. */
function activeAfterClose(current: ThreadRightPanelState, closed: ReadonlySet<string>): string | null {
  if (current.activeSurfaceId !== null && !closed.has(current.activeSurfaceId)) return current.activeSurfaceId;
  const index = current.surfaces.findIndex((s) => s.id === current.activeSurfaceId);
  const kept = current.surfaces.filter((s) => !closed.has(s.id));
  if (kept.length === 0) return null;
  const before = current.surfaces.slice(0, Math.max(index, 0)).filter((s) => !closed.has(s.id));
  return (before.at(-1) ?? kept[0])!.id;
}

function closeSurfaces(ref: string, ids: readonly string[]): void {
  const closed = new Set(ids);
  update(ref, (current) => {
    if (!current.surfaces.some((s) => closed.has(s.id))) return current;
    const surfaces = current.surfaces.filter((s) => !closed.has(s.id));
    // The panel closes with its last tab.
    return { ...current, surfaces, activeSurfaceId: activeAfterClose(current, closed), open: surfaces.length > 0 && current.open, maximized: surfaces.length > 0 && current.maximized };
  });
}

export const rightPanelStore = {
  /** Opens a side chat once per conversation, and never the panel's own conversation. */
  openThread(ref: string, threadId: string): void {
    if (threadId === ref) return;
    const surface = threadSurface(threadId);
    update(ref, (current) => ({ ...current, open: true, surfaces: current.surfaces.some((s) => s.id === surface.id) ? current.surfaces : [...current.surfaces, surface], activeSurfaceId: surface.id }));
  },
  activateSurface(ref: string, surfaceId: string): void {
    update(ref, (current) => (current.activeSurfaceId === surfaceId || !current.surfaces.some((s) => s.id === surfaceId) ? current : { ...current, activeSurfaceId: surfaceId }));
  },
  closeSurface(ref: string, surfaceId: string): void {
    closeSurfaces(ref, [surfaceId]);
  },
  closeSurfaces,
  closeOtherSurfaces(ref: string, surfaceId: string): void {
    closeSurfaces(ref, (state()[ref]?.surfaces ?? []).filter((s) => s.id !== surfaceId).map((s) => s.id));
  },
  closeSurfacesToRight(ref: string, surfaceId: string): void {
    const surfaces = state()[ref]?.surfaces ?? [];
    const index = surfaces.findIndex((s) => s.id === surfaceId);
    if (index !== -1) closeSurfaces(ref, surfaces.slice(index + 1).map((s) => s.id));
  },
  closeAllSurfaces(ref: string): void {
    closeSurfaces(ref, (state()[ref]?.surfaces ?? []).map((s) => s.id));
  },
  show(ref: string): void {
    update(ref, (current) => (current.open ? current : { ...current, open: true }));
  },
  close(ref: string): void {
    update(ref, (current) => (current.open || current.maximized ? { ...current, open: false, maximized: false } : current));
  },
  setMaximized(ref: string, maximized: boolean): void {
    update(ref, (current) => (current.maximized === maximized ? current : { ...current, maximized, open: maximized ? true : current.open }));
  },
  toggleVisibility(ref: string): void {
    update(ref, (current) => (current.open ? { ...current, open: false, maximized: false } : { ...current, open: true }));
  },
  /** A conversation that is gone takes its panel with it, and leaves every panel that showed it. */
  removeThread(ref: string): void {
    const all = state();
    const { [ref]: _gone, ...rest } = all;
    write(rest);
    for (const [key, panel] of Object.entries(rest)) if (panel.surfaces.some((s) => s.id === `thread:${ref}`)) closeSurfaces(key, [`thread:${ref}`]);
  },
  getState(): ByThread {
    return state();
  },
  /** Reads the saved panels again, as a reload does. */
  reload(): void {
    byThread = null;
    for (const listener of listeners) listener();
  },
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

export function selectThreadRightPanelState(all: ByThread, ref: string | null): ThreadRightPanelState {
  return ref === null ? EMPTY_PANEL : (all[ref] ?? EMPTY_PANEL);
}

export function selectActiveRightPanelSurface(all: ByThread, ref: string | null): RightPanelSurface | null {
  const panel = selectThreadRightPanelState(all, ref);
  return panel.surfaces.find((s) => s.id === panel.activeSurfaceId) ?? null;
}

export function useRightPanel(ref: string | null): ThreadRightPanelState {
  return useSyncExternalStore(rightPanelStore.subscribe, () => selectThreadRightPanelState(state(), ref), () => EMPTY_PANEL);
}
