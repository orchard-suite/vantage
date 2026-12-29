/**
 * A walk: one task done in the running app, written as the steps a person
 * takes. The same steps make a guide's film and its still, and prove the
 * task can be done: a step whose thing is not on the screen stops the walk
 * and names itself. A thing is named as a person sees it, by what it is
 * and what it says, so a walk breaks when the screen changed for people
 * and holds when only its markup did.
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
  /** Presses a key: Escape, Enter, or a combination such as ControlOrMeta+Enter. */
  z.object({ key: z.string() }).strict(),
  /** Waits until a thing is on the screen, for as many seconds as given. */
  z.object({ see: Thing, within: z.number().positive().max(120).optional() }).strict(),
  /** Moves the hand to a thing, and scrolls to it, without pressing it. */
  z.object({ show: Thing }).strict(),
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

const Size = z.object({ width: z.number().int().min(320).max(1920), height: z.number().int().min(480).max(1200) }).strict();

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

const Picture = z
  .object({
    /** `pictures/<name>.webp`, as a page shows it. */
    name: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'a name is lowercase words joined by dashes'),
    at: z.string().startsWith('/'),
    size: Size.optional(),
    of: Kept.optional(),
    /** Room left around what it keeps, in CSS pixels. */
    pad: z.number().int().min(0).max(60).default(0),
    steps: z.array(DoStep).default([]),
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
  readonly hide: readonly string[];
  readonly steps: readonly DoStep[];
}

export function readPictures(yaml: string, name: string): Picture[] {
  const { size, of, hide, pictures } = read(PictureList, yaml, name);
  return pictures.map((p) => ({ name: p.name, at: p.at, size: p.size ?? size, steps: p.steps, pad: p.pad, hide, ...(p.of ?? of ? { of: p.of ?? of! } : {}) }));
}

export const readWalk = (yaml: string, name: string): Walk => read(Walk, yaml, name);

function read<T extends z.ZodType>(shape: T, yaml: string, name: string): z.output<T> {
  const got = shape.safeParse(parse(yaml));
  if (got.success) return got.data;
  throw new Error(`${name}: ${got.error.issues.map((i) => `${i.path.join('.') || 'the file'}: ${i.message}`).join('; ')}`);
}

const said = (t: Target): string => `${t.by === 'role' ? `${t.role} "${t.name}"` : t.by === 'text' ? `"${t.text}"` : t.css}${t.in ? ` in ${said(t.in)}` : ''}`;
/** A step in words, for what a walk that stopped says. */
export function stepWords(s: Step): string {
  if ('press' in s) return `press ${said(s.press)}`;
  if ('type' in s) return `type into ${said(s.into)}`;
  if ('key' in s) return `press the key ${s.key}`;
  if ('see' in s) return `see ${said(s.see)}`;
  if ('show' in s) return `find ${said(s.show)}`;
  if ('select' in s) return `select ${said(s.select)}`;
  if ('open' in s) return `open ${s.open}`;
  return 'hold' in s ? 'hold the picture' : 'start' in s ? 'start the film' : 'take the still';
}
