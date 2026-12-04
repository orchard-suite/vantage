/** The grammar's pieces draw the markup GRAMMAR.md promises. */
import { describe, expect, test } from 'bun:test';
import { GRAMMAR_CSS } from './look-grammar.ts';
import { agentFace, agentLetters, keyChip, markTile, menuButton, nobody, pageHeader, segmented, systemFace } from './grammar.ts';

describe('the grammar', () => {
  test('a peek is its own main container, so a pane inside it lays out for the peek width', () => {
    expect(GRAMMAR_CSS).toMatch(/\.peek-b\{[^}]*container:main\/inline-size/);
  });

  test('a key chip is always a link, never breaks, and carries its card when given one', () => {
    expect(keyChip('BCN-12', '/w/beacon/work/BCN-12')).toBe('<a class="key" href="/w/beacon/work/BCN-12">BCN-12</a>');
    expect(keyChip('BCN-12')).toBe('<a class="key" href="/search?q=BCN-12">BCN-12</a>');
    expect(keyChip('BEA-3001', '/r', { title: 'Only "the" feed', mark: { seal: 'accepted' } })).toBe('<a class="key" href="/r" data-card-title="Only &quot;the&quot; feed" data-card-mark="seal accepted">BEA-3001</a>');
  });

  test('faces: an agent wears two lowercase letters of its program word, another system two capitals, nobody a dashed face and its word', () => {
    expect(agentLetters('vantage on studio-mac')).toBe('va');
    expect(agentLetters('Orchard · build-box')).toBe('or');
    expect(agentFace('beacon on node-1', true)).toContain('class="ag-face fam-');
    expect(agentFace('beacon on node-1', true)).toContain(' live"');
    expect(systemFace('Orrery')).toContain('>OR<');
    expect(nobody()).toBe('<span class="who-line"><span class="face-none sm" title="Nobody" aria-hidden="true"></span><span class="nobody">Nobody</span></span>');
  });

  test('a page header is its tile, its title, one subtitle line, and its actions', () => {
    const h = pageHeader({ tile: { form: 'space', name: 'Beacon', slug: 'beacon' }, title: 'Beacon', large: true, sub: ['Program in Platform', ''], actions: '<a class="btn">Go</a>' });
    expect(h).toMatch(/^<header class="phead"><span class="ptile space fam-\w+" aria-hidden="true">B<\/span><h1 class="l">Beacon<\/h1><div class="psub"><span>Program in Platform<\/span><\/div><div class="pacts"><a class="btn">Go<\/a><\/div><\/header>$/);
    expect(markTile({ form: 'item', ring: 'in-progress' })).toContain('<span class="ring in-progress"');
    expect(markTile({ form: 'standard' })).toContain('<svg');
  });

  test('a menu button is a bordered button opening a role=menu, picking one when its items are choices', () => {
    const m = menuButton({ label: 'Sort', name: 'sort', items: [{ label: 'Rank', checked: true }, { label: 'Newest', value: 'new', checked: false }] });
    expect(m).toContain('<div class="select" data-name="sort"><button type="button" class="selbtn" aria-haspopup="menu" aria-expanded="false"><span class="lbl">Rank</span>');
    expect(m).toContain('<button type="button" role="menuitemradio" aria-checked="false" data-value="new">Newest</button>');
    expect(m).not.toContain('<select');
    expect(menuButton({ label: 'More', items: [{ label: 'Open', href: '/x' }] })).toContain('<a role="menuitem" href="/x">Open</a>');
  });

  test('a segmented control presses one option, as buttons or as links', () => {
    expect(segmented('Layout', [{ label: 'List', pressed: true }, { label: 'Board' }], 'layout')).toBe('<div class="seg vt-seg" role="group" aria-label="Layout" data-name="layout"><button type="button" aria-pressed="true" data-value="List">List</button><button type="button" aria-pressed="false" data-value="Board">Board</button></div>');
    expect(segmented('Tab', [{ label: 'Room', href: '/w/b', pressed: true }])).toContain('<a href="/w/b" aria-current="page">Room</a>');
  });
});
