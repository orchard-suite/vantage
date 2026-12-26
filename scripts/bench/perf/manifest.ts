/**
 * What a run needs to know about a built hub, kept on disk between build
 * and run: what the scenario made (its people busiest first, workspaces,
 * registries, programs, and kinds, all made up, and the hub's own keys),
 * the scale, and the census day of the shape it was built to.
 */
import type { Built } from '../../../packages/hub/src/scenario/fill.ts';
import type { Shape } from '../../../packages/hub/src/scenario/shape.ts';

export interface Manifest extends Omit<Built, 'seconds'> {
  readonly scale: number;
  readonly built: string;
  /** The census day the shape was counted on. */
  readonly counted: string;
}

export function manifestOf(built: Built, shape: Shape, scale: number): Manifest {
  const { seconds: _seconds, ...kept } = built;
  return { ...kept, scale, built: new Date().toISOString(), counted: shape.counted };
}
