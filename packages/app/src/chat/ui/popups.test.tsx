import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { page, settle } from '../testing/page.ts';
import { Button } from './button.tsx';
import { Menu, MenuCheckboxItem, MenuItem, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from './menu.tsx';
import { closeOpenPopups } from './open-popups.tsx';
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from './popover.tsx';

withDom();

function ModelMenu({ onPick }: { onPick: (what: string) => void }) {
  const [wrap, setWrap] = useState(false);
  const [effort, setEffort] = useState('medium');
  return (
    <Menu>
      <MenuTrigger render={<Button variant="outline" />}>Options</MenuTrigger>
      <MenuPopup>
        <MenuItem onClick={() => onPick('rename')}>Rename</MenuItem>
        <MenuItem disabled onClick={() => onPick('archive')}>
          Archive
        </MenuItem>
        <MenuCheckboxItem checked={wrap} onCheckedChange={setWrap}>
          Wrap lines
        </MenuCheckboxItem>
        <MenuRadioGroup value={effort} onValueChange={(next) => setEffort(String(next))}>
          <MenuRadioItem value="low">Low</MenuRadioItem>
          <MenuRadioItem value="medium">Medium</MenuRadioItem>
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}

const open = async (name: string): Promise<void> => {
  fireEvent.click(page().getByRole('button', { name }));
  await settle();
};

describe('a menu', () => {
  test('opens from its trigger, runs the row a person picks, and closes', async () => {
    const picked: string[] = [];
    render(<ModelMenu onPick={(what) => picked.push(what)} />);
    expect(page().queryByRole('menu')).toBeNull();
    await open('Options');
    expect(page().getByRole('button', { name: 'Options' }).getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(page().getByRole('menuitem', { name: 'Rename' }));
    await settle();
    expect(picked).toEqual(['rename']);
    expect(page().queryByRole('menu')).toBeNull();
  });

  test('a disabled row says so and does nothing', async () => {
    const picked: string[] = [];
    render(<ModelMenu onPick={(what) => picked.push(what)} />);
    await open('Options');
    const archive = page().getByRole('menuitem', { name: 'Archive' });
    expect(archive.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(archive);
    expect(picked).toEqual([]);
  });

  test('a check row and a pick-one row keep what was chosen', async () => {
    render(<ModelMenu onPick={() => {}} />);
    await open('Options');
    const wrap = page().getByRole('menuitemcheckbox', { name: 'Wrap lines' });
    expect(wrap.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(wrap);
    await settle();
    expect(page().getByRole('menuitemcheckbox', { name: 'Wrap lines' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(page().getByRole('menuitemradio', { name: 'Low' }));
    await settle();
    // A check row and a pick-one row leave the menu open, so a person can set several.
    expect(page().getByRole('menuitemradio', { name: 'Low' }).getAttribute('aria-checked')).toBe('true');
    expect(page().getByRole('menuitemradio', { name: 'Medium' }).getAttribute('aria-checked')).toBe('false');
  });
});

describe('popups under a dialog', () => {
  test('one call closes every open menu and popover, for a dialog the keyboard opened', async () => {
    render(
      <>
        <ModelMenu onPick={() => {}} />
        <Popover>
          <PopoverTrigger render={<Button variant="outline" />}>Details</PopoverTrigger>
          <PopoverPopup>
            <PopoverTitle>About this conversation</PopoverTitle>
          </PopoverPopup>
        </Popover>
      </>,
    );
    await open('Details');
    expect(page().queryByText('About this conversation')).not.toBeNull();
    act(() => closeOpenPopups());
    await settle();
    expect(page().queryByText('About this conversation')).toBeNull();

    await open('Options');
    expect(page().queryByRole('menu')).not.toBeNull();
    act(() => closeOpenPopups());
    await settle();
    expect(page().queryByRole('menu')).toBeNull();
  });
});
