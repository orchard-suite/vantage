// upstream: t3code apps/web/src/rightPanelStore.test.ts@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * T3's tests of the panel's tabs that Sprout has: side chats. Its browser,
 * terminal, file, diff, pull request, and device cases have no tab here.
 */
import { withDom } from '../../testing/dom.ts';
import { beforeEach, describe, expect, it } from 'bun:test';
import { RIGHT_PANEL_STORAGE_KEY, rightPanelStore, selectActiveRightPanelSurface, selectThreadRightPanelState } from './panel-store.ts';

withDom();

const refA = 'harbor';
const refB = 'shop';

beforeEach(() => {
  localStorage.removeItem(RIGHT_PANEL_STORAGE_KEY);
  rightPanelStore.reload();
});

const panelOf = (ref: string) => selectThreadRightPanelState(rightPanelStore.getState(), ref);

describe('rightPanelStore', () => {
  it('opens a side chat or subagent once per thread, and never the panel\'s own thread', () => {
    rightPanelStore.openThread(refA, 'child');
    rightPanelStore.openThread(refA, 'other');
    rightPanelStore.openThread(refA, 'child');
    rightPanelStore.openThread(refA, refA);
    const panel = panelOf(refA);
    expect(panel.surfaces.map((surface) => surface.id)).toEqual(['thread:child', 'thread:other']);
    expect(panel.activeSurfaceId).toBe('thread:child');
    expect(panel.open).toBe(true);
  });

  it('closing the active surface activates a neighboring surface', () => {
    rightPanelStore.openThread(refA, 'dock');
    rightPanelStore.openThread(refA, 'till');
    rightPanelStore.closeSurface(refA, 'thread:till');
    expect(selectActiveRightPanelSurface(rightPanelStore.getState(), refA)?.id).toBe('thread:dock');
  });

  it('closes the panel with its last tab', () => {
    rightPanelStore.openThread(refA, 'dock');
    rightPanelStore.setMaximized(refA, true);
    rightPanelStore.closeSurface(refA, 'thread:dock');
    expect(panelOf(refA)).toMatchObject({ open: false, maximized: false, surfaces: [] });
  });

  it('closes others and to the right as T3 does', () => {
    for (const id of ['dock', 'till', 'lantern']) rightPanelStore.openThread(refA, id);
    rightPanelStore.closeSurfacesToRight(refA, 'thread:dock');
    expect(panelOf(refA).surfaces.map((s) => s.id)).toEqual(['thread:dock']);
    rightPanelStore.openThread(refA, 'till');
    rightPanelStore.closeOtherSurfaces(refA, 'thread:till');
    expect(panelOf(refA).surfaces.map((s) => s.id)).toEqual(['thread:till']);
  });

  it('keeps each conversation\'s panel apart, and through a reload', () => {
    rightPanelStore.openThread(refA, 'dock');
    rightPanelStore.toggleVisibility(refB);
    rightPanelStore.reload();
    expect(panelOf(refA)).toMatchObject({ open: true, activeSurfaceId: 'thread:dock' });
    expect(panelOf(refB)).toMatchObject({ open: true, surfaces: [] });
  });

  it('drops a deleted conversation from every panel that showed it', () => {
    rightPanelStore.openThread(refA, 'dock');
    rightPanelStore.openThread(refB, 'dock');
    rightPanelStore.openThread(refB, 'till');
    rightPanelStore.removeThread('dock');
    expect(panelOf(refA).surfaces).toEqual([]);
    expect(panelOf(refB).surfaces.map((s) => s.id)).toEqual(['thread:till']);
  });

  it('keeps saved side chat tabs it can show and drops what it cannot', () => {
    localStorage.setItem(RIGHT_PANEL_STORAGE_KEY, JSON.stringify({ [refA]: { open: true, surfaces: [{ id: 'diff', kind: 'diff' }, { id: 'thread:dock', kind: 'thread', threadId: 'dock' }], activeSurfaceId: 'diff' } }));
    rightPanelStore.reload();
    expect(panelOf(refA)).toEqual({ open: true, maximized: false, surfaces: [{ id: 'thread:dock', kind: 'thread', threadId: 'dock' }], activeSurfaceId: 'thread:dock' });
  });
});
