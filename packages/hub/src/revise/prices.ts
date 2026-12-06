/**
 * What a model's tokens cost, so limits are counted in money (VAN-5033
 * point 6). A price is US dollars for a million tokens of each kind. The
 * list below is the maker's list price for the models it names; a
 * deployment names its own models and rates in AI_PRICES, which win. A
 * model with no price is counted at the dearest rate the table holds, so
 * a limit is never reached late for want of a price.
 */
import { z } from 'zod';

export interface Price {
  readonly input: number;
  readonly output: number;
  /** Input read from the cache. */
  readonly cacheRead: number;
  /** Input written to the cache. */
  readonly cacheWrite: number;
}

/** The tokens of one use of the model, by kind. */
export interface Counted {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

const Rate = z.number().nonnegative().max(100_000);
/** AI_PRICES: model id, or the start of one, to its price. Cache rates left out follow the input rate. */
export const PricesSchema = z.record(z.string().min(1), z.object({ input: Rate, output: Rate, cacheRead: Rate.optional(), cacheWrite: Rate.optional() }));
export type PricesInput = z.infer<typeof PricesSchema>;

/** A cache read is a tenth of fresh input and a cache write a quarter more, where a price names neither. */
const price = (input: number, output: number, cacheRead = input / 10, cacheWrite = input * 1.25): Price => ({ input, output, cacheRead, cacheWrite });

/** List prices by the start of a model's id. A model with a price that depends on the prompt's size is listed at its higher one. */
const LIST: Readonly<Record<string, Price>> = {
  'claude-fable-5-2': price(8, 40, 0.2),
  'claude-mythos-5-2': price(8, 40, 0.2),
  'claude-fable-5-1': price(10, 50, 0.25),
  'claude-mythos-5-1': price(10, 50, 0.25),
  'claude-fable-5': price(10, 50, 1),
  'claude-mythos-5': price(10, 50, 1),
  'claude-opus-5-5': price(4, 20, 0.2),
  'claude-opus-5': price(5, 25),
  'claude-opus-4-8': price(5, 25),
  'claude-sonnet-5-5': price(2, 10, 0.1),
  'claude-sonnet-5': price(2, 10),
  'claude-haiku-5-5': price(0.5, 2.5),
};

export interface PriceTable {
  /** The price of a model, and whether the table names it. */
  of(model: string): { readonly price: Price; readonly known: boolean };
  /** What these tokens cost on this model, in US dollars. */
  cost(model: string, tokens: Counted): number;
}

export function priceTable(own: PricesInput = {}): PriceTable {
  const rows: Record<string, Price> = { ...LIST };
  for (const [model, p] of Object.entries(own)) rows[model] = price(p.input, p.output, p.cacheRead, p.cacheWrite);
  // The longest start wins, so claude-opus-5-5 is never read as claude-opus-5.
  const starts = Object.keys(rows).sort((a, b) => b.length - a.length);
  const all = Object.values(rows);
  const dearest: Price = { input: Math.max(...all.map((p) => p.input)), output: Math.max(...all.map((p) => p.output)), cacheRead: Math.max(...all.map((p) => p.cacheRead)), cacheWrite: Math.max(...all.map((p) => p.cacheWrite)) };
  const of = (model: string): { price: Price; known: boolean } => {
    const start = starts.find((s) => model.startsWith(s));
    return start ? { price: rows[start]!, known: true } : { price: dearest, known: false };
  };
  return {
    of,
    cost(model, t) {
      const p = of(model).price;
      return (t.input * p.input + t.output * p.output + t.cacheRead * p.cacheRead + t.cacheWrite * p.cacheWrite) / 1_000_000;
    },
  };
}

const tables = new WeakMap<object, PriceTable>();

/** The deployment's prices: the list, with AI_PRICES over it. */
export function pricesOf(config: { readonly AI_PRICES?: string | undefined }): PriceTable {
  let table = tables.get(config);
  if (!table) {
    table = priceTable(config.AI_PRICES ? PricesSchema.parse(JSON.parse(config.AI_PRICES)) : {});
    tables.set(config, table);
  }
  return table;
}

/** Money as a person reads it: `$4.20`, and `$0.004` for less than a cent. */
export function usd(n: number): string {
  if (n > 0 && n < 0.01) return `$${n.toFixed(3)}`;
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
