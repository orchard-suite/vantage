/**
 * An agent as a page draws it (VAN-5010): the person it works for, which AI
 * it is, and where it runs. A person who did it by hand is their plain
 * face; an agent of theirs is that face with the AI's logo on the corner; a
 * background job is the job, by its name. The name an agent signed in with
 * is its label, which other agents read and Settings lists. Pure, so the
 * hub and the page in the browser say the same words.
 */
import type { Who } from './address.ts';

/** The AIs a page knows by a logo, each with its name and the words a client or a model names it by. */
const AIS = {
  claude: { name: 'Claude', words: 'claude|anthropic' },
  openai: { name: 'Codex', words: 'codex|chatgpt|openai|^gpt-|^o[0-9]' },
  gemini: { name: 'Gemini', words: 'gemini' },
  grok: { name: 'Grok', words: 'grok' },
  cursor: { name: 'Cursor', words: 'cursor' },
  copilot: { name: 'Copilot', words: 'copilot' },
} as const;

export type Ai = keyof typeof AIS;
const ALL = Object.keys(AIS) as Ai[];

/** The AI a client's or a model's name says it is: "claude-code" and "claude-opus" are Claude; none for a name that says no AI. */
export const aiOf = (said: string | null | undefined): Ai | undefined => (said ? ALL.find((a) => new RegExp(AIS[a].words, 'i').test(said)) : undefined);

/** SQL: the same, of a text expression; null where it names none. */
export const aiSql = (said: string): string => `case ${ALL.map((a) => `when ${said} ~* '${AIS[a].words}' then '${a}'`).join(' ')} end`;

export interface AgentShown {
  /** The name it signed in with and its machine, as agents read it. */
  readonly label: string;
  /** The person it works for; none on a background job, or where a reader may not know. */
  readonly person?: Exclude<Who, string>;
  /** Which AI it is; none when nothing it sent says. */
  readonly ai?: Ai;
  /** The background job it is, by its name: no person started it by hand. */
  readonly job?: string;
  /** Where it runs: a person's computer, or the server Graft keeps for it. */
  readonly place?: { readonly on: 'computer' | 'server'; readonly text: string };
}

/** Its name alone, inside a sentence that already says whose it is: "Claude", a job's name, or "An agent". */
export const agentShort = (a: Pick<AgentShown, 'ai' | 'job'>): string => a.job ?? (a.ai ? AIS[a.ai].name : 'An agent');

/** What stands beside its mark: "Claude, for you", "Codex, for Ada", or a job's name. `nameOf` is how the reader reads its person. */
export function agentTitle(a: AgentShown, reader: string | undefined, nameOf: (who: Exclude<Who, string>) => string = (w) => w.name): string {
  if (a.job || !a.person) return agentShort(a);
  return `${agentShort(a)}, for ${a.person.id !== undefined && a.person.id === reader ? 'you' : nameOf(a.person)}`;
}

/** Inside a sentence: "Claude" for the reader's own agent or a job, "Claude for Ada" for someone else's. */
export const agentSays = (a: AgentShown, mine: boolean): string => (mine || a.job || !a.person ? agentShort(a) : `${agentShort(a)} for ${a.person.name}`);

/** Its whole name on one line, where there is no room for two: "Claude, for Ada, on studio-mac". */
export const agentLine = (a: AgentShown, reader: string | undefined, nameOf?: (who: Exclude<Who, string>) => string): string => `${agentTitle(a, reader, nameOf)}${a.place ? `, on ${a.place.text.split(',')[0]}` : ''}`;

/** Where Graft runs what no person's computer does. */
export const SANDBOX = 'Graft sandbox';

/** Where a run sits, in words: "studio-mac, in T3 Code". */
const APP_NAMES: Readonly<Record<string, string>> = { t3: 'T3 Code', claude: 'Claude Code' };
export const placeText = (host: string, app: string | null | undefined): string => (app && APP_NAMES[app] ? `${host}, in ${APP_NAMES[app]}` : host);

/** A job's name as a person reads it: "close-shipped" is "Close shipped". */
export const jobName = (template: string): string => {
  const words = template.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
