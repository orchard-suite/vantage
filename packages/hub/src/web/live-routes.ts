/**
 * The viewer's live routes: the event stream per document, which carries
 * saves and renders as plain messages and presence beats as `presence`
 * events, and the beat a viewer posts to say where it is. Beside them, a
 * person's own stream (VAN-3080): it says `items` when an item they own,
 * hold, claim, or watch moves, or a run of theirs starts or ends, `files`
 * when something of their own files moves (VAN-5028), and `pulse` with the
 * minutes their agents just worked in (VANW-1378), and `hub` with the whole
 * hub's activity as totals (VAN-5067). They say in turn when an
 * item's card is in front of them. The document's routes resolve the
 * document the way the bundle does, so a guest link works on them too.
 */
import { Hono, type Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Live } from '../live.ts';
import { channelName } from '../db/db.ts';
import { resolveFile, type ResolvedDocument } from './resolve.ts';
import { createRateLimiter } from '../ratelimit.ts';
import { HttpError } from '../http.ts';
import { body } from '../api/common.ts';
import { BeatSchema, forReader, PRESENCE_CHANNEL_PREFIX, publishBeat, speakerName, stamp, type Reader, type Speaker } from '../presence.ts';
import { GUEST_LIMIT } from './pages.ts';
import { reachOf } from '../tracking/access.ts';
import { kindNamed } from '../tracking/kinds.ts';
import { ON_PAGE_PATH, PERSON_EVENTS_PATH } from './app-paths.ts';
import { OnPageSchema, sayOnPage } from '../notify/on-page.ts';
import { hubPulse } from '../pulse/hub-pulse.ts';

/** Beats per session per minute: a presenter sends at most five a second, with room for bursts. */
export const BEAT_LIMIT = { requests: 600, windowMs: 60_000 };
/** Beats per guest link or address per minute: a link shared with a room shares this. */
const GUEST_BEAT_LIMIT = { requests: 3_000, windowMs: 60_000 };
const PING_MS = 25_000;

export function liveRoutes(ctx: AppContext, live: Live, presence: Live, kinds: Live, people: Live): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const guestLimiter = createRateLimiter(GUEST_LIMIT.requests, GUEST_LIMIT.windowMs);
  const guestBeats = createRateLimiter(GUEST_BEAT_LIMIT.requests, GUEST_BEAT_LIMIT.windowMs);
  const sessions = createRateLimiter(BEAT_LIMIT.requests, BEAT_LIMIT.windowMs);

  const events = async (c: Context<HubEnv>, file: string | undefined): Promise<Response> => {
    const resolved = await resolveFile(ctx, c, file, guestLimiter, { recordGuestOpen: false });
    const { document } = resolved;
    const reader = readerOf(c, resolved);
    const enc = new TextEncoder();
    let unsubscribe: (() => Promise<void>) | undefined;
    let unpresence: (() => Promise<void>) | undefined;
    let unkinds: (() => Promise<void>)[] = [];
    // A roadmap on the page names the kinds it draws, and a whiteboard the codes its items' keys start with; it hears when their items move, never what moved.
    const watched = resolved.guest ? [] : await kindsToWatch(ctx, c, c.req.query('kinds'), c.req.query('codes'));
    let ping: ReturnType<typeof setInterval> | undefined;
    const stop = (): void => {
      clearInterval(ping);
      // The database may already be closing (the pod stops); the listener goes with it.
      const quiet = (err: unknown): void => ctx.log.debug('live.unsubscribe.failed', { documentId: document.id, error: err });
      unsubscribe?.().catch(quiet);
      unpresence?.().catch(quiet);
      for (const u of unkinds) u().catch(quiet);
      unsubscribe = unpresence = undefined;
      unkinds = [];
    };
    const stream = new ReadableStream({
      async start(controller) {
        // The retry hint tells the client to come back in a second if the stream ends, which it does when this pod drains.
        controller.enqueue(enc.encode(': connected\n\nretry: 1000\n\n'));
        const end = (): void => {
          stop();
          try {
            controller.close();
          } catch {
            // already closed by the client
          }
        };
        const write = (text: string): void => {
          try {
            controller.enqueue(enc.encode(text));
          } catch {
            // the stream closed between the notify and this write
          }
        };
        unsubscribe = await live.subscribe(document.id, (payload) => write(`data: ${payload}\n\n`), end);
        unpresence = await presence.subscribe(document.id, (payload) => {
          const seen = forReader(payload, reader);
          if (seen) write(`event: presence\ndata: ${seen}\n\n`);
        });
        for (const k of watched) unkinds.push(await kinds.subscribe(k, () => write('event: items\ndata: {}\n\n')));
        ping = setInterval(() => write(': ping\n\n'), PING_MS);
        c.req.raw.signal.addEventListener('abort', end);
      },
      cancel: stop,
    });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
  };
  app.get('/api/events', (c) => events(c, c.req.query('file')));
  app.get('/w/:workspace/:doc/api/events', (c) => events(c, `${c.req.param('workspace')}/${c.req.param('doc')}`));

  // A person's own stream: their open pages read again when something of theirs moves; it never says what.
  app.get(PERSON_EVENTS_PATH, (c) => {
    const p = c.get('principal');
    if (!p) throw new HttpError(401, 'sign in to hear your own work move');
    const enc = new TextEncoder();
    let unsubscribe: (() => Promise<void>) | undefined;
    let leave: (() => void) | undefined;
    let ping: ReturnType<typeof setInterval> | undefined;
    let ended = false;
    const stop = (): void => {
      ended = true;
      clearInterval(ping);
      leave?.();
      leave = undefined;
      unsubscribe?.().catch((err: unknown) => ctx.log.debug('live.person.unsubscribe.failed', { error: err }));
      unsubscribe = undefined;
    };
    const stream = new ReadableStream({
      async start(controller) {
        controller.enqueue(enc.encode(': connected\n\nretry: 1000\n\n'));
        const write = (text: string): void => {
          try {
            controller.enqueue(enc.encode(text));
          } catch {
            // the stream closed between the notify and this write
          }
        };
        const end = (): void => {
          stop();
          try {
            controller.close();
          } catch {
            // already closed by the client
          }
        };
        c.req.raw.signal.addEventListener('abort', end);
        unsubscribe = await people.subscribe(p.userId, (payload) => write(personEvent(payload)), end);
        ping = setInterval(() => write(': ping\n\n'), PING_MS);
        leave = await hubPulse(ctx).join(p, (said) => write(`event: hub\ndata: ${JSON.stringify(said)}\n\n`));
        // The page went while the stream was still opening.
        if (ended) stop();
      },
      cancel: stop,
    });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
  });

  // The reader has an item's card up, or looked away: a notice of its run is not sent to whoever watches it.
  app.post(ON_PAGE_PATH, async (c) => {
    const p = c.get('principal');
    if (!p) throw new HttpError(401, 'sign in to say what you have open');
    const said = await body(c, OnPageSchema);
    // Viewing as someone never says they are there.
    if (!p.viewAs) await sayOnPage(ctx.db, p, said);
    return c.body(null, 204);
  });

  const beat = async (c: Context<HubEnv>, file: string | undefined): Promise<Response> => {
    const resolved = await resolveFile(ctx, c, file, guestBeats, { recordGuestOpen: false });
    const input = await body(c, BeatSchema);
    const kind = resolved.guest ? 'guest' : 'member';
    const fields = { documentId: resolved.document.id, session: input.session, reader: kind, ...(resolved.guest ? { guestLink: resolved.guest.id } : { userId: c.get('principal')?.userId ?? null }) };
    if (!sessions.allow(input.session)) {
      ctx.metrics.presenceBeats.add(1, { outcome: 'limited' });
      ctx.log.warn('presence.limited', fields);
      throw new HttpError(429, 'too many presence beats');
    }
    const who = await speaker(ctx, c, resolved);
    const bytes = await publishBeat(ctx.db, channelName(PRESENCE_CHANNEL_PREFIX, resolved.document.id), stamp(input, who));
    if (bytes < 0) {
      ctx.metrics.presenceBeats.add(1, { outcome: 'too_large' });
      ctx.log.warn('presence.too_large', fields);
      throw new HttpError(413, 'presence beat too large');
    }
    ctx.metrics.presenceBeats.add(1, { outcome: 'sent' });
    if (input.event === 'beat') ctx.log.debug('presence.beat', { ...fields, view: input.view ?? null, bytes });
    else {
      ctx.metrics.presence.add(1, { event: input.event, reader: kind });
      ctx.log.info(`presence.${input.event}`, { ...fields, view: input.view ?? null, ...(input.following ? { leader: input.following } : {}), presenting: input.presenting ?? false });
    }
    return c.body(null, 204);
  };
  app.post('/api/presence', (c) => beat(c, c.req.query('file')));
  app.post('/w/:workspace/:doc/api/presence', (c) => beat(c, `${c.req.param('workspace')}/${c.req.param('doc')}`));

  return app;
}

function readerOf(c: Context<HubEnv>, resolved: ResolvedDocument): Reader {
  if (resolved.guest) return { userId: null, guest: true, onlyView: resolved.onlyView };
  return { userId: c.get('principal')?.userId ?? null, guest: false };
}

async function speaker(ctx: AppContext, c: Context<HubEnv>, resolved: ResolvedDocument): Promise<Speaker> {
  const p = c.get('principal');
  if (resolved.guest || !p) return { userId: null, name: 'Guest', named: true, guest: true };
  const { name, named } = await speakerName(ctx.db, p.orgId, p.userId, p.subject);
  return { userId: p.userId, name, named, guest: false };
}

/** Most kinds, and most codes, one page may name to watch. */
const KINDS_WATCHED = 12;

/**
 * The kinds a page draws items of, as ids, kept to those the reader may
 * open: each kind it names and its parts, and every kind of the space each
 * code numbers, since the kinds of a space share its code.
 */
async function kindsToWatch(ctx: AppContext, c: Context<HubEnv>, list: string | undefined, codes: string | undefined): Promise<string[]> {
  const p = c.get('principal');
  if (!p || (!list && !codes)) return [];
  const reach = await reachOf(ctx, p);
  const out = new Set<string>();
  for (const prefix of (list ?? '').split(',').slice(0, KINDS_WATCHED)) {
    const kind = await kindNamed(ctx.dbRead, p.orgId, prefix.trim());
    if (!kind || !reach.roles.has(kind.workspace_id)) continue;
    out.add(kind.id);
    for (const part of kind.definition.parts.slice(0, KINDS_WATCHED)) {
      const k = await kindNamed(ctx.dbRead, p.orgId, part);
      if (k && reach.roles.has(k.workspace_id)) out.add(k.id);
    }
  }
  if (codes) {
    const numbered = await ctx.dbRead.query<{ id: string; workspace_id: string }>(
      'select k.id, k.workspace_id from item_kinds k where k.workspace_id in (select s.workspace_id from key_codes c join key_series s on s.id = c.series_id where c.org_id = $1 and c.code = any($2::text[]))',
      [p.orgId, codes.split(',').slice(0, KINDS_WATCHED)],
    );
    for (const k of numbered) if (reach.roles.has(k.workspace_id)) out.add(k.id);
  }
  return [...out];
}

/** What a person's stream says for one notice on their channel: that their files moved, the pulse's minutes as they are, and anything else only that something of theirs moved. */
export function personEvent(payload: string): string {
  let said: unknown;
  try {
    said = JSON.parse(payload);
  } catch {
    said = undefined;
  }
  if (said && typeof said === 'object' && 'files' in said) return 'event: files\ndata: {}\n\n';
  if (said && typeof said === 'object' && 'badges' in said) return 'event: badges\ndata: {}\n\n';
  const pulse = said && typeof said === 'object' && 'pulse' in said ? (said as { pulse: unknown }).pulse : undefined;
  return pulse ? `event: pulse\ndata: ${JSON.stringify(pulse)}\n\n` : 'event: items\ndata: {}\n\n';
}
