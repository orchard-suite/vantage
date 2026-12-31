/**
 * The approvals that wait on a person in other systems (VAN-5013): read from
 * the estate's approvals inbox in the catalog, as a product that reads for
 * that person, and decided by running the record's own row action for them.
 * Vantage learns no system's rules: the catalog judges what the person may
 * see and run, and the system that owns the approval decides it. Vantage's
 * own records are left out, since they show as native rows already. These
 * are the live calls; what a page shows is the copy `waits.ts` keeps.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError } from '../http.ts';
import { secretResolver } from '../secrets.ts';
import { personOf } from '../standards/steward.ts';
import { APPROVAL_KEY } from './approvals.ts';
import { reasonPartsOf, type ReasonPart } from './reason-parts.ts';
import { catalogAsk, type CatalogAsk } from './setting.ts';
import { CatalogInputSchema } from './form.ts';
import { homeOf } from '../proving/org.ts';

/** How long one call waits for the catalog. */
export const ASK_TIMEOUT_MS = 2_000;
/** The most rows one read asks for; the catalog answers at most 50. */
const ROWS = 50;

const ActionSchema = z.object({ id: z.string(), title: z.string(), description: z.string().default(''), approval: z.union([z.boolean(), z.literal('self')]), inputs: z.record(z.string(), CatalogInputSchema).default({}), ownSignIn: z.literal(true).optional() });
const RowSchema = z.object({ key: z.string(), title: z.string(), fields: z.record(z.string(), z.unknown()).default({}), requester: z.string().nullable().default(null), updatedAt: z.string(), actions: z.array(ActionSchema).default([]) });
const WaitingSchema = z.object({ blueprint: z.string().nullable(), waiting: z.number(), rows: z.array(RowSchema).default([]) });

export type ApprovalAction = z.output<typeof ActionSchema>;

/** One approval that waits on the reader in another system. */
export interface Approval {
  readonly key: string;
  readonly title: string;
  /** The system it came from, as the record names it. */
  readonly source: string;
  readonly kind: string | undefined;
  readonly reason: string | undefined;
  /** The same reason part by part, when the catalog writes it so: each input, each long value, and a plan thing by thing. */
  readonly parts?: readonly ReasonPart[];
  /** Its page in the system that owns it. */
  readonly url: string | undefined;
  readonly round: number | undefined;
  readonly needed: number | undefined;
  readonly approvedBy: readonly string[];
  readonly requester: string | null;
  readonly requestedAt: string;
  readonly actions: readonly ApprovalAction[];
  /** The open items that wait on it, when it is a run an item waits on (ORC-1019); filled in when read, never kept. */
  readonly frees?: readonly { readonly key: string; readonly title: string }[];
}

/** What waits elsewhere: the rows, how many in all, and why the catalog did not answer when it did not. */
export interface Elsewhere {
  readonly blueprint: string | null;
  readonly rows: readonly Approval[];
  readonly total: number;
  readonly error?: string;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function approvalOf(r: z.output<typeof RowSchema>): Approval {
  const f = r.fields;
  const parts = reasonPartsOf(f['reason_parts']);
  const approved = Array.isArray(f['approved_by']) ? f['approved_by'].map((x) => (typeof x === 'string' ? x : typeof x === 'object' && x && 'by' in x ? String(x.by) : '')).filter(Boolean) : [];
  return {
    key: r.key,
    title: r.title,
    source: text(f['source']) ?? r.key.split('/')[0] ?? 'catalog',
    kind: text(f['kind']),
    reason: text(f['reason']),
    ...(parts ? { parts } : {}),
    url: text(f['url']),
    round: num(f['round']),
    needed: num(f['approvals_needed']),
    approvedBy: approved,
    requester: text(f['requested_by']) ?? r.requester,
    requestedAt: text(f['requested_at']) ?? r.updatedAt,
    actions: r.actions,
  };
}

const isVantage = (key: string): boolean => key.startsWith(`${APPROVAL_KEY}/`);

/** One call to the catalog's API with the hub's own token; a refusal keeps its status when it is the catalog's to say. */
export async function catalogCall(ctx: AppContext, orgId: string, setting: CatalogAsk, method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown, waitMs: number = ASK_TIMEOUT_MS): Promise<unknown> {
  const token = await secretResolver(ctx.db, ctx.config.SECRETS_KEY, homeOf(orgId), ctx.log)(setting.token);
  const res = await ctx.fetch(`${setting.url}${path}`, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(waitMs), ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const answer = await res.text();
  const json: unknown = answer ? JSON.parse(answer) : {};
  if (!res.ok) {
    const said = typeof json === 'object' && json && 'error' in json ? String(json.error) : answer.slice(0, 300);
    throw new HttpError(res.status === 403 || res.status === 404 || res.status === 409 ? res.status : 502, said);
  }
  return json;
}

/** What waits on a person elsewhere, asked of the catalog now. A catalog that fails answers no rows and says why. */
export async function askCatalog(ctx: AppContext, orgId: string, setting: CatalogAsk, person: string): Promise<Elsewhere> {
  const log = ctx.log.child({ task: 'catalog.ask' });
  const started = Date.now();
  try {
    const got = WaitingSchema.parse(await catalogCall(ctx, orgId, setting, 'GET', `/v1/mine/approvals?for=${encodeURIComponent(person)}&rows=${ROWS}`));
    const theirs = got.rows.filter((r) => !isVantage(r.key));
    // Vantage's own are counted by the catalog too; past the rows read, the rest are counted as they come.
    const total = Math.max(theirs.length, got.waiting - (got.rows.length - theirs.length));
    log.info('catalog.ask.read', { rows: theirs.length, total, ms: Date.now() - started });
    return { blueprint: got.blueprint, rows: theirs.map(approvalOf), total };
  } catch (err) {
    const error = (err as Error).name === 'TimeoutError' ? 'the catalog did not answer in time' : (err as Error).message;
    log.warn('catalog.ask.failed', { error, ms: Date.now() - started });
    return { blueprint: null, rows: [], total: 0, error };
  }
}

/** What one act did, in words for the reader, and the page to go on to when the owning system wants them there. */
export interface Acted {
  readonly state: string;
  readonly message: string;
  readonly link?: string;
}

const RunSchema = z.object({ id: z.string(), state: z.string(), link: z.string().nullish(), summary: z.string().nullish(), log: z.array(z.object({ message: z.string() })).default([]) }).loose();

/** Asks the catalog for one run of an action in the person's name, as if they asked there, and says what it did in words. */
export async function askRun(ctx: AppContext, orgId: string, setting: CatalogAsk, action: { readonly id: string; readonly title: string }, ask: { readonly entity?: { readonly blueprint: string; readonly key: string }; readonly inputs: Record<string, unknown>; readonly for: string; readonly work?: readonly string[]; readonly why?: string; /** An id of the hub's own the run is asked for: asked again with it, the catalog answers the run it started. */ readonly event?: string }, elsewhere?: string, waitMs?: number): Promise<Acted & { readonly run: string }> {
  const run = RunSchema.parse(await catalogCall(ctx, orgId, setting, 'POST', `/v1/actions/${encodeURIComponent(action.id)}/run`, ask, waitMs));
  const last = run.log.at(-1)?.message;
  if (run.state === 'failed') return { run: run.id, state: run.state, message: last ?? `${action.title} did not go through`, ...(elsewhere ? { link: elsewhere } : {}) };
  return { run: run.id, state: run.state, message: run.summary ?? (run.state === 'succeeded' ? `${action.title}: done` : `${action.title}: sent, ${run.state}`), ...(run.link ? { link: run.link } : {}) };
}

/** Runs one of the record's own row actions for the reader. The catalog judges them as itself would, and the owning system decides. */
export async function actOn(ctx: AppContext, p: Principal, key: string, actionId: string, inputs: Record<string, unknown>): Promise<Acted> {
  const setting = catalogAsk(ctx.config);
  if (!setting) throw new HttpError(404, 'this hub shows no approvals from other systems');
  const person = await personOf(ctx.db, p);
  // Read again now, so an act runs only on what the reader may decide now.
  const w = await askCatalog(ctx, p.orgId, setting, person);
  if (w.error) throw new HttpError(502, `The catalog did not answer: ${w.error}`);
  const approval = w.rows.find((r) => r.key === key);
  if (!approval || !w.blueprint) throw new HttpError(404, 'this approval no longer waits on you');
  const action = approval.actions.find((a) => a.id === actionId);
  if (!action) throw new HttpError(403, 'that act is not open to you on this approval');
  const { run, ...acted } = await askRun(ctx, p.orgId, setting, action, { entity: { blueprint: w.blueprint, key }, inputs, for: person }, approval.url);
  ctx.log.info('catalog.ask.acted', { key, action: action.id, run, state: acted.state });
  return acted;
}
