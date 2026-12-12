import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import { drawIn } from '../testing/frame.tsx';
import { Picker, FIND_FROM } from './picker.tsx';

withDom();

const PROGRAMS = Array.from({ length: 50 }, (_, i) => ({ label: `Program ${String(i + 1).padStart(2, '0')}`, href: `/floor?scope=p${i + 1}`, pressed: i === 6, count: i }));

describe('the picker', () => {
  test('fifty choices are one button that names the current one; the menu finds one by its words', () => {
    const c = drawIn(<Picker label="Program" options={PROGRAMS} />).container;
    const button = c.querySelector('.selbtn') as HTMLButtonElement;
    expect(button.textContent).toBe('ProgramProgram 07');
    expect(c.querySelector('.menu.open')).toBeNull();
    fireEvent.click(button);
    expect(c.querySelectorAll('[role=menuitemradio]')).toHaveLength(50);
    expect(c.querySelector('[aria-checked=true] .pk-t')?.textContent).toBe('Program 07');
    const find = c.querySelector('.pk-find') as HTMLInputElement;
    expect(document.activeElement).toBe(find);
    fireEvent.change(find, { target: { value: 'gram 4' } });
    expect([...c.querySelectorAll('[role=menuitemradio]')].map((a) => a.getAttribute('href'))).toEqual(Array.from({ length: 10 }, (_, i) => `/floor?scope=p${40 + i}`));
    fireEvent.change(find, { target: { value: 'nothing like it' } });
    expect(c.querySelector('.pk-none')?.textContent).toBe('Nothing matches.');
  });

  test('the arrow keys move through the choices, and Escape closes the menu', () => {
    const c = drawIn(<Picker label="Program" options={PROGRAMS} />).container;
    fireEvent.click(c.querySelector('.selbtn')!);
    const menu = c.querySelector('[role=menu]')!;
    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement?.textContent).toBe('Program 010');
    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement?.textContent).toBe('Program 5049');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(c.querySelector('.menu.open')).toBeNull();
  });

  test('a short list has no box to find one, and a choice by value calls back', () => {
    let picked = '';
    const few = [{ label: 'Anyone', value: '', pressed: true }, { label: 'You', value: 'me' }];
    expect(few.length).toBeLessThan(FIND_FROM);
    const c = drawIn(<Picker label="Owner" options={few} onPick={(v) => (picked = v)} />).container;
    fireEvent.click(c.querySelector('.selbtn')!);
    expect(c.querySelector('.pk-find')).toBeNull();
    fireEvent.click([...c.querySelectorAll('[role=menuitemradio]')].find((b) => b.textContent === 'You')!);
    expect([picked, c.querySelector('.menu.open')]).toEqual(['me', null]);
  });
});
