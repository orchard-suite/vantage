/** The words the door takes in come from outside, so each value shaped like a secret is cut out before anything keeps them (Orchard decision 1026). */
import { maskSecrets } from '@vantage/connectors';

/** What was cut out of some words: how many values, and what each kind is called. */
export interface Cut {
  readonly count: number;
  readonly kinds: readonly string[];
}

export interface Sweeper {
  /** The words with every secret cut out, and no longer than `max` when any was. */
  readonly take: (text: string, max?: number) => string;
  /** What was cut out of all of them so far, and what each kind is called. */
  readonly cut: () => Cut;
}

/** Sweeps the words of one event, counting across them, on top of what an earlier sweep of them cut. */
export function sweeper(was?: Cut): Sweeper {
  let count = was?.count ?? 0;
  const kinds = new Set<string>(was?.kinds);
  return {
    take: (text, max = Infinity) => {
      const r = maskSecrets(text, { outside: true });
      count += r.count;
      for (const k of r.kinds) kinds.add(k);
      return r.count ? r.text.slice(0, max) : text;
    },
    cut: () => ({ count, kinds: [...kinds] }),
  };
}
