/** What the viewer holds of a whiteboard beside its picture: the marks and arrows a hand moves, and the board's point at the picture's corner (VAN-3056). */
import { boardFrame } from '@vantage/layout/core';
import type { ResolvedBoardView } from '@vantage/model/resolved';
import type { Json } from './picture.ts';

export function boardEntry(view: Pick<ResolvedBoardView, 'marks' | 'arrows'>): Json {
  return { board: { marks: view.marks, arrows: view.arrows, origin: boardFrame(view).origin } };
}
