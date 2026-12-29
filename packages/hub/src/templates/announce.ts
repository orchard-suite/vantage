/**
 * The runtime tells the hub which agent templates exist (ORC-2008): the
 * whole list, each time it changes and on a timer, so a list lost is told
 * again. A version that reaches no more than the approved one serves as
 * soon as its tests pass; a new template, and a version that reaches
 * something else, waits for an admin, and the approved one serves on. The
 * first list an organization hears is taken as it stands: its people use
 * those agents already.
 */
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { channelName, type Db } from '../db/db.ts';
import { forbidden } from '../http.ts';
import { isRunner } from '../jobs/runner.ts';
import { notifyPerson } from '../notify/notify.ts';
import { PERSON_CHANNEL_PREFIX } from '../tracking/store.ts';
import { enqueue } from '../worker/jobs.ts';
import { sproutHref } from '../web/sprout-paths.ts';
import { keepShelf, ShelfToolSchema } from './shelf.ts';
import { agentTemplates, bySwitch, FactsSchema, sameCopy, untested, waits, type AgentTemplate, type Copy } from './store.ts';

/** The most templates one list names; an estate keeps a handful. */
const MOST = 500;
const TemplateSchema = FactsSchema.extend({ name: z.string().trim().min(1).max(200), version: z.number().int().min(0), mark: z.string().min(1).max(200), reaches: z.string().min(1).max(200) });
export const AnnounceSchema = z.object({
  templates: z.array(TemplateSchema).max(MOST),
  /** Templates the runtime holds and runs none of, each with why. */
  aside: z.array(z.object({ name: z.string().trim().min(1).max(200), why: z.string() })).max(MOST).default([]),
  /** Every tool on the runtime's shelf (ORC-1023); a runtime older than that tells none. */
  shelf: z.array(ShelfToolSchema).max(MOST).optional(),
});
export type Announced = z.output<typeof AnnounceSchema>;

/** What one list did: how many it named, how many moved, and how many wait for an admin. */
export interface Heard {
  readonly templates: number;
  readonly moved: number;
  readonly waiting: number;
}

/** The runtime's list, from its own agent alone. */
export async function hearTemplates(ctx: AppContext, p: Principal, list: Announced): Promise<Heard> {
  if (!(await isRunner(ctx, p))) throw forbidden("only the hub's own runtime says which agents exist (ORC-2008)");
  return takeTemplates(ctx, p.orgId, list);
}

/** Whether a copy serves with no admin's yes: the first list ever, or one that reaches no more than the approved copy and passed its tests. */
const servesAlone = (first: boolean, was: AgentTemplate | undefined, now: Copy): boolean => first || (was?.approved?.reaches === now.reaches && !untested(now));

async function keepCopy(tx: Db, orgId: string, name: string, now: Copy, was: AgentTemplate | undefined, first: boolean): Promise<boolean> {
  const copied = was?.now ? sameCopy(was.now, now) : false;
  if (copied && was!.offered && Bun.deepEquals(was!.now!.facts, now.facts)) return false;
  await tx.query(
    `insert into agent_templates (org_id, name, version, mark, reaches, facts, offered) values ($1, $2, $3, $4, $5, $6, true)
       on conflict (org_id, name) do update set version = excluded.version, mark = excluded.mark, reaches = excluded.reaches, facts = excluded.facts, offered = true, problem = null, told_at = case when $7 then agent_templates.told_at else now() end`,
    [orgId, name, now.version, now.mark, now.reaches, JSON.stringify(now.facts), copied],
  );
  const held: AgentTemplate = { name, title: name, offered: true, problem: null, now, toldAt: '', approved: null };
  if (bySwitch(held)) return true;
  if (was?.approved && sameCopy(was.approved, now)) {
    await tx.query('update agent_templates set approved_facts = facts where org_id = $1 and name = $2', [orgId, name]);
  } else if (servesAlone(first, was, now)) {
    await tx.query('update agent_templates set approved_version = version, approved_mark = mark, approved_reaches = reaches, approved_facts = facts, approved_by = null, approved_at = now() where org_id = $1 and name = $2', [orgId, name]);
  }
  return true;
}

/** Keeps the runtime's list as what exists now, and does what follows from it. */
export async function takeTemplates(ctx: AppContext, orgId: string, list: Announced): Promise<Heard> {
  const log = ctx.log.child({ task: 'agents.heard', orgId });
  const moved = await ctx.db.transaction(async (tx) => {
    // One list at a time, so two never both find themselves the first.
    await tx.query('select id from orgs where id = $1 for no key update', [orgId]);
    const had = new Map((await agentTemplates(tx, orgId)).map((t) => [t.name, t]));
    const first = had.size === 0;
    const out: string[] = [];
    for (const { name, version, mark, reaches, ...facts } of list.templates) {
      if (await keepCopy(tx, orgId, name, { version, mark, reaches, facts }, had.get(name), first)) out.push(name);
    }
    const runs = new Set(list.templates.map((t) => t.name));
    const aside = new Map(list.aside.filter((a) => !runs.has(a.name)).map((a) => [a.name, a.why.trim() || 'the runtime gave no reason']));
    for (const [name, why] of aside) {
      const was = had.get(name);
      if (was && !was.offered && was.problem === why) continue;
      await tx.query('insert into agent_templates (org_id, name, offered, problem) values ($1, $2, false, $3) on conflict (org_id, name) do update set offered = false, problem = excluded.problem', [orgId, name, why]);
      out.push(name);
    }
    const gone = [...had.values()].filter((t) => !runs.has(t.name) && !aside.has(t.name) && (t.offered || t.problem !== null)).map((t) => t.name);
    if (gone.length) await tx.query('update agent_templates set offered = false, problem = null where org_id = $1 and name = any($2::text[])', [orgId, gone]);
    await keepShelf(tx, orgId, list.shelf);
    return [...out, ...gone];
  });
  if (moved.length) {
    // Switches behind the version told, installs that follow a template's settings, and agents that take a template's name.
    for (const kind of ['tool-switches', 'job-templates', 'agent-names'] as const) await enqueue(ctx.db, { orgId, kind, payload: {}, dedupeKey: `${kind}:${orgId}` });
  }
  const waiting = (await agentTemplates(ctx.db, orgId)).filter(waits);
  await tellAdmins(ctx, orgId, waiting);
  log.info('agents.heard', { templates: list.templates.length, aside: list.aside.length, shelf: list.shelf?.length ?? null, moved, waiting: waiting.map((t) => `${t.name}@${t.now!.version}`) });
  return { templates: list.templates.length, moved: moved.length, waiting: waiting.length };
}

/** Tells every admin, once for each copy, of a version that waits for them. One whose tests are still to pass is told once they do. */
async function tellAdmins(ctx: AppContext, orgId: string, waiting: readonly AgentTemplate[]): Promise<void> {
  const ready = waiting.filter((t) => !untested(t.now!));
  if (!ready.length) return;
  const admins = await ctx.db.query<{ id: string }>("select id from users where org_id = $1 and disabled_at is null and pending_since is null and system_role in ('admin', 'platform') order by id", [orgId]);
  const link = `${ctx.config.PUBLIC_URL}${sproutHref('agents/all')}`;
  for (const t of ready) {
    const now = t.now!;
    const title = t.approved ? `Version ${now.version} of ${t.title} waits for your yes` : `A new agent, ${t.title}, waits for your yes`;
    const body = t.approved
      ? `It can touch something the version in use cannot. Until an admin approves it, version ${t.approved.version} keeps running and nobody loses anything. An admin's own conversations run the new version now, so you can try it first.`
      : 'The runtime runs it, and nobody but an admin can use it yet. Read what it can touch, then approve it and say who may use it.';
    for (const a of admins) {
      const n = await notifyPerson(ctx, { orgId, workspaceId: null, userId: a.id, kind: 'tools', title, body, link, once: `agent:${t.name}:${now.version}:${now.mark.slice(0, 16)}:${now.reaches.slice(0, 16)}` });
      if (n.row) await ctx.db.notify(channelName(PERSON_CHANNEL_PREFIX, a.id), '{"delivered":true}');
    }
  }
}
