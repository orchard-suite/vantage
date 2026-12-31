/**
 * What an admin does with a version (VAN-5021 point 19): try it on the
 * pilot, give it to everyone, or go back, and the rules that do it by
 * themselves while no one looks. Going back works on a trial that is on
 * and on the last version everyone was given.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { audit } from '../../audit.ts';
import { maybe } from '../../db/db.ts';
import { badRequest, conflict, forbidden, notFound } from '../../http.ts';
import { can } from '../../roles.ts';
import { approveTemplate, runsAgents, templateNamed, untested, waits, type Copy } from '../../templates/store.ts';
import { switches, useCopy } from '../../live/switches.ts';
import { ESTATE, estateLayer, layerVersion, useLayer } from '../layers.ts';
import { keepModel, sproutSettings } from '../settings.ts';
import { didWell, failsTwice, sidesOf } from './compare.ts';
import { endTrial, keepGiven, startTrial, trialsOn, trialsPast, type Trial, type Tried } from './trials.ts';

const mayAct = (p: Principal): void => {
  if (!can(p, 'sprout', 'act')) throw forbidden('only a System admin says who gets a new version (VAN-2034)');
  if (p.agent) throw forbidden('an agent never gives people a new version; its person does, at Admin, Releases');
};

/** The pilot, which must be there before anything is tried on it. */
async function needsPilot(ctx: AppContext, orgId: string): Promise<void> {
  if (!(await sproutSettings(ctx.db, orgId)).waves.some((w) => w.pilot && w.who.length)) throw conflict('There is no pilot yet. Mark a wave as the pilot first, at Admin, Releases, Rollout waves.');
}

/** Tries a model as the one chats start on. */
export async function tryModel(ctx: AppContext, p: Principal, model: string): Promise<void> {
  mayAct(p);
  await needsPilot(ctx, p.orgId);
  const s = await sproutSettings(ctx.db, p.orgId);
  if (s.modelsOff.has(model)) throw badRequest('That model is off here. Turn it on first.');
  if (s.model === model) throw conflict('Chats start on that model already.');
  await startTrial(ctx.db, p.orgId, p.userId, { kind: 'model', new: { model }, was: { model: s.model } });
  await told(ctx, p.orgId, p.userId, 'sprout.trial.start', 'model', { model, was: s.model }, p);
}

/** Has chats start on a model for everyone at once. */
export async function giveModel(ctx: AppContext, p: Principal, model: string): Promise<void> {
  mayAct(p);
  const s = await sproutSettings(ctx.db, p.orgId);
  if (s.modelsOff.has(model)) throw badRequest('That model is off here. Turn it on first.');
  if (s.model === model) throw conflict('Chats start on that model already.');
  await keepModel(ctx, p.orgId, model);
  await keepGiven(ctx.db, p.orgId, p.userId, { kind: 'model', new: { model }, was: { model: s.model } });
  await told(ctx, p.orgId, p.userId, 'sprout.model.set', 'model', { model, was: s.model }, p);
}

/** Tries the copy of an agent that waits for a yes: the one the admin read. */
export async function tryAgent(ctx: AppContext, p: Principal, name: string, read: { readonly version: number; readonly mark: string }): Promise<void> {
  mayAct(p);
  if (!runsAgents(p)) throw forbidden('only whoever acts in the Jobs room approves a version of an agent (ORC-2008)');
  await needsPilot(ctx, p.orgId);
  const t = await templateNamed(ctx.db, p.orgId, name);
  if (!t.now || !waits(t)) throw conflict(`${t.title} has no version that waits.`);
  if (t.now.version !== read.version || t.now.mark !== read.mark) throw conflict(`The runtime runs version ${t.now.version} of ${t.title} now, not the copy you read. Load the page again.`);
  if (!t.approved) throw conflict(`Nobody has ${t.title} yet, so there is nothing to compare it with. Say yes to it, then give it to the pilot.`);
  if (untested(t.now)) throw conflict(`The tests of version ${t.now.version} have not passed yet.`);
  const { by: _by, at: _at, ...was } = t.approved;
  await startTrial(ctx.db, p.orgId, p.userId, { kind: 'agent', name, new: { copy: t.now }, was: { copy: was } });
  await told(ctx, p.orgId, p.userId, 'sprout.trial.start', name, { version: t.now.version, was: was.version }, p);
}

/** Tries the version of people's own tools that waits, beside the one switched on. */
export async function tryTools(ctx: AppContext, p: Principal, name: string, read: { readonly version: number; readonly mark: string }): Promise<void> {
  mayAct(p);
  if (!runsAgents(p)) throw forbidden("only whoever acts in the Jobs room turns a person's tools on (ORC-0067)");
  await needsPilot(ctx, p.orgId);
  const [t, sw] = await Promise.all([templateNamed(ctx.db, p.orgId, name), switches(ctx.db, p.orgId).then((all) => all.find((s) => s.template === name))]);
  if (!t.now || !sw?.on || sw.version === t.now.version) throw conflict(`${t.title} has no version that waits.`);
  if (t.now.version !== read.version || t.now.mark !== read.mark) throw conflict(`The runtime runs version ${t.now.version} of ${t.title} now, not the one you read. Load the page again.`);
  if (!sw.copy) throw conflict(`The version of ${t.title} everyone has was turned on before the hub kept it, so there is nothing to compare with. Turn the new one on for everyone.`);
  await startTrial(ctx.db, p.orgId, p.userId, { kind: 'tools', name, new: { copy: t.now }, was: { copy: sw.copy } });
  await told(ctx, p.orgId, p.userId, 'sprout.trial.start', name, { version: t.now.version, was: sw.version }, p);
}

/** Says yes to a waiting version of an agent for everyone, and keeps the one before it to go back to. */
export async function giveAgent(ctx: AppContext, p: Principal, name: string, read: { readonly version: number; readonly mark: string }): Promise<void> {
  mayAct(p);
  const was = (await templateNamed(ctx.db, p.orgId, name)).approved;
  const t = await approveTemplate(ctx, p, name, read);
  if (was && t.approved) await keepGiven(ctx.db, p.orgId, p.userId, { kind: 'agent', name, new: { copy: bare(t.approved) }, was: { copy: bare(was) } });
}
const bare = ({ version, mark, reaches, facts }: Copy): Copy => ({ version, mark, reaches, facts });

/** Puts one side of a trial in use for everyone. */
async function use(ctx: AppContext, orgId: string, t: Pick<Trial, 'kind' | 'name'>, side: Tried, by: string | null): Promise<void> {
  if (t.kind === 'model') return keepModel(ctx, orgId, side.model!);
  if (t.kind === 'rules') {
    if (side.version && !(await layerVersion(ctx.db, orgId, ESTATE, side.version))) throw conflict(`Version ${side.version} of your rules is gone.`);
    // Version 0 is an organization that had written none.
    if (side.version) return useLayer(ctx.db, orgId, ESTATE, side.version);
    await ctx.db.query("update sprout_layers set state = 'past' where org_id = $1 and workspace_id is null and persona is null and domain is null and state = 'live'", [orgId]);
    return;
  }
  const c = side.copy!;
  if (t.kind === 'tools') return ctx.db.transaction((tx) => useCopy(tx, orgId, t.name, c, by));
  await ctx.db.query('update agent_templates set approved_version = $3, approved_mark = $4, approved_reaches = $5, approved_facts = $6, approved_by = $7, approved_at = now() where org_id = $1 and name = $2', [orgId, t.name, c.version, c.mark, c.reaches, JSON.stringify(c.facts), by]);
}

async function told(ctx: AppContext, orgId: string, who: string | null, what: string, target: string, details: Record<string, unknown>, p?: Principal): Promise<void> {
  if (who) await audit(ctx.db, ctx.log, { orgId, who, what, surface: p?.surface ?? 'system', target: `sprout/${target || 'rules'}`, details });
  ctx.log.info(what, { orgId, target, ...details });
}

/** Gives a version on trial to everyone. */
export async function giveTrial(ctx: AppContext, p: Principal, id: string): Promise<Trial> {
  mayAct(p);
  const t = await endTrial(ctx.db, p.orgId, id, 'given', p.userId);
  await use(ctx, p.orgId, t, t.new, p.userId);
  await told(ctx, p.orgId, p.userId, 'sprout.trial.give', t.kind, { trial: id }, p);
  return t;
}

/** Goes back: ends a trial that is on, or takes the last version given back for everyone. */
export async function goBack(ctx: AppContext, p: Principal, id: string): Promise<Trial> {
  mayAct(p);
  const row = [...(await trialsOn(ctx.db, p.orgId)), ...(await trialsPast(ctx.db, p.orgId))].find((t) => t.id === id);
  if (!row) throw notFound(`version ${id}`);
  if (row.state === 'on') {
    const t = await endTrial(ctx.db, p.orgId, id, 'back', p.userId);
    await told(ctx, p.orgId, p.userId, 'sprout.trial.back', t.kind, { trial: id }, p);
    return t;
  }
  if (row.state === 'back') throw conflict('That one was taken back already.');
  const newer = (await trialsPast(ctx.db, p.orgId)).find((t) => t.kind === row.kind && t.name === row.name && t.state === 'given');
  if (newer?.id !== id) throw conflict('A newer version was given since. Go back from that one.');
  await maybe(ctx.db, "update sprout_trials set state = 'back', ended_by = $3, ended_at = now() where org_id = $1 and id = $2 and state = 'given' returning id", [p.orgId, id, p.userId]);
  await use(ctx, p.orgId, row, row.was, p.userId);
  await told(ctx, p.orgId, p.userId, 'sprout.trial.back', row.kind, { trial: id }, p);
  return row;
}

/** Goes back to an earlier version of the organization's instructions for everyone; the one that was live stays to go back to. */
export async function goBackRules(ctx: AppContext, p: Principal, version: number): Promise<void> {
  mayAct(p);
  const was = await estateLayer(ctx.db, p.orgId);
  if (was.version === version) throw conflict(`Version ${version} is the one in use.`);
  await use(ctx, p.orgId, { kind: 'rules', name: '' }, { version }, p.userId);
  await keepGiven(ctx.db, p.orgId, p.userId, { kind: 'rules', new: { version }, was: { version: was.version } });
  await told(ctx, p.orgId, p.userId, 'sprout.rules.back', 'rules', { version, was: was.version }, p);
}

/** Whether a trial had the days and the answers the rollout asks for. */
export const hadEnough = (t: Trial, answers: number, r: { readonly pilot_days: number; readonly pilot_answers: number }, now = Date.now()): boolean => now - t.startedAt.getTime() >= r.pilot_days * 86_400_000 && answers >= r.pilot_answers;

/** Ends the trials the rollout's own rules end: back when it fails twice as often, and to everyone when it did well and an admin said that is enough. */
export async function keepTrials(ctx: AppContext): Promise<void> {
  for (const { id: orgId } of await ctx.db.query<{ id: string }>("select distinct org_id as id from sprout_trials where state = 'on'")) {
    const { rollout } = await sproutSettings(ctx.db, orgId);
    for (const t of await trialsOn(ctx.db, orgId)) {
      const sides = await sidesOf(ctx.db, orgId, t);
      if (rollout.go_back && failsTwice(sides)) {
        await endTrial(ctx.db, orgId, t.id, 'back', null, 'bad');
        await told(ctx, orgId, null, 'sprout.trial.back', t.kind, { trial: t.id, rule: 'bad' });
      } else if (rollout.everyone === 'auto' && hadEnough(t, sides.new.answers, rollout) && didWell(sides)) {
        await endTrial(ctx.db, orgId, t.id, 'given', null, 'good');
        await use(ctx, orgId, t, t.new, null);
        await told(ctx, orgId, null, 'sprout.trial.give', t.kind, { trial: t.id, rule: 'good' });
      }
    }
  }
}
