/** The add-in's manifest is written for one hub, and opens Sprout's pane in Word and PowerPoint (VAN-5030 point 4). */
import { expect, test } from 'bun:test';
import { addinId } from './manifest.ts';

test('one hub keeps its add-in id, and two hubs never share one', () => {
  const id = addinId('https://hub.example.com');
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(addinId('https://hub.example.com/x')).toBe(id);
  expect(addinId('https://other.example.com')).not.toBe(id);
});
