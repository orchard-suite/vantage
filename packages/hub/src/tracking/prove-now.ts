/**
 * A line of Done when is proven by doing (VAN-3131): its builder makes the
 * thing happen and says what it then sees. A line only a stretch of real
 * days can meet leaves the item open with nothing to do, so one that says
 * it plainly is refused as it is written. The words it knows are few and
 * sure; what a line means is read by the writing model (writing/prove-judge.ts).
 */
import { badRequest } from '../http.ts';
import { criteriaChecks, personLine } from './criteria.ts';

/** An amount of days a line can wait out. */
const SPAN = String.raw`(?:an?|one|two|three|four|five|six|seven|ten|thirty|several|a few|\d+)(?: (?:full|whole|straight|normal|working|calendar|more))? (?:day|night|week|month)s?`;
/** What follows a span waited out: the line's end, or how the days went. `a day or a week` is a choice of view, and `for a day shows as missing` is a thing the product keeps for each day. */
const END = String.raw`(?=\s*(?:$|[.,;)]|(?:of|on|in|at|with|that|and|after|before|while)\b))`;

const WAITS: readonly RegExp[] = [
  // For a week of real use; a week of normal traffic.
  new RegExp(String.raw`\b${SPAN} of (?:real|live|normal|ordinary|everyday|day-to-day|actual|production|running|use|traffic)\b`, 'i'),
  // Three nights in a row.
  /\b(?:\w+) (?:days|nights|weeks|months) (?:in a row|running|straight)\b|\bconsecutive (?:days|nights|weeks|months)\b/i,
  // Stays under 5 over a week; shows none across a week; nothing reads it for 30 days; passes for a week.
  new RegExp(String.raw`\b(?:stays?|holds?|remains?|falls?|drops?|under|below|above|near|no|none|nothing|never|without|passes|runs|zero)\b[^.;]*\b(?:over|for|across|through|during) ${SPAN}${END}`, 'i'),
  // A week after release; a week after, the cost is measured.
  new RegExp(String.raw`^(?:\((?:live|picture)\) )?${SPAN} (?:after|later|from now|on)\b`, 'i'),
  new RegExp(String.raw`\b${SPAN} after (?:the |its |this |it )?(?:releases?|ships|ship|shipped|launch|landing|lands|deploy\w*|goes live|go-live|is live|rollout)\b`, 'i'),
  // In its first week live.
  new RegExp(String.raw`\b(?:in|over|during|for|after) (?:its|the) (?:first|next|following) (?:\w+ )?(?:day|night|week|month)s?\b`, 'i'),
];

/** Whether a line, with the checks under it, plainly waits on days to pass. */
export const waitsOnDays = (whole: string): boolean => whole.split('\n').some((l) => WAITS.some((re) => re.test(l)));

/** The lines a new body adds or changes, each with the checks under it. */
export function addedLines(before: string, next: string): { readonly text: string; readonly whole: string }[] {
  const had = new Set(criteriaChecks(before).map((c) => c.whole));
  return criteriaChecks(next).filter((c) => !had.has(c.whole));
}

/** The ways a builder proves a line now, as a writer is told them. */
export const PROVE_WAYS =
  'Say what the builder does and what it then sees, one of four ways: do it (make the event, run the job by hand); replay it (run what already happened through the change); repeat it (as many times as makes you sure, now); look back (read what already happened, "the last 30 days show"). Time the product itself waits is proven with its clock moved on. A number to keep an eye on after release is never a line: put it on the watch list (guide#the-watch-list)';

/** Refuses a body that adds a line proven by a person's tick, or, with `waits`, one that plainly waits for days to pass. */
export function refuseLines(key: string, before: string, next: string, waits: boolean): void {
  const added = addedLines(before, next);
  const had = new Set(criteriaChecks(before).map((c) => c.text));
  const person = added.find((l) => personLine(l.text) && !had.has(l.text))?.text;
  if (person) throw badRequest(`${key}: a Done when line is met by proof, never by a person's tick (VAN-3138); "${person}" is refused. Where a person must decide or tell you a fact, ask them a question on the item (ask); where a person must do a step, hand it to them as a step on the item (task): a card on the item with no item of its own; where a run in another system must be approved, link the item waits-on run:<catalog>#<id> (guide#waiting-on-a-run); where a proposed record must be ruled, link the item waits-on the record (guide#waiting-on-a-record); where a person must judge the work, the space's check level says so (guide#who-does-each-step)`);
  const waited = waits ? added.find((l) => waitsOnDays(l.whole))?.text : undefined;
  if (waited) throw badRequest(`${key}: a Done when line is proven by doing, never by waiting for days to pass (VAN-3131); "${waited}" is refused. ${PROVE_WAYS} (guide#prove-it-now)`);
}
