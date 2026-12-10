// upstream: t3code sidebar.select@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
import { describe, expect, it } from 'bun:test';
import { keysToDeselectAfterDelete, SelectionStore } from './selection.ts';

const ORDERED = ['harbor', 'shop', 'till', 'dock', 'lantern'] as const;

describe('the selection', () => {
  describe('starting from the open conversation', () => {
    it('Cmd-click and Shift-click select the same conversations', () => {
      const store = new SelectionStore();
      store.toggle('till', 'shop');
      store.toggle('dock', 'shop');
      const toggled = [...store.getState().selected].sort();
      store.clear();
      store.rangeSelectTo('dock', ORDERED, 'shop');
      const ranged = [...store.getState().selected].sort();
      expect(toggled).toEqual(['dock', 'shop', 'till']);
      expect(ranged).toEqual(toggled);
    });
  });

  describe('rangeSelectTo', () => {
    it('does not reselect a conversation that Cmd-click deselected', () => {
      const store = new SelectionStore();
      store.toggle('dock', 'harbor');
      store.toggle('dock', 'harbor');
      store.rangeSelectTo('till', ORDERED, 'harbor');
      expect([...store.getState().selected].sort()).toEqual(['harbor', 'till']);
    });
    it('keeps what was selected outside the range', () => {
      const store = new SelectionStore();
      store.toggle('harbor');
      store.toggle('shop');
      store.rangeSelectTo('dock', ORDERED);
      expect([...store.getState().selected].sort()).toEqual(['dock', 'harbor', 'shop', 'till']);
    });
  });

  it('a second Cmd-click drops one, and removing the anchor forgets it', () => {
    const store = new SelectionStore();
    store.toggle('harbor');
    store.toggle('shop');
    store.toggle('shop');
    expect([...store.getState().selected]).toEqual(['harbor']);
    store.remove(['harbor', 'shop']);
    expect(store.getState()).toEqual({ selected: new Set(), anchor: null });
    expect(store.hasSelection()).toBe(false);
  });

  it('deselects what was deleted, and what the list no longer holds', () => {
    expect(keysToDeselectAfterDelete(['harbor', 'shop', 'till'], new Set(['shop']), (id) => id !== 'till')).toEqual(['shop', 'till']);
  });
});
