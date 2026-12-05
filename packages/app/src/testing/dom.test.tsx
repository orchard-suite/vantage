import { withDom } from './dom.ts';
import { expect, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { useState } from 'react';

withDom();

test('typing into a controlled input reaches its onChange', () => {
  const seen: string[] = [];
  function Box() {
    const [v, setV] = useState('');
    return <input value={v} onChange={(e) => (seen.push(e.target.value), setV(e.target.value))} />;
  }
  const input = render(<Box />).container.querySelector('input')!;
  fireEvent.change(input, { target: { value: 'Harbor' } });
  expect(seen).toEqual(['Harbor']);
  expect(input.value).toBe('Harbor');
});
