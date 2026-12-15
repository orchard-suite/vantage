#!/usr/bin/env bun
/**
 * What a person waits on in a browser (VAN-0012): each page a person
 * opens, loaded whole in Chromium as one person, timed until every panel
 * has its data, so a page whose frame comes fast but whose Timeline fills
 * late is timed by the Timeline. A load is done when no request but the
 * page's live stream of changes has been in flight for a second; its time is the end of the last answer it
 * waited on. Each load keeps its slowest request, the one a fix starts at.
 *
 *   bun scripts/bench/browser.ts --hub http://127.0.0.1:4848 --run <stage>.json [--loads 5] [--only today,inbox] [--json out.json]
 *
 * `--run` is a measured stage's result (scripts/bench/twin.ts writes it):
 * its subject names the pages, as the API bench loaded them. The hub signs
 * the person in from the proxy's headers, as a twin's does. Chromium comes
 * from `bunx playwright install chromium`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { budgetOf } from './perf/budgets.ts';
import type { StepResult } from './perf/step.ts';
import { SURFACES } from './perf/surfaces.ts';
import { HELD_MS } from '../../packages/hub/src/day/read.ts';

const args = process.argv.slice(2);
const opt = (name: string, fallback?: string): string => {
  const i = args.indexOf(`--${name}`);
  const v = i >= 0 ? args[i + 1] : fallback;
  if (v === undefined) throw new Error(`--${name} is needed`);
  return v;
};
const HUB = opt('hub').replace(/\/$/, '');
const LOADS = Number(opt('loads', '5'));
const QUIET_MS = 1000;
/** A page's live stream of changes stays open while the page does, and its telemetry reports after it drew: neither is data the page waits on. */
const waited = (r: { resourceType(): string; url(): string }): boolean => r.resourceType() !== 'eventsource' && !new URL(r.url()).pathname.startsWith('/api/telemetry');
const LIMIT_MS = 120_000;

export interface PageTiming {
  readonly surface: string;
  readonly n: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
  readonly budget: { readonly p95: number; readonly p99: number };
  /** The request that ended last in the slowest load, by its route, and when it ended. */
  readonly slowest: { readonly path: string; readonly ms: number };
  readonly requests: number;
  /** Every request of the slowest load, by its route's shape, from when it began to when it ended: a request that begins only as another ends waits on it. */
  readonly waterfall: readonly Request[];
  readonly error?: string;
}

interface Request {
  readonly path: string;
  readonly start: number;
  readonly end: number;
}

/** The words a space's path uses for its own parts; any other segment there names a document. */
const PARTS = new Set(['work', 'decisions', 'records', 'goals', 'api', 'plan', 'map', 'pages', 'settings']);

/** A path cut to its route's shape: a space, a document, and any segment holding a digit become placeholders, so no name leaves the twin. */
export function shapeOf(path: string): string {
  const seg = path.split('/');
  return seg
    .map((x, i) => {
      if (!x) return x;
      if (seg[i - 1] === 'w' || seg[i - 1] === 'spaces' || seg[i - 1] === 'workspaces') return ':workspace';
      if (seg[i - 1] === 'program' || seg[i - 1] === 'scopes') return ':scope';
      if (seg[1] === 'w' && i === 3 && !PARTS.has(x)) return ':doc';
      return /^v\d+$/.test(x) || (!/\d/.test(x) && x.length <= 24) ? x : ':id';
    })
    .join('/');
}

const result = JSON.parse(readFileSync(opt('run'), 'utf8')) as StepResult;
const subject = result.run?.subject;
if (!subject) throw new Error(`${opt('run')} holds no measured run with a subject; give a stage's result from twin.ts`);
const only = args.includes('--only') ? opt('only').split(',') : undefined;
const pages = SURFACES.filter((s) => s.who === 'person' && (!only || only.includes(s.id))).flatMap((s) => {
  const first = s.steps(subject)[0]?.[0];
  return first && (first.page || first.html) && first.method === 'GET' ? [{ id: s.id, path: first.path }] : [];
});

const s = (id: string): (typeof SURFACES)[number] => SURFACES.find((x) => x.id === id)!;
const browser = await chromium.launch();
const out: PageTiming[] = [];
try {
  const context = await browser.newContext({ extraHTTPHeaders: { 'x-forwarded-user': subject.email, 'x-forwarded-email': subject.email }, viewport: { width: 1440, height: 900 } });
  for (const p of pages) {
    const times: number[] = [];
    let slowest = { path: '', ms: 0 };
    let requests = 0;
    let waterfall: Request[] = [];
    let error: string | undefined;
    // A page that reads the person's day waits out the hub's hold on it, so each load reads the day as a person opening it fresh does.
    const day = p.path === '/' || s(p.id).steps(subject).flat().some((a) => a.path.startsWith('/api/v1/day'));
    for (let i = 0; i <= LOADS; i++) {
      if (day && i) await Bun.sleep(HELD_MS + 1000);
      const page = await context.newPage();
      const inFlight = new Map<unknown, number>();
      const ended: { path: string; at: number }[] = [];
      const fall: Request[] = [];
      let last = performance.now();
      const t0 = performance.now();
      // A live stream of changes stays open while the page does: it is no data the page waits on.
      page.on('request', (r) => void (waited(r) && inFlight.set(r, performance.now() - t0)));
      const done = (r: { url(): string }): void => {
        const start = inFlight.get(r);
        if (start === undefined) return;
        inFlight.delete(r);
        last = performance.now();
        const path = new URL(r.url()).pathname;
        ended.push({ path, at: last - t0 });
        fall.push({ path: shapeOf(path), start: Math.round(start), end: Math.round(last - t0) });
      };
      page.on('requestfinished', done);
      page.on('requestfailed', done);
      try {
        await page.goto(`${HUB}${p.path}`, { waitUntil: 'commit', timeout: LIMIT_MS });
        while (inFlight.size || performance.now() - last < QUIET_MS) {
          if (performance.now() - t0 > LIMIT_MS) throw new Error(`still loading after ${LIMIT_MS / 1000} s`);
          await Bun.sleep(50);
        }
      } catch (err) {
        error = (err as Error).message.slice(0, 160);
      }
      await page.close();
      // The first load warms what a process starts once, as the API bench's does.
      if (i === 0) continue;
      const ms = Math.round(last - t0);
      times.push(ms);
      requests = Math.max(requests, ended.length);
      if (ms >= slowest.ms) {
        const end = ended.sort((a, b) => b.at - a.at)[0];
        slowest = { path: shapeOf(end?.path ?? p.path), ms: Math.round(end?.at ?? ms) };
        waterfall = fall.sort((a, b) => a.start - b.start);
      }
    }
    const sorted = [...times].sort((a, b) => a - b);
    const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)] ?? 0;
    out.push({ surface: p.id, n: times.length, p50: at(0.5), p95: at(0.95), max: sorted[sorted.length - 1] ?? 0, budget: budgetOf(p.id), slowest, requests, waterfall, ...(error ? { error } : {}) });
    console.error(`${p.id}: p50 ${at(0.5)} ms, p95 ${at(0.95)} ms, last to end ${slowest.path} at ${slowest.ms} ms${error ? `, ${error}` : ''}`);
  }
} finally {
  await browser.close();
}
if (args.includes('--json')) writeFileSync(opt('json'), JSON.stringify({ at: new Date().toISOString(), stage: result.stage, loads: LOADS, pages: out }, null, 1));
