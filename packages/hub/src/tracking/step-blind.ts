/**
 * "No machine can see it" is itself checked (VAN-3188). A step sent with
 * unseen asks its person for their word, so before a card reaches them the
 * hub looks for what the step names in the estate's catalog. When the
 * catalog keeps it, or keeps other things where it will be, the step is
 * refused with what is there and the check to send in its place. The one
 * who asked may still know better: the catalog can keep a thing and not
 * the fact the step changes. They send unseen again and say there what the
 * catalog does not keep, and their person reads it on the card. A hub that
 * reads no catalog, or a catalog that does not answer, refuses nothing.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { maybe } from '../db/db.ts';
import { catalogCall } from '../catalog/ask.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { actWords } from './step-paths.ts';

/** A step that says no machine can see it, with the Done when line it blocks. */
export interface Unseen {
  readonly title: string;
  readonly unseen: string;
  readonly watch?: readonly string[] | undefined;
  readonly line: string;
}

/** The most names of one step looked for, and the most things a refusal shows. */
const NAMES_MAX = 4;
const SHOWN_MAX = 3;
const HITS = 25;

/** The fields that say how a thing is, in the order a check would read them. */
const STATE_FIELDS = ['state', 'status', 'health'] as const;

const ThingSchema = z.object({ blueprint: z.string(), key: z.string(), title: z.string().default(''), fields: z.record(z.string(), z.unknown()).default({}) });
const ThingsSchema = z.object({ entities: z.array(ThingSchema).default([]) });
type Thing = z.output<typeof ThingSchema>;

/** The names a step says a real thing by: words of its title and its line shaped as an identifier, and the last part of what it watches. */
export function namesIn(s: Pick<Unseen, 'title' | 'watch' | 'line'>): string[] {
  const shaped = (`${s.title}\n${s.line}`.match(/[A-Za-z0-9][\w.-]*[A-Za-z0-9]/g) ?? []).filter((w) => w.length >= 4 && /[a-z]/i.test(w) && /\d|[a-z]-[a-z]+-[a-z]/i.test(w));
  const watched = (s.watch ?? []).map((w) => w.split(/[?#]/)[0]!.split('/').filter(Boolean).at(-1) ?? '').filter((w) => w.length >= 3);
  const seen = new Map([...shaped, ...watched].map((n) => [n.toLowerCase(), n]));
  // An item's own key is this hub's, where a check reads its address.
  return [...seen.values()].filter((n) => !/^[A-Z][A-Z0-9]*-\d+$/.test(n)).slice(0, NAMES_MAX);
}

/** Whether a thing is the one a name says, or sits under it: its title, or one whole part of its key. A search also finds a name inside other words, which proves nothing. */
const holds = (t: Thing, name: string): boolean => [t.title, ...t.key.split('/')].some((x) => x.toLowerCase() === name.toLowerCase());

const stateOf = (t: Thing): readonly [string, string] | undefined => {
  for (const f of STATE_FIELDS) if (typeof t.fields[f] === 'string' && t.fields[f]) return [f, t.fields[f]];
  return undefined;
};

/** The things the catalog keeps that a step names and that say how they are: one with a state of its own before one with only its health, then the ones most like the step's words. */
async function keptFor(s: Unseen, look: (name: string) => Promise<readonly Thing[]>): Promise<Thing[]> {
  const names = namesIn(s);
  const said = actWords(`${s.title} ${s.line}`);
  const hits = (await Promise.all(names.map(async (n) => (await look(n)).filter((t) => holds(t, n) && stateOf(t))))).flat();
  const like = (t: Thing): number => [...actWords(`${t.blueprint} ${t.key} ${t.title}`.replaceAll('_', ' '))].filter((w) => said.has(w)).length;
  const weight = (t: Thing): number => (stateOf(t)![0] === 'health' ? 0 : 100) + like(t);
  return [...new Map(hits.map((t) => [`${t.blueprint}/${t.key}`, t])).values()].sort((a, b) => weight(b) - weight(a)).slice(0, SHOWN_MAX);
}

/** Refuses a step that says no machine can see what the catalog keeps, unless it says what the catalog does not keep. */
export async function refuseSeen(ctx: AppContext, p: Principal, steps: readonly Unseen[]): Promise<void> {
  const setting = catalogAsk(ctx.config);
  const claims = steps.filter((s) => !/\bcatalog\b/i.test(s.unseen));
  if (!setting || !claims.length) return;
  const email = (await maybe<{ email: string }>(ctx.db, 'select email from users where id = $1', [p.userId]))?.email.toLowerCase();
  if (!email) return;
  const look = async (name: string): Promise<readonly Thing[]> => {
    const q = new URLSearchParams({ limit: String(HITS), fields: STATE_FIELDS.join(','), filter: JSON.stringify({ search: name }), for: email });
    return ThingsSchema.parse(await catalogCall(ctx, p.orgId, setting, 'GET', `/v1/entities?${q}`)).entities;
  };
  for (const s of claims) {
    let kept: Thing[];
    try {
      kept = await keptFor(s, look);
    } catch (err) {
      ctx.log.warn('step.catalog.unread', { error: err instanceof Error ? err.message : String(err) });
      return;
    }
    const [first] = kept;
    if (!first) continue;
    const [field, value] = stateOf(first)!;
    const check = { catalog: `${first.blueprint}/${first.key}`, read: `$.fields.${field}`, pass: [value], found: 'what a pass means' };
    throw badRequest(
      `the step "${s.title}" says no machine can see it, and the estate's catalog keeps what it names: ${kept.map((t) => `${t.blueprint}/${t.key} (${stateOf(t)!.join(' ')})`).join('; ')}. Send check in place of unseen, with the thing the step changes and what done reads as there, in this shape: ${JSON.stringify(check)}. A thing that is not there yet takes a check too, by the key it will have beside these. Only when the catalog does not keep what the step changes, send unseen again and say in it what the catalog does not keep (guide#a-step-proves-itself)`,
    );
  }
}
