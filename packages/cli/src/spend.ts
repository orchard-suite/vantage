/**
 * The `spend` command the plugin's Stop hook runs (VAN-3065): what this
 * session has spent so far, read from its own transcript and its helper
 * agents' transcripts, sent to the hub as its run's spend in the one shape
 * every runtime sends (ORC-4007): tokens by kind for each model, and the
 * peak, the most context one turn of the session read. Totals only: no
 * words of the session leave the machine. The newest message a report
 * counted is kept per session in the cache, so each report's peak is the
 * peak of the turns since the one before.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { restOf, type HubLink } from '@vantage/mcp';

/** One model's tokens, by kind, as ORC-4007 counts them. */
export interface ModelUse {
  readonly model: string;
  readonly input: number;
  readonly cacheWrite: number;
  readonly cacheWrite1h: number;
  readonly cacheRead: number;
  readonly output: number;
}

/** What a session spent so far, and the most context one of its turns read since `since`. */
export interface SessionSpend {
  readonly usage: readonly ModelUse[];
  readonly peak: number;
  /** The newest message counted. */
  readonly through?: string;
}

interface Usage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: { ephemeral_1h_input_tokens?: number };
}
interface Line {
  timestamp?: string;
  isSidechain?: boolean;
  message?: { id?: string; model?: string; usage?: Usage };
}

const n = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Reads transcripts, the session's own first: each model message once (a
 * message written over several lines carries the same usage on each),
 * summed by model. The peak counts only the session's own turns after
 * `since`, never a helper agent's.
 */
export function spendOf(transcripts: readonly string[], since?: string): SessionSpend {
  const seen = new Map<string, { model: string; u: Usage }>();
  let peak = 0;
  let through: string | undefined;
  transcripts.forEach((text, i) => {
    for (const raw of text.split('\n')) {
      if (!raw.includes('"usage"')) continue;
      let l: Line;
      try {
        l = JSON.parse(raw) as Line;
      } catch {
        continue;
      }
      const m = l.message;
      if (!m?.usage || !m.model || m.model.startsWith('<')) continue;
      seen.set(`${i}:${m.id ?? raw}`, { model: m.model, u: m.usage });
      if (i === 0 && !l.isSidechain && l.timestamp) {
        if (!through || l.timestamp > through) through = l.timestamp;
        if (!since || l.timestamp > since) peak = Math.max(peak, n(m.usage.input_tokens) + n(m.usage.cache_read_input_tokens) + n(m.usage.cache_creation_input_tokens));
      }
    }
  });
  const by = new Map<string, { input: number; cacheWrite: number; cacheWrite1h: number; cacheRead: number; output: number }>();
  for (const { model, u } of seen.values()) {
    const t = by.get(model) ?? { input: 0, cacheWrite: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 };
    t.input += n(u.input_tokens);
    t.cacheWrite += n(u.cache_creation_input_tokens);
    t.cacheWrite1h += Math.min(n(u.cache_creation?.ephemeral_1h_input_tokens), n(u.cache_creation_input_tokens));
    t.cacheRead += n(u.cache_read_input_tokens);
    t.output += n(u.output_tokens);
    by.set(model, t);
  }
  return { usage: [...by].map(([model, t]) => ({ model, ...t })).sort((a, b) => a.model.localeCompare(b.model)), peak, ...(through ? { through } : {}) };
}

/** The session's transcript, then each of its helper agents' beside it. */
export function transcriptsOf(transcript: string): string[] {
  const helpers = join(dirname(transcript), basename(transcript, '.jsonl'), 'subagents');
  const more = existsSync(helpers) ? readdirSync(helpers).filter((f) => f.endsWith('.jsonl')).sort().map((f) => join(helpers, f)) : [];
  return [transcript, ...more].map((f) => readFileSync(f, 'utf8'));
}

/** How long the cache keeps a session's newest report. */
const KEEP_DAYS = 14;

function sinceFile(session: string, env: NodeJS.ProcessEnv = process.env): string {
  return join(env['XDG_CACHE_HOME'] || join(homedir(), '.cache'), 'vantage', 'spend', session.replace(/[^\w.-]/g, '_'));
}

/** Sends the session's spend to its run; quiet when the hub does not know the run. */
export async function spendCommand(link: HubLink, session: string, transcript: string): Promise<void> {
  if (!existsSync(transcript)) return;
  const file = sinceFile(session);
  const since = existsSync(file) ? readFileSync(file, 'utf8').trim() || undefined : undefined;
  const s = spendOf(transcriptsOf(transcript), since);
  if (!s.usage.length) return;
  const rest = restOf(link, (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(4_000) }));
  await rest('POST', `/runs/${encodeURIComponent(session)}/spend`, { usage: s.usage, ...(s.peak ? { peak: s.peak } : {}) });
  if (!s.through) return;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, s.through);
  const old = Date.now() - KEEP_DAYS * 86_400_000;
  for (const f of readdirSync(dirname(file))) {
    const p = join(dirname(file), f);
    if (statSync(p).mtimeMs < old) rmSync(p, { force: true });
  }
}
