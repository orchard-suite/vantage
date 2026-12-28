/** What a card's answers may hold (VAN-5096), checked where they are saved. The browser draws from fields.ts and never loads this. */
import { z } from 'zod';
import { DAYS, PEOPLE_MAX, PLACES, TEXT_MAX } from './fields.ts';

export const PersonSchema = z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().max(200).optional(), note: z.string().trim().max(80).optional() }).strict();
const WeekSchema = z.partialRecord(z.enum(DAYS), z.enum(PLACES));
const AnswerSchema = z.union([z.boolean(), z.string().max(TEXT_MAX), z.array(PersonSchema).max(PEOPLE_MAX), WeekSchema]);
/** One card's answers: each field by its id. */
export const AnswersSchema = z.record(z.string().regex(/^[a-z][a-z0-9-]{0,39}$/), AnswerSchema);
export type Answers = z.output<typeof AnswersSchema>;
/** Every card's answers, by card: the person's `sprout.cards` preference. */
export const CardsSchema = z.partialRecord(z.enum(['about', 'talk', 'mail', 'work', 'week']), AnswersSchema);
export type Cards = z.output<typeof CardsSchema>;
