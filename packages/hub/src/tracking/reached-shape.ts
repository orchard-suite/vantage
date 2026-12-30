import type { StateClass } from '@vantage/model';

/** How far an item's code has got (VAN-3170), as an item of a kind whose proof only shows keeps it beside its own state. */
export interface Reached {
  /** The stage of its kind's delivery path every commit reached; absent where the kind draws no path, or no stage has them all. */
  readonly stage?: string;
  /** What that says of the work: `done` once it is live or released, `in-progress` once it landed. */
  readonly class: Extract<StateClass, 'in-progress' | 'done'>;
  /** When the last of its commits got there. */
  readonly at: string;
  /** Nothing more will carry it: it landed in repositories that release nothing. */
  readonly ends?: true;
  /** One of its commits says the item is done. */
  readonly closed?: true;
}
