// What a session spent so far (VAN-3065), read from its own transcript and
// its helper agents' transcripts beside it: tokens by kind for each model,
// in the one shape every runtime sends (ORC-4007), and the peak, the most
// context one of the session's own turns read since the report before.
// Totals only: no words of the session leave this file. It prints the
// report's body on one line and the newest message it counted on the next;
// nothing when the session used no tokens. Plain JavaScript with no
// packages, so the session hook runs it with bun or node, whichever the
// machine has.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

/**
 * Reads transcripts, the session's own first: each model message once (a
 * message written over several lines carries the same usage on each),
 * summed by model. The peak counts only the session's own turns after
 * `since`, never a helper agent's.
 * @param {readonly string[]} transcripts
 * @param {string} [since]
 * @returns {{ usage: { model: string, input: number, cacheWrite: number, cacheWrite1h: number, cacheRead: number, output: number }[], peak: number, through?: string }}
 */
export function spendOf(transcripts, since) {
  const seen = new Map();
  let peak = 0;
  let through;
  transcripts.forEach((text, i) => {
    for (const raw of text.split('\n')) {
      if (!raw.includes('"usage"')) continue;
      let l;
      try {
        l = JSON.parse(raw);
      } catch {
        continue;
      }
      const m = l?.message;
      if (!m?.usage || typeof m.model !== 'string' || m.model.startsWith('<')) continue;
      seen.set(`${i}:${m.id ?? raw}`, { model: m.model, u: m.usage });
      if (i === 0 && !l.isSidechain && l.timestamp) {
        if (!through || l.timestamp > through) through = l.timestamp;
        if (!since || l.timestamp > since) peak = Math.max(peak, n(m.usage.input_tokens) + n(m.usage.cache_read_input_tokens) + n(m.usage.cache_creation_input_tokens));
      }
    }
  });
  const by = new Map();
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

/**
 * The session's transcript, then each of its helper agents' beside it.
 * @param {string} transcript
 * @returns {string[]}
 */
export function transcriptsOf(transcript) {
  const helpers = join(dirname(transcript), basename(transcript, '.jsonl'), 'subagents');
  const more = existsSync(helpers) ? readdirSync(helpers).filter((f) => f.endsWith('.jsonl')).sort().map((f) => join(helpers, f)) : [];
  return [transcript, ...more].map((f) => readFileSync(f, 'utf8'));
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
  const [transcript, since] = process.argv.slice(2);
  if (transcript && existsSync(transcript)) {
    const s = spendOf(transcriptsOf(transcript), since || undefined);
    if (s.usage.length) process.stdout.write(`${JSON.stringify({ usage: s.usage, ...(s.peak ? { peak: s.peak } : {}) })}\n${s.through ?? ''}\n`);
  }
}
