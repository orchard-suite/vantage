/**
 * What a progress line is: one short, plain line an agent writes while it
 * works ("I'm reading the record"), never an answer. The chat folds a
 * reply away only when it is one and work came after it, so every reply
 * with substance stays in view (VAN-5042 point 20); Sprout's evals count a
 * tool called after any other reply as work done after answering.
 */

/** The longest a progress line runs: one sentence or two. */
export const PROGRESS_MAX = 200;

/** Whether a reply is only a progress line: one line, short, with no markdown structure. */
export function isProgressLine(text: string): boolean {
  const t = text.trim();
  return t.length <= PROGRESS_MAX && !t.includes('\n') && !/^(?:#{1,6}\s|```|\||\s*(?:[-*+]|\d+\.)\s)/.test(t);
}
