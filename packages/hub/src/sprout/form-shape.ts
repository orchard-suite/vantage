/**
 * The card that holds an Orrery action's form in a chat (VAN-5109), as the
 * hub keeps it and the chat draws it: which action, what is filled in, and
 * what came of it. Nothing here reaches past the page, so both sides share it.
 */

/** What goes into a form: the thing it runs on, as `<blueprint>:<key>`, and answers by their input's name. A null empties one. */
export interface FormFill {
  readonly entity?: string | null | undefined;
  readonly inputs: Readonly<Record<string, unknown>>;
}

/** What the form holds as its person sees it, and what keeps it from being sent. */
export interface FormHolds extends FormFill {
  /** The questions not answered yet, by their titles. */
  readonly missing: readonly string[];
  /** What is wrong with an answer, in Orrery's words. */
  readonly wrong: readonly string[];
}

/** The run the person asked for, as its page tells it. */
export interface FormRun {
  readonly kind: 'run';
  readonly run: string;
  readonly state: string;
  /** Its state in a few words: "Waiting for approval". */
  readonly word: string;
  readonly over: boolean;
  /** What it ran on, by name. */
  readonly on: string | null;
}

/** How a form stands once its person is done with it: a run, a run put on the calendar, or thrown away. */
export type FormStand = FormRun | { readonly kind: 'scheduled'; readonly title: string; readonly href: string } | { readonly kind: 'discarded' };

/** What the chat tells the hub of a form: what it holds as the person types, or what came of it. */
export type FormMove = { readonly kind: 'holds'; readonly holds: FormHolds } | FormStand;

/** What a card says when Sprout opens it or adds to it. */
export interface FormCard {
  readonly action: string;
  readonly title: string;
  /** Who or what it is for, in a few words: "Jane Doe". */
  readonly about?: string;
  /** Orrery's pages, whose form the card shows. */
  readonly web: string;
  /** What Sprout put in this time. */
  readonly added: FormFill;
}

/** A form as it is now: what it opens with, and how it stands once it is done. */
export interface FormNow {
  readonly fill: FormFill;
  readonly stand?: FormStand;
}

type Fields = Readonly<Record<string, unknown>>;
const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (o: Fields, k: string): boolean => typeof o[k] === 'string';
const strings = (v: unknown): boolean => Array.isArray(v) && v.every((x) => typeof x === 'string');

/** Whether a value is what goes into a form, whole. */
export const isFormFill = (v: unknown): v is FormFill => isObject(v) && isObject(v['inputs']) && (v['entity'] === undefined || v['entity'] === null || str(v, 'entity'));

/** Whether a value is what a form holds, whole. */
export const isFormHolds = (v: unknown): v is FormHolds => isObject(v) && isFormFill(v) && strings(v.missing) && strings(v.wrong);

/** Whether a value is a card, whole. */
export const isFormCard = (v: unknown): v is FormCard => isObject(v) && str(v, 'action') && str(v, 'title') && (v['about'] === undefined || str(v, 'about')) && str(v, 'web') && isFormFill(v['added']);

/** Whether a value says how a form stands, whole. */
export function isFormStand(v: unknown): v is FormStand {
  if (!isObject(v)) return false;
  if (v['kind'] === 'run') return str(v, 'run') && str(v, 'state') && str(v, 'word') && typeof v['over'] === 'boolean' && (v['on'] === null || str(v, 'on'));
  return v['kind'] === 'discarded' || (v['kind'] === 'scheduled' && str(v, 'title') && /^https?:\/\//.test(String(v['href'])));
}
