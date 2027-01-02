/**
 * An Orrery action's form in a chat (VAN-5109). Sprout opens it with what
 * the person said, and adds to it as they say more; the person fills in the
 * rest and submits it in Orrery's own page, which the card frames. The hub
 * asks Orrery only for the action's questions, and keeps what the form holds
 * and what came of it, as the card tells them. It never asks for the run.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { maybe } from '../db/db.ts';
import { badRequest, conflict, notFound } from '../http.ts';
import type { CatalogInput } from '../catalog/form.ts';
import { catalogAsk } from '../catalog/setting.ts';
import { actionAsked, orreryActions, type ActionView } from '../widgets/orrery-actions.ts';
import type { FormCard, FormFill, FormMove, FormNow, FormStand } from './form-shape.ts';
import { append } from './store.ts';

/** The most a form's answers may weigh. */
const FILL_MAX = 200_000;
/** The most choices of one question Sprout is told. */
const CHOICES = 30;

export interface FormInput {
  readonly action: string;
  readonly on?: string | undefined;
  readonly inputs?: Readonly<Record<string, unknown>> | undefined;
  readonly about?: string | undefined;
}

/** What Sprout hears of an opened form: the card, and each question still open, in a line. */
export interface Opened {
  readonly form: string;
  readonly card: FormCard;
  readonly left: readonly string[];
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The action by its id, or by its title as a person says it; else which ones they may run. */
async function found(ctx: AppContext, p: Principal, asked: string): Promise<ActionView> {
  const direct = /^[\w.-]+$/.test(asked) ? await actionAsked(ctx, p, asked) : undefined;
  const all = direct ? [] : await orreryActions(ctx, p);
  const named = direct ? undefined : all.find((a) => same(a.title, asked) || same(a.title.replace(/ \([^()]*\)$/, ''), asked));
  const view = direct ?? (named && (await actionAsked(ctx, p, named.id)));
  if (!view) throw notFound(`action ${asked} for this person. They may run: ${all.map((a) => `${a.id} (${a.title})`).join('; ') || 'none'}. Each`);
  if (view.canRun === false) throw badRequest(`this person may not run ${view.title}`);
  if (view.form === false) throw badRequest(`${view.title} has no form: only an agent's own call runs it`);
  return view;
}

/** One question of a form, in a line: its name, what it is called, and what it takes. */
function line(name: string, def: CatalogInput): string {
  const picks = Array.isArray(def.values) ? `one of ${def.values.slice(0, CHOICES).join(', ')}${def.values.length > CHOICES ? ', and more' : ''}` : undefined;
  const thing = typeof def['blueprint'] === 'string' ? `a ${def['blueprint']}` : 'a thing';
  const takes = picks ?? (def.type === 'entity' || def.type === 'person' ? `${def.type === 'person' ? 'a person' : thing} in Orrery, by its key` : def.type === 'enum' ? 'one of a list the form works out' : def.type);
  return `${name} (${def.title ?? name}): ${takes}${def.many ? ', several as a list' : ''}${def.required ? '' : ', optional'}${def.when === undefined ? '' : ', asked only when the answers above call for it'}${def.description ? `. ${def.description}` : ''}`;
}

const empty = (v: unknown): boolean => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/** What Sprout gave, by each input's own name, with a choice as the action spells it. */
function given(view: ActionView, inputs: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const asked = Object.entries(view.inputs).filter(([, d]) => d.value === undefined);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(inputs)) {
    const hit = asked.find(([n]) => n === key) ?? asked.find(([n, d]) => same(n, key) || same(d.title ?? n, key));
    if (!hit) throw badRequest(`${view.title} asks nothing named ${key}. It asks: ${asked.map(([n, d]) => line(n, d)).join('; ')}`);
    const [name, def] = hit;
    const list = Array.isArray(def.values) ? def.values : undefined;
    const spelled = (v: unknown): unknown => {
      if (!list || empty(v)) return v;
      const one = list.find((x) => same(x, String(v)));
      if (one === undefined) throw badRequest(`${def.title ?? name} takes ${line(name, def)}; "${String(v)}" is none of them`);
      return one;
    };
    out[name] = Array.isArray(value) ? value.map(spelled) : spelled(value);
  }
  return out;
}

/** The questions nobody has answered, in lines: what must be answered first, then what may be. */
function leftIn(view: ActionView, fill: FormFill): string[] {
  const runsOn = Array.isArray(view.blueprint) ? view.blueprint.join(' or ') : view.blueprint;
  const open = Object.entries(view.inputs).filter(([n, d]) => d.value === undefined && empty(fill.inputs[n]) && empty(d.default));
  const must = open.filter(([, d]) => d.required);
  return [...(runsOn && !fill.entity ? [`on: the ${runsOn} it runs on, as <blueprint>:<key>`] : []), ...must.map(([n, d]) => line(n, d)), ...open.filter(([, d]) => !d.required).map(([n, d]) => line(n, d))];
}

const merged = (was: FormFill, added: FormFill): FormFill => ({ entity: added.entity === undefined ? (was.entity ?? null) : added.entity, inputs: { ...was.inputs, ...added.inputs } });

const weighed = (fill: FormFill): string => {
  const text = JSON.stringify(fill);
  if (text.length > FILL_MAX) throw badRequest('that is more than a form holds');
  return text;
};

/** Opens the action's form in the person's chat, or adds to the one that is open. */
export async function openForm(ctx: AppContext, p: Principal, conversationId: string, input: FormInput): Promise<Opened> {
  const web = catalogAsk(ctx.config)?.web;
  if (!web) throw notFound('a catalog whose forms this hub may show');
  const view = await found(ctx, p, input.action);
  const added: FormFill = { ...(input.on === undefined ? {} : { entity: input.on || null }), inputs: given(view, input.inputs ?? {}) };
  const { card, form, fill } = await ctx.db.transaction(async (tx) => {
    // Two calls of one turn at once add to one form, never open two.
    await tx.query('select 1 from sprout_conversation_rows where id = $1 for update', [conversationId]);
    const was = await maybe<{ id: string; fill: FormFill; about: string | null }>(tx, "select id, fill, about from sprout_forms where conversation_id = $1 and user_id = $2 and action = $3 and state = 'open'", [conversationId, p.userId, view.id]);
    const now = merged(was?.fill ?? { inputs: {} }, added);
    const about = input.about?.trim() || was?.about || undefined;
    const id = was?.id ?? `frm_${randomId()}`;
    if (was) await tx.query('update sprout_forms set fill = $2::jsonb, about = $3, title = $4, moved_at = now() where id = $1', [id, weighed(now), about ?? null, view.title]);
    else await tx.query('insert into sprout_forms (id, conversation_id, org_id, user_id, action, title, about, fill) values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)', [id, conversationId, p.orgId, p.userId, view.id, view.title, about ?? null, weighed(now)]);
    const turn = (await maybe<{ turn: string | null }>(tx, 'select turn from sprout_hosted where conversation_id = $1', [conversationId]))?.turn ?? '';
    const shown: FormCard = { action: view.id, title: view.title, ...(about ? { about } : {}), web, added };
    await append(tx, conversationId, [{ kind: 'form', form: id, turn, card: shown }]);
    return { card: shown, form: id, fill: now };
  });
  ctx.log.info('sprout.form.opened', { conversationId, userId: p.userId, form, action: view.id, given: Object.keys(added.inputs).length });
  return { form, card, left: leftIn(view, fill) };
}

const own = async (ctx: AppContext, p: Principal, conversationId: string, form: string): Promise<{ readonly fill: FormFill; readonly stand: FormStand | null }> => {
  const row = await maybe<{ fill: FormFill; stand: FormStand | null }>(ctx.db, 'select fill, stand from sprout_forms where id = $1 and conversation_id = $2 and org_id = $3 and user_id = $4', [form, conversationId, p.orgId, p.userId]);
  if (!row) throw notFound(`form ${form}`);
  return row;
};

/** A form as its person left it, for the card to open with. */
export async function formNow(ctx: AppContext, p: Principal, conversationId: string, form: string): Promise<FormNow> {
  const { fill, stand } = await own(ctx, p, conversationId, form);
  return { fill, ...(stand ? { stand } : {}) };
}

/** Keeps what the form holds as its person types, or what came of it, which the conversation shows from then on. */
export async function moveForm(ctx: AppContext, p: Principal, conversationId: string, form: string, move: FormMove): Promise<{ readonly ok: true }> {
  const was = await own(ctx, p, conversationId, form);
  if (move.kind === 'holds') {
    const { missing, wrong, ...fill } = move.holds;
    // What it held already is no news to Sprout, and a form that is done holds nothing more.
    await ctx.db.query(
      `update sprout_forms set fill = $2::jsonb, missing = $3::jsonb, wrong = $4::jsonb, told = false, moved_at = now()
        where id = $1 and state = 'open' and (fill, missing, wrong) is distinct from ($2::jsonb, $3::jsonb, $4::jsonb)`,
      [form, weighed(fill), JSON.stringify(missing), JSON.stringify(wrong)],
    );
    return { ok: true };
  }
  // A form is sent once: another tab that still shows it says nothing of a second run.
  if (was.stand && !(was.stand.kind === 'run' && move.kind === 'run' && was.stand.run === move.run)) throw conflict('this form is done already');
  const rows = await ctx.db.query("update sprout_forms set state = 'done', stand = $2::jsonb, told = false, moved_at = now() where id = $1 and stand is distinct from $2::jsonb returning id", [form, JSON.stringify(move)]);
  if (!rows.length) return { ok: true };
  await append(ctx.db, conversationId, [{ kind: 'form.moved', form, stand: move }]);
  ctx.log.info('sprout.form.moved', { conversationId, userId: p.userId, form, to: move.kind, ...(move.kind === 'run' ? { run: move.run, state: move.state } : {}) });
  return { ok: true };
}
