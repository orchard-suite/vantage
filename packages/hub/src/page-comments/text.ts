/**
 * A person's comments as text (VAN-5068, VAN-5002): the message Send hands
 * Sprout, and the sent batch at `comments/<batch>`, where Sprout writes what
 * came of each comment with the patch verb it already holds. Only the lines
 * `Comment <n> result:`, `Comment <n> answer:`, and `Comment <n> work:`
 * change; every other line is the batch as it was sent. A work line names
 * what must be built for the comment: the hub files and starts it when the
 * comment ordered it, and offers it when the comment only asked (work.ts).
 * `comments` alone lists the person's batches and the pages that hold
 * comments not sent.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { ChangeResult } from '../text/change.ts';
import { sha256 } from '../crypto.ts';
import { badRequest, notFound } from '../http.ts';
import { serializeQuote } from '../sprout/quotes.ts';
import { COMMENTS_ROOT, RESULTS, anchorLabel, slidePartName, type PartAnchor, type Region, type Result, type SentBatch, type SentComment, type SlideAnchor } from './contract.ts';
import { batchesOf, batchOf, draftPages, setResults } from './store.ts';
import { WORK_SHAPE, doWork, readWork, workText, withWork, type Work } from './work.ts';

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
          : `In deck view \`${a.view}\`, ${slideWhere(a)}`;
  return `${c.n}. ${where}${c.address ? ` of \`${c.address}\`` : ''}:\n   ${c.body.split('\n').join('\n   ')}${pictures}`;
}

const pct = (f: number): string => `${Math.round(f * 100)}%`;
const place = (r: Region): string => `${pct(r.x)} across, ${pct(r.y)} down, ${pct(r.w)} wide, ${pct(r.h)} high`;

/** Where on a slide, and what is there: each part by its name and place, and the words drawn in it. */
function slideWhere(a: SlideAnchor): string {
  const slide = `slide ${a.slide + 1}${a.title ? ` ("${a.title}")` : ''}${a.id ? `, id \`${a.id}\`` : ''}`;
  if (a.whole) return `${slide}, the whole slide`;
  const parts = a.parts?.length ? `${a.parts.length === 1 ? 'the part' : 'the parts'} ${a.parts.map((x) => `"${x.name}" (${place(x.region)})`).join(', ')}` : `the area ${place(a.region)}`;
  return `${slide}, ${parts}${a.words ? `, which reads "${a.words}"` : ''}`;
}

/** What Sprout does with a batch: the last lines of its message, for Sprout alone. The chat reads the batch's id from the first of them (contract.ts `commentsIn`). */
const howTo = (id: string): string =>
  [
    `Each comment's result is kept at \`${COMMENTS_ROOT}/${id}\`: read it, then write its result, answer, and work lines with vantage_patch (guide#answering-comments).`,
    '- "Do this" or "change it to" is your word to do it. Make a small change yourself, and set its result to changed. For what must be built, write its work line and set its result to start: the hub files the work and starts it.',
    '- A question gets its answer, and the result answered. If your answer needs something built, write its work line and set its result to needs-you: the person sees a Start button.',
    '- Never file or start an item for a comment any other way, and never ask whether to do what a comment ordered.',
    `- In your reply, name a comment only as a link with its number, such as [2](${COMMENTS_ROOT}/${id}#2). The person sees each comment, its answer, and its work beside it, so say in a line or two what they would not see there.`,
  ].join('\n');

/** The one message Send puts in the conversation: every comment on the page, numbered, with where its result is kept and what to do with it. */
export function batchMessage(b: SentBatch): string {
  const n = b.comments.length;
  const head = `${n === 1 ? 'A comment' : `${n} comments`} on [${b.title.replace(/[[\]]/g, '')}](${b.page})${b.comments[0]?.address ? ` (\`${b.comments[0].address}\`)` : ''}.`;
  return [head, ...(b.note ? ['', b.note] : []), '', ...b.comments.map((c) => messageLine(b, c)), '', howTo(b.id)].join('\n');
}

function partLine(a: PartAnchor): string {
  if (a.kind === 'passage') return `Part: the words "${a.text.replace(/\s+/g, ' ')}"`;
  if (a.kind === 'box') return `Part: view ${a.view}, ${a.ids.join(', ')} (${anchorLabel(a)})`;
  if (a.kind === 'line') return `Part: view ${a.view}, line ${a.id} from ${a.from} to ${a.to}${a.label ? `, "${a.label}"` : ''}`;
  if (a.kind === 'picture' || a.kind === 'epic') return `Part: ${anchorLabel(a)}`;
  return `Part: view ${a.view}, ${slideWhere(a).replace(/\s+/g, ' ')}`;
}

/** A sent batch as text: everything as it was sent, then each comment's result, answer, and work lines, the only lines a write changes. */
export function batchText(b: SentBatch): string {
  const lines = [`# Comments on ${b.title}`, '', `Page: ${b.page}`, ...(b.comments[0]?.address ? [`Thing: ${b.comments[0].address}`] : []), `Sent: ${b.sentAt}`, ...(b.conversationId ? [`Conversation: ${b.conversationId}`] : []), ...(b.note ? [`Note: ${b.note.replace(/\n/g, ' ')}`] : [])];
  for (const c of b.comments) {
    lines.push('', `## Comment ${c.n}`, '', partLine(c.anchor), `Comment: ${c.body.replace(/\n/g, ' ')}`, ...(c.pictures.length ? [`Pictures: ${pictureNames(c)}`] : []), '', `Comment ${c.n} result: ${c.result}`, `Comment ${c.n} answer: ${(c.answer ?? '').replace(/\n/g, ' ')}`, `Comment ${c.n} work: ${workText(c)}`);
  }
  return `${lines.join('\n')}\n`;
}

const LINE = /^Comment (\d+) (result|answer|work): ?(.*)$/;
/** The text with every line a write may change emptied, so two texts compare on everything else. */
const fixed = (text: string): string =>
  text
    .split('\n')
    .map((l) => l.trimEnd().replace(LINE, 'Comment $1 $2:'))
    .join('\n')
    .trim();

/** What a write sets on one comment. */
export interface Written {
  readonly n: number;
  readonly result: Result;
  readonly answer: string | undefined;
  /** Work to file now, and whether the comment ordered it, so it starts, or only asked, so it is offered. */
  readonly work?: { readonly items: readonly Work[]; readonly ordered: boolean };
}

/** The result a write names to have the hub file a comment's work and start it. */
const START = 'start';

/** What a written text sets on each comment: refused when it changes any other line, names a result there is not, or sets by hand what the comment's work says. */
export function writtenResults(b: SentBatch, text: string): Written[] {
  if (fixed(text) !== fixed(batchText(b))) throw badRequest(`only the lines "Comment <n> result:", "Comment <n> answer:", and "Comment <n> work:" change in ${COMMENTS_ROOT}/${b.id}; the rest is the batch as it was sent`);
  const set = new Map<string, string>();
  for (const l of text.split('\n')) {
    const m = LINE.exec(l.trimEnd());
    if (m) set.set(`${m[1]} ${m[2]}`, m[3]!.trim());
  }
  const out: Written[] = [];
  for (const c of b.comments) {
    const said = (what: string): string | undefined => set.get(`${c.n} ${what}`);
    const result = said('result') ?? c.result;
    const answer = said('answer') ?? c.answer;
    const line = said('work') ?? '';
    const items = line === workText(c) ? [] : readWork(c, line);
    const tied = c.work !== undefined && !c.work.offered;
    if (result === START || (items.length && result === 'needs-you')) {
      if (!items.length) throw badRequest(`comment ${c.n} says start and names no work: write its work line too. ${WORK_SHAPE}`);
      if (tied && result !== START) throw badRequest(`comment ${c.n} has work under way; set its result to start to add more to it`);
      out.push({ n: c.n, result: result === START ? 'open' : 'needs-you', answer: answer || undefined, work: { items, ordered: result === START } });
      continue;
    }
    if (items.length) throw badRequest(`comment ${c.n} names work to build: set its result to start when the comment ordered it, or to needs-you when it only asked`);
    if (!(RESULTS as readonly string[]).includes(result)) throw badRequest(`comment ${c.n}'s result is one of ${[...RESULTS, START].join(', ')}`);
    if (tied && result !== c.result) throw badRequest(`comment ${c.n}'s result comes from its work, and moves by itself as that ships; change its answer alone`);
    if (result !== c.result || (answer ?? '') !== (c.answer ?? '')) out.push({ n: c.n, result: result as Result, answer: answer || undefined });
  }
  return out;
}

/** `comments`, or `comments/<batch>`: the person's own, and nobody else's. */
export async function commentsThing(ctx: AppContext, p: Principal, rest: string | undefined): Promise<{ address: string; version: string; text: string }> {
  if (rest) {
    const held = await batchOf(ctx.db, p.userId, rest);
    if (!held) throw notFound(`comment batch ${rest}`);
    const b = (await withWork(ctx, p, [held]))[0]!;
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
  const held = await batchOf(ctx.db, p.userId, rest);
  if (!held) throw notFound(`comment batch ${rest}`);
  const b = (await withWork(ctx, p, [held]))[0]!;
  const results = writtenResults(b, text);
  const address = `${COMMENTS_ROOT}/${b.id}`;
  if (!results.length) return { address, status: 'unchanged', version: '', message: `${address} already says that` };
  // The work is filed before its comment says so: a refusal leaves the comment as it was.
  const did = new Map<number, string>();
  for (const r of results) if (r.work) did.set(r.n, await doWork(ctx, p, b, b.comments.find((c) => c.n === r.n)!, r.work.items, r.work.ordered));
  await setResults(ctx.db, p.userId, b.id, results);
  const { version } = await commentsThing(ctx, p, rest);
  return { address, status: 'saved', version, message: `saved ${address}: ${results.map((o) => `comment ${o.n} ${did.get(o.n) ?? o.result}`).join('; ')}; the person sees it on the page and in this conversation` };
}
