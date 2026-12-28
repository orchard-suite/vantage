/**
 * A person's comments as text (VAN-5068, VAN-5002): the message Send hands
 * Sprout, and the sent batch at `comments/<batch>`, where Sprout writes what
 * came of each comment with the patch verb it already holds. Only the lines
 * `Comment <n> result:` and `Comment <n> answer:` change; every other line
 * is the batch as it was sent. `comments` alone lists the person's batches
 * and the pages that hold comments not sent.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { ChangeResult } from '../text/change.ts';
import { sha256 } from '../crypto.ts';
import { badRequest, notFound } from '../http.ts';
import { serializeQuote } from '../sprout/quotes.ts';
import { COMMENTS_ROOT, RESULTS, anchorLabel, type Result, type SentBatch, type SentComment } from './contract.ts';
import { batchesOf, batchOf, draftPages, setResults } from './store.ts';

/** The name a comment's picture takes in the conversation: which comment, and which of its pictures. */
export const pictureName = (n: number, m: number, id: string): string => `comment-${n}-picture-${m}${id.slice(id.lastIndexOf('.'))}`;

const pictureNames = (c: SentComment): string => c.pictures.map((p, i) => pictureName(c.n, i + 1, p.id)).join(', ');

/** One comment as a line of the message: a passage is a quote link with its comment, the chat's own card; a box, a line, or a slide part says where. */
function messageLine(b: SentBatch, c: SentComment): string {
  const a = c.anchor;
  const pictures = c.pictures.length ? `\n   Pictures: ${pictureNames(c)}` : '';
  if (a.kind === 'passage') {
    const quote = serializeQuote({ version: 1, page: b.page, title: b.title, ...(c.address ? { address: c.address } : {}), text: a.text, start: a.start, end: a.end, prefix: a.prefix, suffix: a.suffix, ...(c.body ? { comment: c.body } : {}) });
    return `${c.n}. ${quote}${pictures}`;
  }
  const where =
    a.kind === 'box'
      ? `In view \`${a.view}\`, ${a.ids.length === 1 ? 'box' : 'boxes'} ${a.ids.map((id) => `\`${id}\``).join(', ')} (${anchorLabel(a)})`
      : a.kind === 'line'
        ? `In view \`${a.view}\`, line \`${a.id}\`, from ${a.from} to ${a.to}${a.label ? ` ("${a.label}")` : ''}`
        : a.kind === 'picture' || a.kind === 'epic'
          ? anchorLabel(a)
          : `In deck view \`${a.view}\`, slide ${a.slide + 1}, the part at ${pct(a.region.x)} across and ${pct(a.region.y)} down, ${pct(a.region.w)} wide and ${pct(a.region.h)} high${a.words ? `, which reads "${a.words}"` : ''}`;
  return `${c.n}. ${where}${c.address ? ` of \`${c.address}\`` : ''}:\n   ${c.body.split('\n').join('\n   ')}${pictures}`;
}

const pct = (f: number): string => `${Math.round(f * 100)}%`;

/** The one message Send puts in the conversation: every comment on the page, numbered, with where its result is kept. */
export function batchMessage(b: SentBatch): string {
  const n = b.comments.length;
  const head = `${n === 1 ? 'A comment' : `${n} comments`} on [${b.title.replace(/[[\]]/g, '')}](${b.page})${b.comments[0]?.address ? ` (\`${b.comments[0].address}\`)` : ''}.`;
  return [head, ...(b.note ? ['', b.note] : []), '', ...b.comments.map((c) => messageLine(b, c)), '', `Each comment's result is kept at \`${COMMENTS_ROOT}/${b.id}\`: open until it is set to changed, answered, or needs-you, with an answer that says what changed, why nothing did, or what is asked.`].join('\n');
}

function partLine(c: SentComment): string {
  const a = c.anchor;
  if (a.kind === 'passage') return `Part: the words "${a.text.replace(/\s+/g, ' ')}"`;
  if (a.kind === 'box') return `Part: view ${a.view}, ${a.ids.join(', ')} (${anchorLabel(a)})`;
  if (a.kind === 'line') return `Part: view ${a.view}, line ${a.id} from ${a.from} to ${a.to}${a.label ? `, "${a.label}"` : ''}`;
  if (a.kind === 'picture' || a.kind === 'epic') return `Part: ${anchorLabel(a)}`;
  return `Part: view ${a.view}, slide ${a.slide + 1}, region ${pct(a.region.x)} ${pct(a.region.y)} ${pct(a.region.w)} ${pct(a.region.h)}${a.words ? `, "${a.words}"` : ''}`;
}

/** A sent batch as text: everything as it was sent, then each comment's result and answer lines, the only lines a write changes. */
export function batchText(b: SentBatch): string {
  const lines = [`# Comments on ${b.title}`, '', `Page: ${b.page}`, ...(b.comments[0]?.address ? [`Thing: ${b.comments[0].address}`] : []), `Sent: ${b.sentAt}`, ...(b.conversationId ? [`Conversation: ${b.conversationId}`] : []), ...(b.note ? [`Note: ${b.note.replace(/\n/g, ' ')}`] : [])];
  for (const c of b.comments) {
    lines.push('', `## Comment ${c.n}`, '', partLine(c), `Comment: ${c.body.replace(/\n/g, ' ')}`, ...(c.pictures.length ? [`Pictures: ${pictureNames(c)}`] : []), '', `Comment ${c.n} result: ${c.result}`, `Comment ${c.n} answer: ${(c.answer ?? '').replace(/\n/g, ' ')}`);
  }
  return `${lines.join('\n')}\n`;
}

const RESULT_LINE = /^Comment (\d+) result: ?(.*)$/;
const ANSWER_LINE = /^Comment (\d+) answer: ?(.*)$/;
/** The text with every result and answer line emptied, so two texts compare on everything else. */
const fixed = (text: string): string =>
  text
    .split('\n')
    .map((l) => l.trimEnd().replace(RESULT_LINE, 'Comment $1 result:').replace(ANSWER_LINE, 'Comment $1 answer:'))
    .join('\n')
    .trim();

/** What a written text sets on each comment: refused when it changes any line but an result or an answer, or names an result there is not. */
export function writtenResults(b: SentBatch, text: string): { readonly n: number; readonly result: Result; readonly answer: string | undefined }[] {
  if (fixed(text) !== fixed(batchText(b))) throw badRequest(`only the lines "Comment <n> result:" and "Comment <n> answer:" change in ${COMMENTS_ROOT}/${b.id}; the rest is the batch as it was sent`);
  const set = new Map<number, { result?: string; answer?: string }>();
  for (const l of text.split('\n')) {
    const o = RESULT_LINE.exec(l.trimEnd());
    const a = ANSWER_LINE.exec(l.trimEnd());
    if (o) set.set(Number(o[1]), { ...set.get(Number(o[1])), result: o[2]!.trim() });
    if (a) set.set(Number(a[1]), { ...set.get(Number(a[1])), answer: a[2]!.trim() });
  }
  const out: { n: number; result: Result; answer: string | undefined }[] = [];
  for (const c of b.comments) {
    const s = set.get(c.n);
    const result = s?.result ?? c.result;
    if (!(RESULTS as readonly string[]).includes(result)) throw badRequest(`comment ${c.n}'s result is one of ${RESULTS.join(', ')}`);
    const answer = s?.answer ?? c.answer;
    if (result !== c.result || (answer ?? '') !== (c.answer ?? '')) out.push({ n: c.n, result: result as Result, answer: answer || undefined });
  }
  return out;
}

/** `comments`, or `comments/<batch>`: the person's own, and nobody else's. */
export async function commentsThing(ctx: AppContext, p: Principal, rest: string | undefined): Promise<{ address: string; version: string; text: string }> {
  if (rest) {
    const b = await batchOf(ctx.db, p.userId, rest);
    if (!b) throw notFound(`comment batch ${rest}`);
    const text = batchText(b);
    return { address: `${COMMENTS_ROOT}/${b.id}`, version: (await sha256(text)).slice(0, 16), text };
  }
  const [batches, pages] = await Promise.all([batchesOf(ctx.db, p.userId, 20), draftPages(ctx.db, p.userId)]);
  const lines = ['# Your comments', '', 'Sent batches, newest first; `comments/<batch>` reads one and takes each comment\'s result.', ''];
  lines.push(...(batches.length ? batches.map((b) => `- ${COMMENTS_ROOT}/${b.id}  ${b.title} (${b.page}), sent ${b.sentAt}, ${b.open} of ${b.count} open`) : ['- none']));
  lines.push('', 'Pages holding comments not sent:', '', ...(pages.length ? pages.map((g) => `- ${g.title} (${g.page}): ${g.count}`) : ['- none']));
  const text = `${lines.join('\n')}\n`;
  return { address: COMMENTS_ROOT, version: (await sha256(text)).slice(0, 16), text };
}

export async function writeComments(ctx: AppContext, p: Principal, rest: string | undefined, text: string): Promise<ChangeResult> {
  if (!rest) throw badRequest(`${COMMENTS_ROOT} is read only; a batch's results are written at ${COMMENTS_ROOT}/<batch>`);
  const b = await batchOf(ctx.db, p.userId, rest);
  if (!b) throw notFound(`comment batch ${rest}`);
  const results = writtenResults(b, text);
  await setResults(ctx.db, p.userId, b.id, results);
  const address = `${COMMENTS_ROOT}/${b.id}`;
  if (!results.length) return { address, status: 'unchanged', version: '', message: `${address} already says that` };
  const { version } = await commentsThing(ctx, p, rest);
  return { address, status: 'saved', version, message: `saved ${address}: ${results.map((o) => `comment ${o.n} ${o.result}`).join(', ')}; the person sees it on the page` };
}
