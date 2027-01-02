/**
 * The sweep of a file an app sent with a request (VANW-1435): it is read
 * for secrets before the item, a person, a job, or a model has it. A text
 * file loses each value shaped like a secret and keeps the rest. A picture
 * or a PDF is read for its words by the renderer, which holds no secret and
 * reaches no network; one that shows a secret is deleted, since no part of
 * it can be taken out for sure. So is a file nothing could read, and the
 * item says which file and why.
 */
import { maskSecrets, secretsRead, tokensIn } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { appPrincipal, type Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { typeByBytes } from '../sprout/attachments.ts';
import { attachTo, noteOn } from '../tracking/attach-write.ts';
import type { MaskedEvent, WithheldEvent } from '../tracking/masked.ts';
import { repeat } from '../tracking/write.ts';
import type { JobLog, JobRow } from '../worker/jobs.ts';
import { heldKey, heldPrefix, SENT_FILE_MAX, type HeldFile } from './sent-files.ts';
import { capped } from '../blob/blob.ts';
import { sha256Bytes } from '../crypto.ts';
import { personPrincipal } from '../models/desk.ts';
import { moves } from './moving.ts';

/** The largest text swept, a file's or what was read out of one: the sweep reads it whole. */
const TEXT_MAX = 2 * 1024 ** 2;
/** The longest the renderer may take to read one file. */
const READ_MS = 5 * 60_000;

type Verdict = { readonly keep: Uint8Array; readonly type: string; readonly masked?: Omit<MaskedEvent, 'type' | 'file'> } | Pick<WithheldEvent, 'why' | 'kinds'>;

/** The words in a picture or a PDF, read by the renderer; none when it cannot be read, and an error when the renderer cannot be reached. */
async function wordsIn(ctx: AppContext, renderer: string, bytes: Uint8Array, type: string): Promise<string | undefined> {
  const res = await ctx.fetch(`${renderer}/read`, { method: 'POST', headers: { 'content-type': type }, body: new Uint8Array(bytes), signal: AbortSignal.timeout(READ_MS) });
  if (res.status === 422) return undefined;
  if (!res.ok) throw new Error(`the renderer answered ${res.status}`);
  return ((await res.json()) as { text: string }).text;
}

/** The bytes of a file that came with a person's answer, read from Dispatch; an error when they are not there, or are not what it named. */
async function fromDispatch(ctx: AppContext, from: NonNullable<HeldFile['from']>): Promise<Uint8Array> {
  const res = await ctx.fetch(`${ctx.config.DISPATCH_URL}${from.path}`, { headers: { authorization: `Bearer ${ctx.config.DISPATCH_TOKEN}` }, redirect: 'error', signal: AbortSignal.timeout(READ_MS) });
  if (!res.ok || !res.body) throw new Error(`Dispatch answered ${res.status}`);
  const bytes = new Uint8Array(await new Response(capped(res.body, SENT_FILE_MAX)).arrayBuffer());
  if ((await sha256Bytes(bytes)) !== from.sha256) throw new Error('the bytes Dispatch sent are not the file it named');
  return bytes;
}

async function judge(ctx: AppContext, bytes: Uint8Array): Promise<Verdict> {
  const type = typeByBytes(bytes);
  if (!type || (type === 'text/plain' && bytes.length > TEXT_MAX)) return { why: 'type' };
  if (type === 'text/plain') {
    const { text, count, kinds } = maskSecrets(new TextDecoder().decode(bytes), { outside: true });
    return count ? { keep: new TextEncoder().encode(text), type, masked: { count, kinds } } : { keep: bytes, type };
  }
  if (moves(bytes, type)) return { why: 'moving' };
  // A picture's own notes, such as a comment or where it was taken, are letters among its bytes.
  const raw = tokensIn(Buffer.from(bytes).toString('latin1'));
  if (raw.length) return { why: 'secret', kinds: raw };
  const renderer = ctx.config.SLIDE_RENDERER_URL;
  if (!renderer) return { why: 'no-reader' };
  const words = await wordsIn(ctx, renderer, bytes, type);
  if (words === undefined || words.length > TEXT_MAX) return { why: 'unread' };
  const kinds = secretsRead(words);
  return kinds.length ? { why: 'secret', kinds } : { keep: bytes, type };
}

/** Says on the item that a file was not kept, then deletes it. */
async function withhold(ctx: AppContext, p: Principal, held: Pick<HeldFile, 'item' | 'file' | 'name'>, d: Pick<WithheldEvent, 'why' | 'kinds'>): Promise<void> {
  await noteOn(ctx, p, held.item, { type: 'withheld', file: held.name, why: d.why, ...(d.kinds ? { kinds: d.kinds } : {}) }, sweptKey(held.file));
  await ctx.blob.delete(heldKey(p.orgId, held.item, held.file));
}

/** The one write a sweep makes on the item, however often its job runs. */
const sweptKey = (file: string): string => `swept:${file}`;

export async function sweepFile(ctx: AppContext, job: Pick<JobRow, 'org_id' | 'payload' | 'attempts' | 'max_attempts'>, jlog: JobLog): Promise<void> {
  const held = job.payload as HeldFile;
  const p = appPrincipal(job.org_id, held.client);
  const key = heldKey(job.org_id, held.item, held.file);
  const say = (outcome: string, kinds: readonly string[] = []): void => {
    jlog.add('info', `file ${outcome}`, { file: held.file, kinds });
    ctx.log.info('events.file.swept', { itemId: held.item, file: held.file, outcome, kinds });
  };
  // A file a person sent back is theirs on the item; what the sweep says of one it kept out is the app's word.
  const owner = (held.user ? await personPrincipal(ctx.db, held.user) : undefined) ?? p;
  const kept = await ctx.blob.get(key);
  // The item was deleted since, or an earlier run of this job finished with the file and only its record was lost.
  if ((!kept && !held.from) || !(await maybe(ctx.db, 'select 1 from item_rows where id = $1', [held.item])) || (await repeat(ctx, p, sweptKey(held.file))) || (await repeat(ctx, owner, sweptKey(held.file)))) {
    await ctx.blob.delete(key);
    return say('gone');
  }
  let verdict: Verdict;
  try {
    verdict = await judge(ctx, kept ?? (await fromDispatch(ctx, held.from!)));
  } catch (err) {
    if (job.attempts < job.max_attempts) throw err;
    ctx.log.warn('events.file.unread', { itemId: held.item, file: held.file, error: err as Error });
    verdict = { why: 'unread' };
  }
  if ('why' in verdict) {
    await withhold(ctx, p, held, verdict);
    return say(verdict.why, verdict.kinds);
  }
  const { keep, type, masked } = verdict;
  await attachTo(ctx, owner, held.item, { name: held.name, contentType: type, body: keep, ...(held.note?.team ? {} : { asked: true as const }), ...(held.note ? { note: held.note.id } : {}), ...(masked ? { masked } : {}) }, sweptKey(held.file));
  await ctx.blob.delete(key);
  say(masked ? 'masked' : 'kept', masked?.kinds);
}

/** Deletes each held file whose sweep ended without it, as when its worker died on its last try, and says so on its item; answers how many. */
export async function dropHeldFiles(ctx: AppContext, orgId: string): Promise<number> {
  const keys = await ctx.blob.list(heldPrefix(orgId));
  if (!keys.length) return 0;
  const jobs = await ctx.db.query<{ payload: HeldFile; live: boolean }>("select payload, true as live from jobs where org_id = $1 and kind = 'file-sweep' union all select payload, false from job_history where org_id = $1 and kind = 'file-sweep'", [orgId]);
  let removed = 0;
  for (const key of keys) {
    const mine = jobs.filter((j) => heldKey(orgId, j.payload.item, j.payload.file) === key);
    // A file with no job yet is one the door is holding now, or one it stopped on; the event is sent again, or it is an hour old.
    if (mine.some((j) => j.live)) continue;
    const ended = mine[0]?.payload;
    if (ended) await withhold(ctx, appPrincipal(orgId, ended.client), ended, { why: 'unread' });
    else {
      const [, , item] = key.split('/');
      if ((await ctx.db.query("select 1 from item_rows where id = $1 and created_at > now() - interval '1 hour'", [item])).length) continue;
      await ctx.blob.delete(key);
    }
    removed++;
  }
  if (removed) ctx.log.warn('events.file.dropped', { orgId, removed });
  return removed;
}
