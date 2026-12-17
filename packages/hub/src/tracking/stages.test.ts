/** A stage line is copied whole into a finished job's list and drawn as dots from its marks, so its path and its form are a contract. */
import { expect, test } from 'bun:test';
import { parseDocumentText } from '@vantage/model';
import { kindOf } from './kinds.ts';
import { itemStanding, recordStanding, standingText } from './stages.ts';

const def = kindOf(parseDocumentText(`title: Roadmap
kind: { prefix: RM, name: Roadmap, lifecycle: flow }
views:
  - id: flow
    kind: lifecycle
    title: How work moves
    states:
      - { id: planned, text: Planned, class: not-started }
      - { id: building, text: Building, class: in-progress }
      - { id: resting, text: Resting, class: in-progress }
      - { id: reported, text: Reported, class: done }
      - { id: shipped, text: Shipped, class: done }
      - { id: dropped, text: Dropped, class: parked }
    moves:
      - { from: planned, to: building, label: start }
      - { from: building, to: resting, label: stop }
      - { from: building, to: reported, label: report, needs: [note] }
      - { from: building, to: shipped, label: ship }
      - { from: planned, to: dropped, label: drop, needs: [note] }
`).document!)!;

const nobody = { agent: false, you: false };

test('the path takes the move that needs no note, so a shipped item never reads as reported, and a resting one sits on the building dot', () => {
  expect(standingText(itemStanding(def, { state: 'shipped', class: 'done', worked: true }, nobody))).toBe('Shipped, complete. Planned ✓ → Building ✓ → Shipped ✓');
  expect(standingText(itemStanding(def, { state: 'reported', class: 'done', worked: true }, nobody))).toBe('Reported, complete. Planned ✓ → Building ✓ → Reported ✓');
  expect(standingText(itemStanding(def, { state: 'resting', class: 'in-progress', worked: true }, nobody))).toBe('Resting, nobody has it. Planned ✓ → Building ● → Shipped');
  expect(standingText(itemStanding(def, { state: 'dropped', class: 'parked', worked: false }, nobody))).toBe('Dropped, closed. Planned ✓ → Dropped ✕');
  expect(standingText(recordStanding('accepted', 'you', false))).toBe('Accepted, complete. Proposed ✓ → Accepted ✓');
  expect(standingText(recordStanding('superseded', 'you', false))).toBe('Superseded, closed, not in force. Proposed ✓ → Accepted ✓ → Superseded ✕');
});
