// upstream: t3code kit.controls@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * Where the chat's floating parts stack, lowest first, all above the hub's
 * frame. A popup sits above a dialog so it can open inside one, and a
 * tooltip above everything it can describe.
 */
export const LAYER = {
  dialog: 'z-200',
  toast: 'z-210',
  popup: 'z-220',
  tooltip: 'z-230',
} as const;

/**
 * A floating surface that takes the keyboard focus for its items keeps its
 * own shadow: the hub draws focus as a ring on whatever is focused, and the
 * surface is not the thing a person is on.
 */
export const SURFACE = 'border border-line bg-raise text-ink shadow-2 outline-none focus-visible:shadow-2!';

/** How a floating surface comes and goes: a short fade and a slight grow. */
export const POP = 'origin-(--transform-origin) transition-[scale,opacity] duration-(--d-1) ease-out data-starting-style:scale-98 data-starting-style:opacity-0 data-ending-style:scale-98 data-ending-style:opacity-0 data-instant:duration-0';

/** The hub's spinner turn: a set number of turns, then it rests. */
export const SPIN = '[animation:kit-spin_var(--d-spin)_linear_var(--spin-turns)] motion-reduce:[animation:none]';

/** The hub's skeleton shine: a few passes, then it rests. */
export const SHINE = '[animation:kit-shine_var(--d-shine)_ease-in-out_var(--shine-passes)] motion-reduce:[animation:none]';
