/**
 * A meeting's transcript, read live as the person (VAN-3157 point 8):
 * Today's reader and an agent's read both ask Graph for it through the
 * person's own reads at the gate, and its words are never kept. A
 * transcript is WebVTT; each cue becomes one line, with who spoke and when.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { auditViewRead } from '../auth/view-as.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { signInLink } from '../live/gate.ts';
import { endLive, openLive } from '../live/session.ts';
import { productReads, SignIn } from './read.ts';
import { GRAPH } from './sources/microsoft.ts';

export interface TranscriptLine {
  /** Where in the meeting, as HH:MM:SS. */
  readonly at: string;
  readonly who: string;
  readonly text: string;
}

export interface Transcript {
  readonly lines: readonly TranscriptLine[];
  /** The product's answer was longer than the gate passes on, so the end is missing. */
  readonly cut: boolean;
}

/** A transcript's WebVTT as lines: one per cue, a speaker's run of cues joined into one line. */
export function vttLines(vtt: string): TranscriptLine[] {
  const out: TranscriptLine[] = [];
  for (const cue of vtt.replace(/\r/g, '').split(/\n\n+/)) {
    const rows = cue.split('\n').filter(Boolean);
    const time = rows.findIndex((r) => r.includes('-->'));
    if (time < 0) continue;
    const at = (rows[time]!.split('-->')[0] ?? '').trim().split('.')[0]!;
    const body = rows.slice(time + 1).join(' ');
    const voice = /<v\s+([^>]+)>/.exec(body);
    const text = body.replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    const who = voice?.[1]?.trim() ?? '';
    const last = out.at(-1);
    if (last && last.who === who) out[out.length - 1] = { ...last, text: `${last.text} ${text}` };
    else out.push({ at: at.length === 5 ? `00:${at}` : at, who, text });
  }
  return out;
}

/** A transcript's ref: the meeting and the transcript, as the day hands it out. */
export function refParts(ref: string): { meeting: string; transcript: string } {
  const [meeting, transcript, ...more] = ref.split('/');
  if (!meeting || !transcript || more.length) throw badRequest(`${ref} names no transcript; a transcript is <meeting>/<transcript>, as the day names it`);
  return { meeting, transcript };
}

/** Reads one transcript as the person; refused when their tools cannot read meetings. */
export async function readTranscript(ctx: AppContext, p: Principal, ref: string): Promise<Transcript> {
  const { meeting, transcript } = refParts(ref);
  const opened = await openLive(ctx, { orgId: p.orgId, userId: p.userId, conversationId: p.conversation });
  if (!opened) throw new HttpError(409, 'no tools of yours read meetings: an admin switches on a personal template with Microsoft 365 tools in Sprout\'s tools');
  if ('failed' in opened) throw new HttpError(503, `your tools could not be reached: ${opened.failed}`);
  const live = opened.open;
  const log = ctx.log.child({ task: 'day.transcript', userId: p.userId });
  try {
    const call = productReads(ctx, p, live, 'transcript')(GRAPH);
    if (!call) throw new HttpError(409, 'no tools of yours read meetings');
    const got = await call(`/v1.0/me/onlineMeetings/${encodeURIComponent(meeting)}/transcripts/${encodeURIComponent(transcript)}/content`, { $format: 'text/vtt' });
    if (got.status === 404) throw new HttpError(404, 'that transcript is gone from Teams');
    if (got.status >= 300) throw new HttpError(502, `Teams answered ${got.status}`);
    const lines = vttLines(typeof got.body === 'string' ? got.body : '');
    log.info('day.transcript.read', { lines: lines.length, cut: got.said.truncated === true, ...(p.viewAs ? { viewAsBy: p.viewAs.by } : {}) });
    await auditViewRead(ctx.db, p, 'transcript.read_as');
    return { lines, cut: got.said.truncated === true };
  } catch (err) {
    if (err instanceof SignIn) {
      const link = signInLink(ctx, live.person);
      throw forbidden(`sign in for your tools once first${link ? `: ${link}` : ''}`);
    }
    throw err;
  } finally {
    await endLive(ctx, p.orgId, live.id);
  }
}

/** A transcript as a file a person keeps: the meeting's name, then one paragraph per turn, with when and who. */
export const transcriptFile = (t: Transcript, title: string): string =>
  [title, '', ...t.lines.flatMap((l) => [`${l.at}  ${l.who || 'Someone'}`, l.text, '']), ...(t.cut ? ['The transcript was cut short: it is longer than the gate passes on. Open it in Teams for the rest.', ''] : [])].join('\n');

/** A file name for a meeting's transcript: its title with the characters a file system refuses taken out. */
export function transcriptName(title: string): string {
  const base = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${base || 'Meeting'} transcript.txt`;
}

/** A transcript as Markdown, one line per turn. */
export const transcriptText = (t: Transcript): string => [...t.lines.map((l) => `- ${l.at} **${l.who || 'Someone'}**: ${l.text}`), ...(t.cut ? ['', 'The transcript was cut short: it is longer than the gate passes on. Open it in Teams for the rest.'] : [])].join('\n');
