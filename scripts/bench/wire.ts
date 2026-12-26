#!/usr/bin/env bun
/**
 * The wire between a caller and a hub, measured from where this runs: what
 * one round trip takes with nothing for the hub to do, and what opening a
 * connection costs before the first one. It is the part of every wait
 * Vantage cannot tune (perf/floor.ts), and it depends on where the caller
 * sits, so it is read again from each place people work.
 *
 *   bun scripts/bench/wire.ts --hub https://hub.example.com [--n 60] [--write]
 *
 * It asks only `/healthz`, one request at a time, which reads nothing and
 * needs no key, so it loads a hub in use with nothing. The hub's own time
 * is taken out of each trip by the hub's Server-Timing header. `--write`
 * keeps the result in the load model (perf/model.json), where the trace,
 * the witness, and the browser run read it. It runs curl, which times the
 * parts of a connection apart.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { hubMsOf, type Wire } from './perf/floor.ts';
import { MODEL_FILE, type Model } from './perf/model.ts';

/** Connections opened to time the opening: fewer than the trips, since each is several trips. */
const OPENED = 15;
const FORMAT = '%{num_connects}\t%{time_namelookup}\t%{time_connect}\t%{time_appconnect}\t%{time_starttransfer}\t%header{server-timing}\n';

interface Asked {
  readonly opened: boolean;
  /** The TCP and TLS handshakes, name lookup left out: a browser keeps the name. */
  readonly connectMs: number;
  readonly firstMs: number;
  readonly hubMs: number | null;
}

/** `n` requests on one connection, in order. */
function ask(url: string, n: number): Asked[] {
  const run = spawnSync('curl', ['-sS', '--fail', '--max-time', '30', '-w', FORMAT, ...Array.from({ length: n }, () => ['-o', '/dev/null', url]).flat()], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`${url} did not answer: ${run.stderr.trim() || run.error?.message}`);
  return run.stdout.trimEnd().split('\n').map((line) => {
    const [opened, name, tcp, tls, first, timing] = line.split('\t');
    return { opened: Number(opened) > 0, connectMs: (Math.max(Number(tcp), Number(tls)) - Number(name)) * 1000, firstMs: Number(first) * 1000, hubMs: hubMsOf(timing) };
  });
}

const at = (xs: readonly number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return Math.round((s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] ?? 0) * 10) / 10;
};

export function measureWire(hub: string, n: number): Wire & { readonly counted: boolean } {
  const url = `${hub.replace(/\/$/, '')}/healthz`;
  const warm = ask(url, n + 1).filter((x) => !x.opened);
  if (!warm.length) throw new Error(`${hub} closes the connection after each answer, so every request opens one`);
  const trips = warm.map((x) => Math.max(0, x.firstMs - (x.hubMs ?? 0)));
  const opened = Array.from({ length: OPENED }, () => ask(url, 1)[0]!.connectMs);
  return { tripMs: at(trips, 0.5), p95Ms: at(trips, 0.95), connectMs: at(opened, 0.5), counted: warm.every((x) => x.hubMs !== null) };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (name: string): string | undefined => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined);
  const hub = opt('hub');
  if (!hub) {
    console.error('bun scripts/bench/wire.ts --hub <url> [--n 60] [--write]');
    process.exit(2);
  }
  const { counted, ...wire } = measureWire(hub, Number(opt('n') ?? '60'));
  console.log(`From here, one round trip takes ${wire.tripMs} ms (p95 ${wire.p95Ms} ms), and opening a connection ${wire.connectMs} ms more, once.${counted ? '' : " The hub sent no Server-Timing, so the hub's own part of a trip is still in it."}`);
  if (args.includes('--write')) {
    const model = JSON.parse(readFileSync(MODEL_FILE, 'utf8')) as Model;
    if (model.wire) console.log(`The model held ${model.wire.tripMs} ms.`);
    writeFileSync(MODEL_FILE, `${JSON.stringify({ ...model, wire }, null, 1)}\n`);
  }
  console.log(JSON.stringify(wire));
}
