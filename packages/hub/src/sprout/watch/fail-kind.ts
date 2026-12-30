/**
 * Why a tool call or an answer failed, as a kind. The words an app answered
 * are read here once, as the turn ends, and only the kind and the app's own
 * code for it are kept, so an admin sees what broke and never what was
 * asked.
 */
export type FailKind = 'refused' | 'slow' | 'signin' | 'denied' | 'missing' | 'down' | 'other';

export interface Failure {
  readonly kind: FailKind;
  /** The app's own code: a status, and the name it gives the error. */
  readonly code?: string;
}

const HEADS: Readonly<Record<string, number>> = {
  'bad request': 400, unauthorized: 401, forbidden: 403, 'not found': 404, 'method not allowed': 405, 'not acceptable': 406, 'request timeout': 408, conflict: 409, gone: 410,
  'payload too large': 413, 'content too large': 413, 'unsupported media type': 415, 'unprocessable entity': 422, 'unprocessable content': 422, 'too many requests': 429,
  'internal server error': 500, 'bad gateway': 502, 'service unavailable': 503, 'gateway timeout': 504,
};

/** Each kind's words, first match wins: a sign-in that ran out often answers as a refusal. */
const WORDS: readonly (readonly [RegExp, FailKind])[] = [
  [/sign[ -]?in (has )?(ran|run|expired|again|needed|required)|not signed in|token (has |is )?expired|expired token|invalid_grant|consent|re-?authenticate|InvalidAuthenticationToken|authentication failed/i, 'signin'],
  [/timed? ?out|timeout|deadline exceeded|took too long|too slow/i, 'slow'],
  [/access ?denied|permission|not allowed|forbidden|not authori[sz]ed|insufficient|read guard/i, 'denied'],
  [/ECONNREFUSED|ECONNRESET|ENOTFOUND|unreachable|could not be reached|connection (refused|reset|closed)|temporarily unavailable|fetch failed/i, 'down'],
  [/not found|no such|does not exist|no longer (exists|one of)/i, 'missing'],
  [/invalid|malformed|bad request|required|must be|unexpected|unknown (field|argument)|validation|refused|cannot|hub reaches only|where to call/i, 'refused'],
];

const ofStatus = (s: number): FailKind => (s === 401 ? 'signin' : s === 403 ? 'denied' : s === 404 || s === 410 ? 'missing' : s === 408 || s === 429 || s === 504 ? 'slow' : s >= 500 ? 'down' : 'refused');

/** The status an answer carries: its heading, or a field or word that names one. */
function statusOf(said: string): number | undefined {
  const head = /^#\s*([A-Za-z ]+)/.exec(said)?.[1]?.trim().toLowerCase();
  if (head && HEADS[head]) return HEADS[head];
  const n = /(?:"?status(?:Code)?"?\s*[:=]\s*"?|\bHTTP[ /\d.]*\s|\banswered\s|\berror\s|API Error:\s)([45]\d\d)\b/i.exec(said)?.[1];
  return n ? Number(n) : undefined;
}

/** A person who pressed no, or a stop, is not a failure, and neither is the organization's own rule at work. */
export const notAFailure = (said: string): boolean => /user (doesn.t|does not|didn.t) want|request interrupted|tool use was rejected|was cancell?ed by|the organization (keeps Sprout off|blocks|lets Sprout read only) /i.test(said.slice(0, 400));

export function failureOf(output: string): Failure {
  const said = output.slice(0, 4000);
  const status = statusOf(said);
  const named = /"(?:code|errorCode|error_code)"\s*:\s*"([A-Za-z][\w.-]{2,60})"/.exec(said)?.[1];
  const code = [status, named].filter(Boolean).join(' ');
  const worded = WORDS.find(([is]) => is.test(said))?.[1];
  // A sign-in that ran out and a call that took too long say so in words, whatever status carries them.
  const kind = status !== undefined && worded !== 'signin' && worded !== 'slow' ? ofStatus(status) : (worded ?? 'other');
  return { kind, ...(code ? { code } : {}) };
}

/** Why an answer died. */
export type DeadWhy = 'limit' | 'machine' | 'model' | 'signin' | 'other';
export function deadWhy(error: string | undefined, limit: string | undefined): DeadWhy {
  if (limit) return 'limit';
  const said = error ?? '';
  if (/sandbox|shared host|runner|restarted|started again|host|catalog does not offer|install/i.test(said)) return 'machine';
  if (/sign|authenticat|credential/i.test(said) && !/API Error/i.test(said)) return 'signin';
  if (/API Error|model|overloaded|rate limit|process exited/i.test(said)) return /limit/i.test(said) && /today|month|resets/i.test(said) ? 'limit' : 'model';
  return 'other';
}

/** One field a call sent: its name, the kind of its value, and whether the app named it when it refused. */
export interface SentField {
  readonly name: string;
  readonly kind: string;
  readonly bad?: true;
}
const kindOf = (v: unknown): string =>
  v === null ? 'nothing' : Array.isArray(v) ? 'a list' : typeof v === 'number' ? 'a number' : typeof v === 'boolean' ? 'yes or no' : typeof v === 'object' ? 'a group of fields' : typeof v !== 'string' ? 'nothing' : /^\d{4}-\d\d-\d\d/.test(v) ? 'a date' : /^\S+@\S+\.\S+$/.test(v) ? 'an email address' : /^(https?:\/\/|\/)/.test(v) ? 'a link or a path' : v.length > 200 ? 'long text' : 'text';

/** An app names a field in quotes, or says what it must be; the bare word may be plain English. */
const named = (k: string): RegExp => {
  const n = k.replace(/[.$-]/g, '\\$&');
  return new RegExp(`["'\`]${n}["'\`]|(^|[^\\w])${n}(:| (is|must|has to|cannot|should) )`);
};

export function fieldsOf(sent: Readonly<Record<string, unknown>>, output: string): SentField[] {
  const said = output.slice(0, 4000);
  return Object.entries(sent)
    .filter(([k]) => /^[A-Za-z_$][\w.$-]{0,40}$/.test(k))
    .slice(0, 20)
    .map(([k, v]) => ({ name: k, kind: kindOf(v), ...(named(k).test(said) ? { bad: true as const } : {}) }));
}
