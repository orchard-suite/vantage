/**
 * Works the studies people asked for, inside a copy of the worker that
 * runs Sprout (VAN-5097), and once a day learns from the drafts each person
 * changed before they sent them. A study is claimed by its row, so two
 * copies never read one mailbox twice; one whose copy went quiet is taken
 * up again, and given up after a few tries. Its owner is told once, when it
 * has something to show or could not be done.
 */
import type { AppContext } from '../context.ts';
import { requireWorkspaceById } from '../authz.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { randomId } from '../crypto.ts';
import { HttpError } from '../http.ts';
import { personPrincipal } from '../models/desk.ts';
import { notifyPerson } from '../notify/notify.ts';
import { sproutConfigured } from '../sprout/credential.ts';
import type { ReadAsk } from '../sprout/desk-read.ts';
import { sdkAsk } from '../sprout/desk-read-run.ts';
import { NoAllowance } from './ask.ts';
import type { Found } from './study.ts';
import { CannotRead, learnFromEdits, studyPerson } from './study-person.ts';
import { studyTeam } from './study-team.ts';

const EVERY_MS = 15_000;
/** How long a copy may say nothing before its study is taken up by another. */
const QUIET_MINUTES = 15;
const TRIES = 3;
/** How far back a first look at a person's edits goes. */
const LEARN_DAYS = 14;

interface Row {
  readonly id: string;
  readonly org_id: string;
  readonly user_id: string | null;
  readonly workspace_id: string | null;
  readonly asked_by: string | null;
}

/** Claims one study that waits, or whose copy went quiet. */
async function claim(db: Db): Promise<Row | undefined> {
  await db.query(`update voice_studies set state = 'failed', ended_at = now(), error = 'It stopped part way more than once. Try it again later.' where kind = 'study' and state = 'working' and tries >= $1 and touched_at < now() - ($2 || ' minutes')::interval`, [TRIES, String(QUIET_MINUTES)]);
  return maybe<Row>(
    db,
    `update voice_studies set state = 'working', touched_at = now(), tries = tries + 1
      where id = (select id from voice_studies where kind = 'study' and (state = 'waiting' or (state = 'working' and touched_at < now() - ($1 || ' minutes')::interval)) order by created_at limit 1 for update skip locked)
      returning id, org_id, user_id, workspace_id, asked_by`,
    [String(QUIET_MINUTES)],
  );
}

/** What a person reads when a study could not be done: the hub's own words for what it knows, one plain line for what it does not. */
const failure = (err: unknown): string => (err instanceof CannotRead || err instanceof NoAllowance || err instanceof HttpError ? err.message : 'Something went wrong while Sprout was reading. Nothing changed. Try it again.');

function news(found: Found, own: boolean): string {
  if (found.draft) return own ? 'Sprout wrote a first draft of your writing voice. Read it, and change what is not you.' : 'Sprout wrote a first draft of the publishing voice. Read it, and change what is not the team.';
  if (!found.asks) return own ? 'What you have already says how you write. Sprout suggests no change.' : 'The publishing voice already says how the team writes. Sprout suggests no change.';
  return `Sprout has ${found.asks} ${found.asks === 1 ? 'suggestion' : 'suggestions'} for you. Nothing changes until you accept one.`;
}

/** Works one study to its end. Answers whether there was one. */
export async function workStudy(ctx: AppContext, ask: ReadAsk): Promise<boolean> {
  const row = await claim(ctx.db);
  if (!row) return false;
  const who = row.user_id ?? row.asked_by;
  const told = async (progress: string): Promise<void> => void (await ctx.db.query('update voice_studies set progress = $2, touched_at = now() where id = $1', [row.id, progress]));
  const link = `${ctx.config.PUBLIC_URL}`;
  let at = `${link}/settings/sprout/voice/found`;
  let done: { found: Found } | { error: string };
  try {
    const p = who ? await personPrincipal(ctx.db, who) : undefined;
    if (!p) throw new CannotRead('The person who asked for this is gone.');
    if (row.workspace_id) {
      const ws = await requireWorkspaceById(ctx.db, p, row.workspace_id, 'viewer');
      at = `${link}/settings/spaces/${encodeURIComponent(ws.slug)}/voice`;
      done = { found: await studyTeam(ctx, p, ws, ask, told) };
    } else done = { found: await studyPerson(ctx, p, ask, told) };
    ctx.log.info('voice.study', { study: row.id, userId: who, mail: done.found.mail, chat: done.found.chat, pages: done.found.pages, asks: done.found.asks, draft: done.found.draft ?? false });
  } catch (err) {
    done = { error: failure(err) };
    ctx.log.warn('voice.study.failed', { study: row.id, userId: who, error: err });
  }
  await ctx.db.query('update voice_studies set state = $2, found = $3::jsonb, error = $4, progress = null, ended_at = now() where id = $1', [row.id, 'found' in done ? 'done' : 'failed', 'found' in done ? JSON.stringify(done.found) : null, 'error' in done ? done.error : null]);
  if (who) await notifyPerson(ctx, { userId: who, orgId: row.org_id, workspaceId: row.workspace_id, kind: 'voice', title: 'found' in done ? (row.workspace_id ? 'Sprout studied how your team publishes' : 'Sprout studied how you write') : 'Sprout could not finish its study', body: 'found' in done ? news(done.found, !row.workspace_id) : done.error, link: at, once: `voice-study:${row.id}` });
  return true;
}

/** Looks once a day at how each person changed the drafts Sprout wrote them, where they let it learn. */
export async function learnDaily(ctx: AppContext, ask: ReadAsk, now = new Date()): Promise<number> {
  const day = dayOf(now);
  const due = await ctx.db.query<{ org_id: string; user_id: string; since: Date | null }>(
    `select v.org_id, v.user_id, (select max(s.created_at) from voice_studies s where s.user_id = v.user_id and s.kind = 'learn' and s.used) as since
       from (select distinct on (user_id) org_id, user_id, body from voices where user_id is not null order by user_id, version desc) v
       join users u on u.id = v.user_id and u.disabled_at is null
      where (v.body->>'learn')::boolean and not exists (select 1 from voice_studies s where s.user_id = v.user_id and s.kind = 'learn' and s.day = $1::date)
        and exists (select 1 from sprout_conversations c where c.user_id = v.user_id and c.updated_at > now() - interval '3 days') limit 50`,
    [day],
  );
  let n = 0;
  for (const d of due) {
    const id = `vst_${randomId()}`;
    const mine = await ctx.db.query("insert into voice_studies (id, org_id, user_id, kind, day, state, touched_at) values ($1, $2, $3, 'learn', $4::date, 'working', now()) on conflict do nothing returning id", [id, d.org_id, d.user_id, day]);
    if (!mine.length) continue;
    try {
      const p = await personPrincipal(ctx.db, d.user_id);
      const asks = p && (await learnFromEdits(ctx, p, ask, d.since ?? new Date(now.getTime() - LEARN_DAYS * 86_400_000), now));
      await ctx.db.query("update voice_studies set state = 'done', used = $2, ended_at = now() where id = $1", [id, asks !== undefined]);
      if (asks) await notifyPerson(ctx, { userId: d.user_id, orgId: d.org_id, workspaceId: null, kind: 'voice', title: 'Sprout learned from your edits', body: `It has ${asks} ${asks === 1 ? 'suggestion' : 'suggestions'} for your writing voice, from drafts you changed before you sent them.`, link: `${ctx.config.PUBLIC_URL}/settings/sprout/voice`, once: `voice-learn:${id}` });
      n += asks ?? 0;
    } catch (err) {
      await ctx.db.query("update voice_studies set state = 'failed', error = $2, ended_at = now() where id = $1", [id, failure(err)]);
      ctx.log.warn('voice.learn.failed', { userId: d.user_id, error: err });
    }
  }
  return n;
}

export interface VoiceStudies {
  start(): Promise<void>;
  stop(): Promise<void>;
}

/** The studies, in a copy that runs Sprout. */
export function voiceStudies(ctx: AppContext, ask: ReadAsk = sdkAsk(ctx)): VoiceStudies {
  let timer: ReturnType<typeof setInterval> | undefined;
  let busy: Promise<unknown> | undefined;
  let looked = '';
  const pass = (): void => {
    if (busy || !sproutConfigured(ctx.config)) return;
    busy = ctx.load
      .loop('voice studies', async () => {
        while (await workStudy(ctx, ask));
        // The first pass of each hour looks for a day's edits; a person's day is read once however often it looks.
        const hour = new Date().toISOString().slice(0, 13);
        if (hour === looked) return;
        looked = hour;
        await learnDaily(ctx, ask);
      }, { apart: true })
      .catch((err: unknown) => ctx.log.error('voice.studies.failed', { error: err }))
      .finally(() => (busy = undefined));
  };
  return {
    async start() {
      pass();
      timer = setInterval(pass, EVERY_MS);
    },
    async stop() {
      if (timer) clearInterval(timer);
      await busy;
    },
  };
}
