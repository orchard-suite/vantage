/**
 * The last time a repeating meeting met (VAN-3157): the sitting before the
 * one a card shows, and where its transcript is. Read live as the reader
 * when they open the card, and kept nowhere.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { auditViewRead } from '../auth/view-as.ts';
import { withTools } from './read.ts';
import { GRAPH, joinOf, stands, transcriptOf, type Event } from './sources/microsoft.ts';
import { utc } from './sources/microsoft-mail.ts';

/** How far back the last sitting is looked for: past a monthly meeting that skipped a week. */
const BACK_MS = 45 * 86_400_000;

export interface LastSitting {
  readonly at: string;
  readonly title: string;
  readonly href?: string;
  /** What the transcript reader opens it by, when Teams kept one. */
  readonly transcriptRef?: string;
}

export async function lastSitting(ctx: AppContext, p: Principal, series: string, before: string): Promise<{ readonly last?: LastSitting }> {
  return withTools(ctx, p, async (tools) => {
    const mine = tools('last-sitting');
    const call = mine.gap ? undefined : mine.reads(GRAPH);
    if (!call) return {};
    const start = Date.parse(before);
    const got = await call('/v1.0/me/calendarView', { startDateTime: new Date(start - BACK_MS).toISOString(), endDateTime: new Date(start).toISOString(), $filter: `seriesMasterId eq '${series.replaceAll("'", "''")}'`, $select: 'id,subject,start,end,isCancelled,isOnlineMeeting,onlineMeetingProvider,onlineMeeting,onlineMeetingUrl,location,bodyPreview,webLink,seriesMasterId', $orderby: 'start/dateTime desc', $top: '20' });
    if (got.status >= 300) return {};
    const e = ((got.body as { value?: readonly Event[] }).value ?? [])
      .filter((x) => stands(x) && x.seriesMasterId === series && Date.parse(utc(x.start!.dateTime)) < start)
      .sort((a, b) => Date.parse(utc(b.start!.dateTime)) - Date.parse(utc(a.start!.dateTime)))[0];
    if (!e) return {};
    await auditViewRead(ctx.db, p, 'meeting.read_as');
    const at = utc(e.start!.dateTime);
    const join = joinOf(e);
    const t = join?.joins === 'teams' ? await transcriptOf(call, join.join, at, utc(e.end!.dateTime), Date.now()).catch(() => undefined) : undefined;
    return { last: { at, title: e.subject || '(no title)', ...(e.webLink ? { href: e.webLink } : {}), ...(t?.ref ? { transcriptRef: t.ref } : {}) } };
  });
}
