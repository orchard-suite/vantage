/**
 * What a `vantage-hub` connector reads of the requests that cross between
 * two hubs (VAN-3213): a space whose work answers requests filed on
 * another hub. On the hub that builds, its intake: the requests there,
 * meant for this space, that no item here answers yet, each with its text
 * as that hub writes it, so a job here can write the work. On the hub
 * that asked, its answers: the items there that came from its requests,
 * so the hub here can name that work as each request's proof.
 */
import { z } from 'zod';

/** The most requests one read takes in: the rest wait for the next read. */
export const INTAKE_MAX = 100;
/** The most of a request's text one read keeps: its front matter and body, cut at this many characters. */
export const INTAKE_TEXT_MAX = 12_000;
/** The most items one read reports as answers. */
export const ANSWERS_MAX = 1_000;

export const IntakeSchema = z
  .object({
    key: z.string().min(1).max(200).describe("The request's key on the other hub, such as OPS-12"),
    title: z.string().min(1).max(500),
    url: z.string().url().describe('Its page on the other hub'),
    state: z.string().min(1).max(100).describe('Where it stands there'),
    asker: z.string().min(1).max(320).optional().describe('Who asked for it there'),
    text: z.string().max(INTAKE_TEXT_MAX).describe('Its text as that hub reads it: front matter and body'),
  })
  .strict();

export const AnswerSchema = z
  .object({
    key: z.string().min(1).max(200).describe("The item's key on the other hub"),
    title: z.string().min(1).max(500),
    url: z.string().url(),
    class: z.enum(['not-started', 'in-progress', 'done', 'parked']),
    requests: z.array(z.string().min(1).max(200)).min(1).max(50).describe('The keys of the requests here it came from: its ref, and each request it links came-from'),
  })
  .strict();

export type Intake = z.output<typeof IntakeSchema>;
export type Answer = z.output<typeof AnswerSchema>;
