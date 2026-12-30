/**
 * A walk: one task done in the running app, written as the steps a person
 * takes. The same steps make a guide's film and its still, and prove the
 * task can be done: a step whose thing is not on the screen stops the walk
 * and names itself. A thing is named as a person sees it, by what it is
 * and what it says, so a walk breaks when the screen changed for people
 * and holds when only its markup did. The same steps make a guide's
 * pictures, and its practices, which a reader does on a copy of the screen.
 */
import { parse } from 'yaml';
import { z } from 'zod';

/** A walk is `<film>.walk.yaml`, in the `walks` folder beside the guide. */
export const WALK_SUFFIX = '.walk.yaml';

/** A thing on the screen: its role and its name, words it shows, or a selector where it has neither. `in` narrows it to one part of the page. */
export type Target =
  | { readonly by: 'role'; readonly role: string; readonly name: string; readonly exact: boolean; readonly in?: Target }
  | { readonly by: 'text'; readonly text: string; readonly exact: boolean; readonly in?: Target }
  | { readonly by: 'css'; readonly css: string; readonly in?: Target };

const NAMED = /^([a-z]+) "((?:[^"\\]|\\.)*?)(\.\.\.)?"$/;
const WITHIN = / in (?=[a-z]+ "|css )/;

/** Reads `button "Filter"`, `text "3 items picked"`, or `css .tray`; words that end in `...` need only begin so, and ` in ` names the part that holds it. */
export function targetOf(s: string): Target {
  const cut = WITHIN.exec(s);
  const own = (cut ? s.slice(0, cut.index) : s).trim();
  const part = cut ? { in: targetOf(s.slice(cut.index + cut[0].length)) } : {};
  if (own.startsWith('css ')) return { by: 'css', css: own.slice(4).trim(), ...part };
  const m = NAMED.exec(own);
  if (!m) throw new Error(`"${s}" names nothing on a screen: write a role and a name (button "Filter"), text "...", or css <selector>`);
  const words = m[2]!.replace(/\\(.)/g, '$1');
  const exact = m[3] === undefined;
  return m[1] === 'text' ? { by: 'text', text: words, exact, ...part } : { by: 'role', role: m[1]!, name: words, exact, ...part };
}

const Thing = z.string().transform((s, c) => {
  try {
    return targetOf(s);
  } catch (e) {
    c.addIssue({ code: 'custom', message: (e as Error).message });
    return z.NEVER;
  }
});

/** What a person does on a page. */
const DO = [
  /** Presses a thing: `holding` a key such as Shift, `at` a spot of it as fractions of its size, and, with `maybe`, only when it is there. */
  z.object({ press: Thing, holding: z.string().optional(), at: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]).optional(), maybe: z.literal(true).optional() }).strict(),
  /** Types into a field, as a person would. */
  z.object({ type: z.string(), into: Thing }).strict(),
  /** Picks a choice of a list that opens, by the words it shows. */
  z.object({ pick: z.string().min(1), from: Thing }).strict(),
  /** Presses a key: Escape, Enter, or a combination such as ControlOrMeta+Enter. */
  z.object({ key: z.string() }).strict(),
  /** Waits until a thing is on the screen, for as many seconds as given. */
  z.object({ see: Thing, within: z.number().positive().max(120).optional() }).strict(),
  /** Moves the hand to a thing, and scrolls to it, without pressing it. */
  z.object({ show: Thing }).strict(),
  /** Takes hold of a thing and moves it onto another. A picture may keep it in the hand, with `drop: false`. */
  z.object({ drag: Thing, to: Thing, drop: z.literal(false).optional() }).strict(),
  /** Selects the words of a thing, as a person drags over them. */
  z.object({ select: Thing }).strict(),
  /** Holds the picture for a reader to look at, in seconds. */
  z.object({ hold: z.number().positive().max(10) }).strict(),
  /** Opens another page. */
  z.object({ open: z.string().startsWith('/') }).strict(),
] as const;
const DoStep = z.union(DO);
export type DoStep = z.output<typeof DoStep>;

const Step = z.union([
  ...DO,
  /** The film starts here: the steps before it only set the page. */
  z.object({ start: z.literal(true) }).strict(),
  /** The still the film shows before it plays; the last picture where none is named. */
  z.object({ still: z.literal(true) }).strict(),
]);
export type Step = z.output<typeof Step>;

const Size = z.object({ width: z.number().int().min(320).max(1920), height: z.number().int().min(480).max(2400) }).strict();

export const Walk = z
  .object({
    /** The page it starts on, by its path. */
    at: z.string().startsWith('/'),
    /** What the task is, for whoever reads the walk. */
    task: z.string().min(1),
    /** The window, in CSS pixels. */
    size: Size.default({ width: 1280, height: 800 }),
    steps: z.array(Step).min(1),
  })
  .strict();
export type Walk = z.output<typeof Walk>;

/** Pictures are listed in `<any name>.pictures.yaml` files in the same folder, as many to a file as reads well. */
export const PICTURES_SUFFIX = '.pictures.yaml';

/** The parts of the page a picture keeps, together; the whole window where it names none. */
const Kept = z.union([Thing.transform((t) => [t]), z.array(Thing).min(1)]);

/** Where a number sits beside what it counts: on its top left corner, or beside or over its first words. */
export const SIDES = ['corner', 'before', 'after', 'above'] as const;
const Mark = z.union([Thing.transform((of) => ({ of, side: 'corner' as const })), ...SIDES.map((side) => z.object({ [side]: Thing }).strict().transform((m) => ({ of: m[side] as Target, side })))]);

const Picture = z
  .object({
    /** `pictures/<name>.webp`, as a page shows it. */
    name: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'a name is lowercase words joined by dashes'),
    at: z.string().startsWith('/'),
    size: Size.optional(),
    of: Kept.optional(),
    /** Room left around what it keeps, in CSS pixels. */
    pad: z.number().int().min(0).max(400).default(0),
    /** Only this much of what it keeps, counted from its top left corner, in CSS pixels. */
    crop: z.object({ x: z.number().int().min(0).default(0), y: z.number().int().min(0).default(0), width: z.number().int().min(40).optional(), height: z.number().int().min(40).optional() }).strict().optional(),
    /** What a step tells its reader to press: each gets a line drawn round it. */
    box: z.array(Thing).default([]),
    /** What the list under the picture explains: each gets its number, in order. */
    marks: z.array(Mark).default([]),
    steps: z.array(DoStep).default([]),
    /** What puts the app back once it is taken. A picture with these changes what the others would show, so it is taken by itself, after them. */
    after: z.array(DoStep).default([]),
    /** Sent with every request of this picture alone, over what the rest is sent with: how it is taken as someone else. */
    headers: z.record(z.string(), z.string()).optional(),
  })
  .strict();

const PictureList = z
  .object({
    size: Size.default({ width: 1120, height: 720 }),
    of: Kept.optional(),
    /** What no picture of the list shows, as selectors: a thing that changes from one time to the next, such as who else is here. */
    hide: z.array(z.string().min(1)).default([]),
    pictures: z.array(Picture).min(1),
  })
  .strict();
/** A picture of one screen, and the steps that get to it. */
export interface Picture {
  readonly name: string;
  readonly at: string;
  readonly size: z.output<typeof Size>;
  readonly of?: readonly Target[];
  readonly pad: number;
  readonly crop?: { readonly x: number; readonly y: number; readonly width?: number | undefined; readonly height?: number | undefined };
  readonly box: readonly Target[];
  readonly marks: readonly { readonly of: Target; readonly side: (typeof SIDES)[number] }[];
  readonly hide: readonly string[];
  readonly steps: readonly DoStep[];
  readonly after: readonly DoStep[];
  readonly headers?: Readonly<Record<string, string>>;
}

export function readPictures(yaml: string, name: string): Picture[] {
  const { size, of, hide, pictures } = read(PictureList, yaml, name);
  return pictures.map((p) => ({ name: p.name, at: p.at, size: p.size ?? size, steps: p.steps, after: p.after, pad: p.pad, box: p.box, marks: p.marks, hide, ...(p.headers ? { headers: p.headers } : {}), ...(p.crop ? { crop: p.crop } : {}), ...(p.of ?? of ? { of: p.of ?? of! } : {}) }));
}

/** Practices are listed in `<any name>.practices.yaml` files in the same folder. */
export const PRACTICES_SUFFIX = '.practices.yaml';

/** A step of a practice: what `walk` steps do, and with `say`, a press or some typing the reader is asked for in those words. A step with none only sets the screen. */
const PracticeStep = z.looseObject({ say: z.string().min(1).optional() }).transform((o, c): { readonly step: DoStep; readonly say?: string } => {
  const { say, ...does } = o;
  const got = DoStep.safeParse(does);
  if (!got.success) c.addIssue({ code: 'custom', message: got.error.issues.map((i) => i.message).join('; ') });
  else if (say && !('press' in got.data || 'type' in got.data || 'pick' in got.data)) c.addIssue({ code: 'custom', message: 'a step that says something is one a reader does: a press, some typing, or a pick' });
  else return { step: got.data, ...(say ? { say } : {}) };
  return z.NEVER;
});

const PracticeShape = z
  .object({
    /** `pictures/practices/<name>.json`, as a page names it. */
    name: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'a name is lowercase words joined by dashes'),
    /** The task, as its reader would ask for it: Make an item. */
    title: z.string().min(1),
    at: z.string().startsWith('/'),
    steps: z.array(PracticeStep).min(1),
    /** Puts back what the steps changed for whoever comes next, such as a dark screen, once the last picture is taken. */
    after: z.array(DoStep).default([]),
    /** What the reader did, once it is done: You made an item. */
    done: z.string().min(1),
    /** Where the reader does it for real, and the words of the button that goes there. */
    yours: z.object({ label: z.string().min(1), href: z.string().startsWith('/') }).strict().optional(),
  })
  .strict()
  .refine((p) => p.steps.some((s) => s.say), 'a practice asks for one press at the least: give a step its `say`');
const PracticeList = z.object({
  hide: z.array(z.string().min(1)).default([]),
  /** Sets the screen before each practice of the list, such as a panel put away. */
  first: z.array(DoStep).default([]),
  practices: z.array(PracticeShape).min(1),
}).strict();
/** One task a reader does on a copy of the screen: a picture of it before each press, and the place of the thing to press. */
export interface Practice {
  readonly name: string;
  readonly title: string;
  readonly at: string;
  readonly steps: readonly { readonly step: DoStep; readonly say?: string }[];
  readonly after: readonly DoStep[];
  readonly done: string;
  readonly yours?: { readonly label: string; readonly href: string } | undefined;
  readonly hide: readonly string[];
}
export function readPractices(yaml: string, name: string): Practice[] {
  const { hide, first, practices } = read(PracticeList, yaml, name);
  return practices.map((p) => ({ ...p, steps: [...first.map((step) => ({ step })), ...p.steps], hide }));
}

export const readWalk = (yaml: string, name: string): Walk => read(Walk, yaml, name);

function read<T extends z.ZodType>(shape: T, yaml: string, name: string): z.output<T> {
  const got = shape.safeParse(parse(yaml));
  if (got.success) return got.data;
  throw new Error(`${name}: ${got.error.issues.map((i) => `${i.path.join('.') || 'the file'}: ${i.message}`).join('; ')}`);
}

/** A thing in words. */
export const said = (t: Target): string => `${t.by === 'role' ? `${t.role} "${t.name}"` : t.by === 'text' ? `"${t.text}"` : t.css}${t.in ? ` in ${said(t.in)}` : ''}`;
/** A step in words, for what a walk that stopped says. */
export function stepWords(s: Step): string {
  if ('press' in s) return `press ${said(s.press)}`;
  if ('type' in s) return `type into ${said(s.into)}`;
  if ('pick' in s) return `pick ${s.pick} from ${said(s.from)}`;
  if ('key' in s) return `press the key ${s.key}`;
  if ('see' in s) return `see ${said(s.see)}`;
  if ('show' in s) return `find ${said(s.show)}`;
  if ('drag' in s) return `drag ${said(s.drag)} onto ${said(s.to)}`;
  if ('select' in s) return `select ${said(s.select)}`;
  if ('open' in s) return `open ${s.open}`;
  return 'hold' in s ? 'hold the picture' : 'start' in s ? 'start the film' : 'take the still';
}
