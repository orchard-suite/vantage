/** What a voice may hold (VAN-5097), checked where it is saved. The browser draws from model.ts and never loads this. */
import { z } from 'zod';
import { PersonSchema } from '../cards/schema.ts';
import { EVERYONE, LEVELS, USES, VOICE_TEXT_MAX } from './model.ts';

const Words = z.string().max(VOICE_TEXT_MAX);
const Id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'a short name in lower case');
const Dial = z.number().int().min(0).max(100);

export const DialsSchema = z.object({ formal: Dial, guarded: Dial, humor: Dial }).strict();
export type Dials = z.output<typeof DialsSchema>;

const GroupSchema = z.object({ id: Id, name: z.string().trim().min(1).max(60), dials: DialsSchema, text: Words.default(''), people: z.array(PersonSchema).max(200).default([]), examples: z.array(z.string().trim().min(1).max(1200)).max(8).default([]) }).strict();
export type Group = z.output<typeof GroupSchema>;

/** A way of writing used only when it is asked for by name, or by the job that names it: a status report's form, for one. */
const StyleSchema = z.object({ id: Id, name: z.string().trim().min(1).max(80), when: z.string().trim().max(200).default(''), text: Words }).strict();
export type Style = z.output<typeof StyleSchema>;

export const PersonVoiceSchema = z
  .object({
    rules: z.array(z.string().trim().min(1).max(200)).max(60).default([]),
    text: Words.default(''),
    groups: z.array(GroupSchema).min(1).max(12),
    titles: z.object({ on: z.boolean(), from: z.enum(LEVELS), group: Id }).strict(),
    use: z.array(z.enum(USES)).max(USES.length),
    learn: z.boolean(),
    styles: z.array(StyleSchema).max(20).default([]),
  })
  .strict()
  .refine((v) => v.groups.some((g) => g.id === EVERYONE), 'the group for everyone else is always there')
  .refine((v) => new Set(v.groups.map((g) => g.id)).size === v.groups.length, 'each group has a name of its own');
export type PersonVoice = z.output<typeof PersonVoiceSchema>;

export const TeamVoiceSchema = z
  .object({ sound: Words.default(''), never: Words.default(''), kinds: z.object({ docs: Words.default(''), blog: Words.default(''), news: Words.default('') }).strict().default({ docs: '', blog: '', news: '' }), styles: z.array(StyleSchema).max(20).default([]) })
  .strict();
export type TeamVoice = z.output<typeof TeamVoiceSchema>;
