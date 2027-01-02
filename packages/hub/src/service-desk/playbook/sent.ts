/** What the hub takes when someone writes a Playbook (VAN-3223), by a press, a call, or as text. */
import { z } from 'zod';
import type { Told } from './news.ts';
import { PLAY_MAX, STEP_KINDS } from './plays.ts';
import { NEWS_MAX } from './words.ts';

/** What the team reads of a change, each line of it whole. */
export const TELL = { new: z.string().trim().min(1).max(NEWS_MAX.line).optional(), why: z.string().trim().max(NEWS_MAX.why).optional() };
/** The line as it is kept: one line, with no full stop. */
export const toldBy = (b: { readonly new?: string | undefined; readonly why?: string | undefined }): Told | undefined => (b.new ? { line: b.new.replace(/\s+/g, ' ').replace(/\.$/, ''), why: b.why?.replace(/\.$/, '') } : undefined);

/** One answer as it is sent. */
export const AnswerBody = z.object({ pick: z.array(z.string().min(1).max(40)).min(1).max(20), with: z.record(z.string().max(40), z.string().max(2000)).default({}) }).strict();
export const DecideBody = AnswerBody.extend(TELL).strict();

const line = (max: number) => z.string().trim().min(1).max(max);
const [firstKind, ...moreKinds] = STEP_KINDS.map((k) => k.id);
const StepBody = z.object({ id: z.string().max(64).default(''), kind: z.enum([firstKind!, ...moreKinds]).default('do'), text: line(PLAY_MAX.text), link: line(PLAY_MAX.link).optional(), opens: line(PLAY_MAX.line).optional(), who: line(PLAY_MAX.line).optional(), phone: z.string().trim().max(40).regex(/^[+\d][\d\s().-]{2,}$/, 'a phone number holds digits, spaces, and dashes').optional(), when: line(20).optional() }).strict();
/** One list of steps as it is sent. */
export const PlayWords = z.object({ title: line(PLAY_MAX.title), types: z.array(z.string().min(1).max(64)).max(20).default([]), steps: z.array(StepBody).min(1, 'write at least one step').max(PLAY_MAX.steps) }).strict();
export const PlaySent = PlayWords.extend(TELL).strict();
