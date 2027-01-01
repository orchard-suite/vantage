/**
 * What an admin changes from the Sprout section of Admin (VAN-5021 point
 * 19): its settings one at a time, who has it, what it reaches for whom,
 * which models people pick from, and one person who needs help. Every write
 * goes through the settings' own checks and audit. The versions, problems,
 * checks, and notes are in sprout-watch.ts.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { audit } from '../audit.ts';
import { isOrgCard } from '../cards/org.ts';
import { orgAnswers, pilotFirst, saveEstate } from '../cards/org-save.ts';
import { badRequest, conflict, notFound } from '../http.ts';
import { setSwitch } from '../live/switches.ts';
import { requireRoom } from '../roles.ts';
import { answerAsk } from '../sprout/admin/asks.ts';
import { giveOwnLimit, takeOwnLimit } from '../sprout/admin/own-limits.ts';
import { helped, setUpFor, startFresh } from '../sprout/admin/person.ts';
import { sendReady, sendSignIn } from '../sprout/admin/tell.ts';
import { AppRuleSchema, DAY } from '../sprout/rollout-settings.ts';
import { changeSettings, dropWave, moveToWave, patchSproutSettings, putWave } from '../sprout/settings-patch.ts';
import { sproutSettings } from '../sprout/settings.ts';
import { writeChief } from '../sprout/skills/chief.ts';
import { calledName } from '../sprout/skills/names.ts';
import { liveSkills, retireSkill } from '../sprout/skills/store.ts';
import { WEB_APP } from '../sprout/watch/act-name.ts';
import { giveModel, tryModel } from '../sprout/watch/trials-act.ts';
import { trialsOn } from '../sprout/watch/trials.ts';
import { agentTemplates, bySwitch } from '../templates/store.ts';
import { usersOf } from '../web/admin-pane/counted.ts';
import { count, people } from '../web/sprout-console/facts.ts';
import { readiness, wantSignIn } from '../web/sprout-console/ready.ts';
import { body, principal } from './common.ts';

const Refs = z.array(z.string().trim().toLowerCase().min(3).max(320)).max(500);
const Bag = z.record(z.string().min(1).max(100), z.unknown());
/** A date a form left empty is none. */
const Day = z.union([z.literal(''), z.string().regex(DAY, 'a day, such as 2026-01-12')]).optional().transform((d) => d || undefined);

const SettingsBody = z.object({ set: Bag.optional(), seat: Bag.optional() }).strict();
const WaveBody = z.object({ name: z.string().trim().min(1, 'Name the wave.').max(80), who: Refs, starts: Day, pilot: z.boolean().default(false) }).strict();
const HoldBody = z.object({ who: Refs.default([]), from: Day, to: Day, why: z.string().trim().min(1, 'Say what it is for.').max(300) }).strict();
const ChiefBody = z.union([z.object({ use: z.string().max(130) }).strict(), z.object({ text: z.string().trim().min(1, 'Write what it is told.') }).strict()]);
const RestBody = z.object({ when: z.enum(['now', 'day', 'never']), day: Day }).strict();
const MembersBody = z.object({ who: Refs.min(1, 'Pick a team or a person.'), wave: z.string().trim().max(80) }).strict();
const AppBody = z.object({ on: z.boolean().optional(), version: z.number().int().min(1).optional(), for: Refs.optional(), may: AppRuleSchema.shape.may.unwrap().optional() }).strict();
const ModelForBody = z.object({ was: Refs.default([]), who: Refs.nullable(), model: z.string().trim().min(1).max(100).optional(), lock: z.boolean().default(false) }).strict();
const Dollars = z.number().positive().nullable().optional();
const AskBody = z.object({ give: z.boolean(), daily: Dollars, monthly: Dollars }).strict();
const OwnLimitBody = z.object({ who: z.string({ error: 'Pick a person.' }).trim().min(1, 'Pick a person.').max(320), daily: Dollars, monthly: Dollars }).strict();

/** What a form's lines hold once the blank ones are gone. */
const kept = (v: unknown): unknown => (Array.isArray(v) ? v.filter((x) => typeof x !== 'string' || x.trim()) : v);
const filled = (b: Readonly<Record<string, unknown>>): Record<string, unknown> => Object.fromEntries(Object.entries(b).filter(([, v]) => v !== null && v !== '' && v !== undefined));

export function sproutAdminRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();
  const acts = (c: Parameters<typeof principal>[0]) => requireRoom(principal(c), 'sprout', 'act');
  const doc = (method: 'post' | 'put' | 'patch' | 'delete', path: string, summary: string, o: { readonly params?: string[]; readonly body?: Record<string, string> } = {}): void => reg.add({ method, path: `/admin/sprout${path}`, summary, tag: 'admin', auth: 'admin', ...o });

  doc('patch', '/settings', "Change some of Sprout's settings, each by its path in the text at sprout (limits.daily_usd), the rest left as it was", { body: { set: '{path: value}', seat: '{name, usd_month, bought, not_renewed}, written whole' } });
  app.patch('/admin/sprout/settings', async (c) => {
    const p = acts(c);
    const b = await body(c, SettingsBody);
    const set = Object.fromEntries(Object.entries(b.set ?? {}).map(([k, v]) => [k, kept(v)]));
    if (b.seat) {
      const seat = filled(b.seat);
      set['seat'] = Object.keys(seat).length ? seat : undefined;
    }
    if (!Object.keys(set).length) throw badRequest('Say what to change.');
    return c.json(await patchSproutSettings(ctx, p, set));
  });

  doc('post', '/sites', 'Block a site by its host, with its subdomains, or add it to the only sites Sprout opens', { body: { site: 'such as example.com', list: 'block, or allow for the only sites it opens' } });
  app.post('/admin/sprout/sites', async (c) => {
    const p = acts(c);
    const { site, list } = await body(c, z.object({ site: z.string().trim().min(1).max(300), list: z.enum(['allow', 'block']).default('block') }).strict());
    // People paste an address as often as a host.
    const host = site.toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '');
    return c.json(await changeSettings(ctx, p, (s) => void (s.web[list].includes(host) || s.web[list].push(host))));
  });

  doc('post', '/holds', 'Hold kept conversations from being deleted, one hold for each person named, or one for everyone; a Platform admin only', { body: { who: 'sign-in addresses, empty for everyone', from: 'the first day, or left out', to: 'the last day, or left out', why: 'the matter it is for' } });
  app.post('/admin/sprout/holds', async (c) => {
    const p = acts(c);
    const { who, from, to, why } = await body(c, HoldBody);
    if (from && to && from > to) throw badRequest('The first day is after the last.');
    return c.json(await changeSettings(ctx, p, (s) => {
      if (s.records?.mode !== 'records') throw conflict('Conversations are not kept as records now. Turn that on in Safety, then add the hold.');
      const hold = { ...(from ? { from } : {}), ...(to ? { to } : {}), why };
      s.records.holds.push(...(who.length ? who.map((person) => ({ person, ...hold })) : [hold]));
    }));
  });

  doc('post', '/waves', 'Add a wave of people who get Sprout together', { body: { name: 'its name', who: 'team:<slug> or sign-in addresses', starts: 'its first day, or left out', pilot: 'true to try what is new first' } });
  app.post('/admin/sprout/waves', async (c) => {
    const p = acts(c);
    const w = await body(c, WaveBody);
    return c.json(await changeSettings(ctx, p, (s) => {
      if (s.waves.some((x) => x.name.toLowerCase() === w.name.toLowerCase())) throw conflict(`There is a wave named ${w.name} already.`);
      putWave(s, undefined, w);
    }));
  });
  doc('put', '/waves/:name', 'Change a wave: its name, its people, its day, and whether it is the pilot', { params: ['name'], body: { name: 'its name', who: 'team:<slug> or sign-in addresses', starts: 'its first day, or left out', pilot: 'true or false' } });
  app.put('/admin/sprout/waves/:name', async (c) => {
    const p = acts(c);
    const w = await body(c, WaveBody);
    return c.json(await changeSettings(ctx, p, (s) => putWave(s, c.req.param('name'), w)));
  });
  doc('delete', '/waves/:name', 'Take a wave away; its people start when everyone else does', { params: ['name'] });
  app.delete('/admin/sprout/waves/:name', async (c) => c.json(await changeSettings(ctx, acts(c), (s) => dropWave(s, c.req.param('name')))));

  doc('put', '/everyone-else', 'Say when everyone in no wave has Sprout', { body: { when: 'now, day, or never', day: 'the day, with day' } });
  app.put('/admin/sprout/everyone-else', async (c) => {
    const p = acts(c);
    const { when, day } = await body(c, RestBody);
    if (when === 'day' && !day) throw badRequest('Pick the day.');
    return c.json(await patchSproutSettings(ctx, p, { everyone_else: when === 'day' ? day : when }));
  });

  doc('put', '/members', 'Put people and teams in a wave, or in none', { body: { who: 'team:<slug> or sign-in addresses', wave: 'its name, or empty for none' } });
  app.put('/admin/sprout/members', async (c) => {
    const p = acts(c);
    const { who, wave } = await body(c, MembersBody);
    return c.json(await changeSettings(ctx, p, (s) => who.forEach((ref) => moveToWave(s, ref, wave))));
  });

  doc('post', '/ready', 'Send each person in a wave, or everyone who has Sprout, what they still lack: their own sign-in', { body: { wave: 'its name, or left out' } });
  app.post('/admin/sprout/ready', async (c) => {
    const p = acts(c);
    const { wave } = await body(c, z.object({ wave: z.string().max(80).optional() }).strict());
    const [s, want] = await Promise.all([sproutSettings(ctx.db, p.orgId), wantSignIn(ctx.db, p.orgId)]);
    const folk = await usersOf(ctx, p.orgId, s);
    const { lacking } = readiness(wave ? folk.filter((u) => u.wave === wave) : folk.filter((u) => u.has), want);
    const sent = await sendReady(ctx, p.orgId, lacking);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.ready.send', surface: p.surface, target: 'sprout/rollout', details: { ...(wave ? { wave } : {}), lacking: lacking.length, sent } });
    // People choose which notices reach them, and the organization says whom the hub may write to.
    const missed = lacking.length - sent;
    return c.json({ sent, message: `Sent to ${wave ? count(sent) : people(sent)}.${missed ? ` ${wave ? count(missed) : people(missed)} ${missed === 1 ? 'takes' : 'take'} no notices from this hub.` : ''}` });
  });

  doc('put', '/people/:id/wave', 'Move one person to a wave, or to none', { params: ['id'], body: { wave: 'its name, or empty for none' } });
  app.put('/admin/sprout/people/:id/wave', async (c) => {
    const p = acts(c);
    const { wave } = await body(c, z.object({ wave: z.string().trim().max(80) }).strict());
    const { email } = await helped(ctx, p.orgId, c.req.param('id'));
    if (!email) throw conflict('They have no sign-in address, so no wave can name them.');
    return c.json(await changeSettings(ctx, p, (s) => moveToWave(s, email, wave)));
  });
  doc('post', '/people/:id/signin', 'Send one person the sign-in for their own tools, in their own chat', { params: ['id'] });
  app.post('/admin/sprout/people/:id/signin', async (c) => {
    const p = acts(c);
    const who = await helped(ctx, p.orgId, c.req.param('id'));
    const sent = await sendSignIn(ctx, p.orgId, who);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.person.signin', surface: p.surface, target: `user:${who.id}`, details: { sent } });
    return c.json({ sent, ...(sent ? {} : { message: 'They take no notices from this hub, so it did not reach them. Tell them yourself.' }) });
  });
  doc('post', '/people/:id/fresh', "End what one person's Sprout is doing; every chat stays", { params: ['id'] });
  app.post('/admin/sprout/people/:id/fresh', async (c) => {
    const ended = await startFresh(ctx, acts(c), c.req.param('id'));
    return c.json({ ended, ...(ended ? {} : { message: 'It was doing nothing, so there was nothing to end.' }) });
  });
  doc('put', '/people/:id/setup', "Fill in what one person left blank on their About me card; what is there is never shown", { params: ['id'], body: { role: 'what they do', team: 'who they work with most', strong: 'what they know well', new: 'what is new to them' } });
  app.put('/admin/sprout/people/:id/setup', async (c) => {
    const p = acts(c);
    const Text = z.string().trim().max(4000).optional();
    await setUpFor(ctx, p, c.req.param('id'), filled(await body(c, z.object({ role: Text, team: Text, strong: Text, new: Text }).strict())) as Record<string, string>);
    return c.json({ ok: true });
  });

  doc('put', '/apps/:app', 'Say whether Sprout reaches an app, for whom, and the most it may do there; it gives nobody an app they do not hold', { params: ['app'], body: { on: 'true or false', version: "the version of people's own tools read, to turn them on", for: 'wave:<name>, team:<slug>, or sign-in addresses; none is everyone who holds it', may: 'read, change, or reach' } });
  app.put('/admin/sprout/apps/:app', async (c) => {
    const p = acts(c);
    const id = c.req.param('app');
    const b = await body(c, AppBody);
    if (id === WEB_APP && b.on !== undefined) await patchSproutSettings(ctx, p, { 'web.on': b.on });
    const switched = b.on !== undefined && id !== WEB_APP && (await agentTemplates(ctx.db, p.orgId)).some((t) => t.name === id && t.offered && bySwitch(t));
    if (switched) await setSwitch(ctx, p, id, { on: b.on!, ...(b.version === undefined ? {} : { version: b.version }) });
    const s = await sproutSettings(ctx.db, p.orgId);
    // One the hub switches itself is off by its switch; a rule that held it back gives way when it is turned on.
    const on = id === WEB_APP || (switched && (!b.on || s.apps[id]?.on !== false)) ? undefined : b.on;
    if (on !== undefined || b.for || b.may) {
      await changeSettings(ctx, p, (x) => {
        const rule = x.apps[id] ?? AppRuleSchema.parse({});
        x.apps[id] = { ...rule, ...(on === undefined ? {} : { on }), ...(b.for ? { for: b.for } : {}), ...(b.may ? { may: b.may } : {}) };
      });
    }
    return c.json({ app: id, rule: (await sproutSettings(ctx.db, p.orgId)).apps[id] ?? null });
  });

  doc('put', '/models/start', 'Set the model every chat starts on, for whoever picked no other, tried on the pilot first where the rollout says so', { body: { model: 'the model' } });
  app.put('/admin/sprout/models/start', async (c) => {
    const p = acts(c);
    const { model } = await body(c, z.object({ model: z.string().trim().min(1, 'Pick a model.').max(100) }).strict());
    const pilot = await pilotFirst(ctx, p.orgId);
    await (pilot ? tryModel : giveModel)(ctx, p, model);
    return c.json({ ok: true, message: pilot ? 'The pilot starts on it now. Versions shows how it does.' : 'Every new chat starts on it now.' });
  });
  doc('put', '/models/for', 'Set the model some people start on, and whether they are held to it', { body: { was: 'whom the row named before, to change it', who: 'team:<slug> or sign-in addresses, null to take the row away', model: 'the model', lock: 'true to hold them to it' } });
  app.put('/admin/sprout/models/for', async (c) => {
    const p = acts(c);
    const { was, who, model, lock } = await body(c, ModelForBody);
    if (who?.length === 0) throw badRequest(was.length ? 'Pick someone, or take it away.' : 'Pick a team or a person.');
    if (who && !model) throw badRequest('Pick a model.');
    return c.json(await changeSettings(ctx, p, (s) => {
      const gone = new Set([...was, ...(who ?? [])]);
      s.people = [...s.people.filter((x) => !gone.has(x.person)), ...(who ?? []).map((person) => ({ person, model: model!, lock }))];
    }));
  });
  doc('put', '/models/:value', 'Offer a model to people, or take it out of the list they pick from', { params: ['value'], body: { on: 'true or false' } });
  app.put('/admin/sprout/models/:value', async (c) => {
    const p = acts(c);
    const { on } = await body(c, z.object({ on: z.boolean() }).strict());
    const value = c.req.param('value');
    const [s, trials] = await Promise.all([sproutSettings(ctx.db, p.orgId), trialsOn(ctx.db, p.orgId)]);
    if (!on && s.model === value) throw conflict('Every chat starts on that model. Have them start on another first.');
    if (!on && trials.some((t) => t.kind === 'model' && t.new.model === value)) throw conflict('The pilot is trying it. End the try first.');
    return c.json(await patchSproutSettings(ctx, p, { models_off: on ? [...s.modelsOff].filter((m) => m !== value) : [...new Set([...s.modelsOff, value])] }));
  });

  doc('put', '/skills/chief', "Set what the daily chief of staff follows: a skill of the organization's own, the words that come with Vantage, or new words, saved as the organization's own skill", { body: { use: 'a skill, such as estate:chief-of-staff, or empty for the one that comes with Vantage', text: 'or the words themselves' } });
  app.put('/admin/sprout/skills/chief', async (c) => {
    const p = acts(c);
    const b = await body(c, ChiefBody);
    const use = 'use' in b ? b.use : await writeChief(ctx, p, b.text);
    return c.json(await changeSettings(ctx, p, (s) => {
      if (use) s.skills.chief = use;
      else delete s.skills.chief;
    }));
  });
  doc('delete', '/skills/:name', "Take a skill of the organization's or a space's away; its versions stay", { params: ['name'] });
  app.delete('/admin/sprout/skills/:name', async (c) => {
    const p = acts(c);
    const name = c.req.param('name');
    const skill = (await liveSkills(ctx.db, p.orgId)).find((s) => calledName(s) === name);
    if (!skill || !(await retireSkill(ctx.db, p.orgId, skill.namespace, skill.name))) throw notFound(`the skill ${name}`);
    await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.skill.retire', surface: p.surface, target: `sprout/${name}`, details: { version: skill.version } });
    return c.json({ ok: true });
  });

  doc('put', '/cards/:id', "Save one of the organization's cards, for everyone or for the pilot first", { params: ['id'], body: { answers: '{field: value}', pilot: 'true to try it on the pilot first' } });
  app.put('/admin/sprout/cards/:id', async (c) => {
    const p = acts(c);
    const id = c.req.param('id');
    if (!isOrgCard(id)) throw notFound(`the card ${id}`);
    const { answers, pilot } = await body(c, z.object({ answers: Bag, pilot: z.boolean().default(false) }).strict());
    return c.json(await saveEstate(ctx, p, { cards: { [id]: orgAnswers(id, answers) } }, { pilot }));
  });

  doc('put', '/asks/:id', 'Answer a person at a limit who asked for more: a limit of their own, or not now', { params: ['id'], body: { give: 'true or false', daily: 'US dollars or null', monthly: 'US dollars or null' } });
  app.put('/admin/sprout/asks/:id', async (c) => {
    const p = acts(c);
    await answerAsk(ctx, p, c.req.param('id'), await body(c, AskBody));
    return c.json({ ok: true });
  });

  doc('put', '/limits/people', 'Give a person a limit of their own, by their address or their id; a part left out or null stays as everyone has it', { body: { who: 'their address or their id', daily: 'US dollars or null', monthly: 'US dollars or null' } });
  app.put('/admin/sprout/limits/people', async (c) => {
    const p = acts(c);
    await giveOwnLimit(ctx, p, await body(c, OwnLimitBody));
    return c.json({ ok: true });
  });

  doc('delete', '/limits/people/:user', 'Put a person back on the limit everyone has', { params: ['user'] });
  app.delete('/admin/sprout/limits/people/:user', async (c) => {
    const p = acts(c);
    await takeOwnLimit(ctx, p, c.req.param('user'));
    return c.json({ ok: true });
  });

  return app;
}
