import { describe, expect, test } from 'bun:test';
import { loadConfig } from '../config.ts';
import { priceTable, pricesOf, usd } from './prices.ts';

const million = { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000 };

describe('what a model costs', () => {
  test('a model is priced by the longest start of its id the table names', () => {
    const t = priceTable();
    expect(t.of('claude-opus-5-5-20261101')).toMatchObject({ known: true, price: { input: 4, output: 20 } });
    expect(t.of('claude-opus-5-20260601')).toMatchObject({ known: true, price: { input: 5, output: 25 } });
    expect(t.cost('claude-sonnet-5-5', { input: 1_000_000, output: 100_000, cacheRead: 0, cacheWrite: 0 })).toBeCloseTo(3, 6);
  });

  test('a cache read is a tenth of input and a cache write a quarter more, where a price names neither', () => {
    const t = priceTable({ 'harbor-large': { input: 6, output: 30 }, 'harbor-small': { input: 1, output: 5, cacheRead: 0.5, cacheWrite: 2 } });
    expect(t.of('harbor-large').price).toEqual({ input: 6, output: 30, cacheRead: 0.6, cacheWrite: 7.5, cacheWrite1h: 12 });
    expect(t.cost('harbor-small', million)).toBeCloseTo(8.5, 6);
  });

  test('input cached for an hour costs twice the input, or its own rate; the rest of what was written keeps the five-minute rate', () => {
    const t = priceTable({ 'harbor-large': { input: 6, output: 30 }, 'harbor-small': { input: 1, output: 5, cacheWrite1h: 3 } });
    const wrote = { input: 0, output: 0, cacheRead: 0, cacheWrite: 1_000_000 };
    expect(t.cost('harbor-large', wrote)).toBeCloseTo(7.5, 6);
    expect(t.cost('harbor-large', { ...wrote, cacheWrite1h: 1_000_000 })).toBeCloseTo(12, 6);
    expect(t.cost('harbor-large', { ...wrote, cacheWrite1h: 400_000 })).toBeCloseTo(0.6 * 7.5 + 0.4 * 12, 6);
    expect(t.cost('harbor-small', { ...wrote, cacheWrite1h: 1_000_000 })).toBeCloseTo(3, 6);
    // A count of hour-long writes above everything written is held to what was written.
    expect(t.cost('harbor-large', { ...wrote, cacheWrite1h: 5_000_000 })).toBeCloseTo(12, 6);
  });

  test("a deployment's own price wins over the list", () => {
    const t = priceTable({ 'claude-sonnet-5-5': { input: 1, output: 4 } });
    expect(t.of('claude-sonnet-5-5').price).toMatchObject({ input: 1, output: 4 });
    expect(t.of('claude-sonnet-5').price).toMatchObject({ input: 2, output: 10 });
  });

  test('a model with no price counts at the dearest rate of each kind, so a limit is never reached late', () => {
    const t = priceTable({ 'harbor-large': { input: 30, output: 12 } });
    const { known, price } = t.of('quay-unknown');
    expect(known).toBe(false);
    expect(price.input).toBe(30);
    expect(price.output).toBe(50);
    expect(price.cacheWrite).toBe(37.5);
    expect(price.cacheWrite1h).toBe(60);
  });
});

describe("a deployment's prices", () => {
  const base = { DATABASE_URL: 'postgres://db.example/vantage', PUBLIC_URL: 'https://vantage.example.com/', AUTH_MODE: 'none', SESSION_SECRET: 's'.repeat(32), SECRETS_KEY: 'k'.repeat(32) };

  test('AI_PRICES is read once for a config, over the list', () => {
    const config = { AI_PRICES: JSON.stringify({ 'harbor-large': { input: 6, output: 30 } }) };
    const t = pricesOf(config);
    expect(t.of('harbor-large').known).toBe(true);
    expect(pricesOf(config)).toBe(t);
    expect(pricesOf({}).of('harbor-large').known).toBe(false);
  });

  test('a hub with prices that do not read refuses to start', () => {
    expect(() => loadConfig({ ...base, AI_PRICES: '{"harbor-large":{"input":-1,"output":2}}' })).toThrow();
    expect(() => loadConfig({ ...base, AI_PRICES: 'not json' })).toThrow();
    expect(loadConfig({ ...base, AI_PRICES: '{"harbor-large":{"input":6,"output":30}}' }).AI_PRICES).toBeDefined();
  });

  test('limits default to money', () => {
    const c = loadConfig(base);
    expect(c.AI_DAILY_USD).toBe(5);
    expect(c.SPROUT_TURN_STEPS).toBe(40);
    expect(c.SPROUT_TURN_USD).toBe(2);
  });

  test('a hub that still sets its daily limit in tokens refuses to start, and says what to set', () => {
    expect(() => loadConfig({ ...base, AI_DAILY_TOKENS: '200000' })).toThrow(/AI_DAILY_TOKENS: is no longer read: limits are counted in US dollars. Set AI_DAILY_USD/);
  });
});

test('money reads as dollars and cents, and less than a cent keeps its thousandths', () => {
  expect(usd(4.2)).toBe('$4.20');
  expect(usd(1234.5)).toBe('$1,234.50');
  expect(usd(0.004)).toBe('$0.004');
  expect(usd(0)).toBe('$0.00');
});
