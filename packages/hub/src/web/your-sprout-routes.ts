/**
 * Your Sprout's pages (VAN-5096, VAN-5097) at /settings/sprout: the cards,
 * one page each, the writing voice and what a study of it found, and all a
 * conversation reads. A team's publishing voice sits in its space's
 * settings, where whoever reads the space reads it and its owner changes
 * it. What a person set on these pages is theirs: a reader shown the hub as
 * somebody else sees the cards with no voice behind them.
 */
import { Hono, type Context } from 'hono';
import { BUDGET } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces, requireWorkspace } from '../authz.ts';
import { sproutForm } from '../cards/form.ts';
import type { Form } from '../cards/fields.ts';
import { forbidden, notFound, unauthorized } from '../http.ts';
import { readPrefs } from '../prefs/repo.ts';
import { followedPersona } from '../sprout/persona-follow.ts';
import { fillFromDirectory } from '../sprout/admin/person.ts';
import { chatsOn, sproutSettings } from '../sprout/settings.ts';
import { personStack } from '../sprout/stack.ts';
import { stackAsked, stackPicks } from '../sprout/stack-see.ts';
import { mayChange, personVoice, teamVoice, voiceVersions, type Owner } from '../voice/store.ts';
import { studyOf } from '../voice/study.ts';
import { openCount, openSuggestions } from '../voice/suggestions.ts';
import { prefsData } from './settings-prefs-data.ts';
import { sendSettings } from './settings-send.ts';
import { spaceSettingsHref, YOUR_SPROUT } from './settings-model.ts';
import type { View } from './views.ts';
import { cardOf, readsMeter, sproutPages, sproutReadsModel, sproutSections, yourSproutModel, YOUR_SPROUT_PATH, type TeamVoiceModel } from './your-sprout.ts';
import { agentTabs, TOOLS_PATH, yourTools } from './your-tools.ts';

/** What a voice's page holds beside its words, for whoever may change it. */
async function waitsOn(ctx: AppContext, p: Principal, o: Owner, voice: Parameters<typeof openSuggestions>[3]): Promise<Pick<TeamVoiceModel, 'versions' | 'suggestions' | 'study'>> {
  const [versions, suggestions, study] = await Promise.all([voiceVersions(ctx.dbRead, p.orgId, o), openSuggestions(ctx.dbRead, p.orgId, o, voice), studyOf(ctx.dbRead, p.orgId, o)]);
  return { versions, suggestions, ...(study ? { study } : {}) };
}

/** The organization's publishing voice, as the admin Writing page and its own routes draw it. */
export async function orgVoiceModel(ctx: AppContext, p: Principal): Promise<TeamVoiceModel> {
  const o = { kind: 'org' } as const;
  const live = await teamVoice(ctx.dbRead, p.orgId, o);
  const mine = mayChange(p, o);
  return { api: '/api/v1/admin/voice', version: live.version, voice: live.voice, mine, ...(mine ? await waitsOn(ctx, p, o, live.voice) : { versions: [], suggestions: [] }) };
}

export function yourSproutPages(ctx: AppContext): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  /** The reader, where this hub runs Sprout. */
  const reader = async (c: Context<HubEnv>): Promise<{ p: Principal; form: Form }> => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    if (!chatsOn(await sproutSettings(ctx.db, p.orgId))) throw notFound('this hub runs no Sprout');
    if (!p.viewAs) await fillFromDirectory(ctx, p.orgId, p.userId);
    return { p, form: await sproutForm(ctx.dbRead, p.orgId) };
  };
  const send = (c: Context<HubEnv>, p: Principal, form: Form, at: { readonly id?: string; readonly title?: string; readonly past?: string }, view: View): Promise<Response> => {
    const title = at.title ?? sproutPages(form).find((x) => x.id === at.id)?.title ?? YOUR_SPROUT.label;
    const crumbs = title === YOUR_SPROUT.label ? [{ label: title }] : [{ label: YOUR_SPROUT.label, href: YOUR_SPROUT_PATH }, ...(at.past ? [{ label: sproutPages(form).find((x) => x.id === at.id)!.title, href: at.past }] : []), { label: title }];
    return sendSettings(ctx, c, p, { title, on: { account: 'sprout' }, crumbs, sections: sproutSections(form, at.id), view });
  };

  app.get('/settings/sprout', async (c) => {
    const { p, form } = await reader(c);
    const me = { kind: 'person', userId: p.userId } as const;
    const [prefs, stack, voice, waits] = await Promise.all([readPrefs(ctx.dbRead, p.userId), personStack(ctx, p), p.viewAs ? undefined : personVoice(ctx.dbRead, p.orgId, p.userId), p.viewAs ? 0 : openCount(ctx.dbRead, p.orgId, me)]);
    return send(c, p, form, {}, { kind: 'your-sprout', ...yourSproutModel({ form, cards: prefs['sprout.cards'], ...(voice ? { voice: voice.voice } : {}), waits, reads: readsMeter(stack, BUDGET.standing.stack) }) });
  });

  app.get(TOOLS_PATH, async (c) => {
    const { p, form } = await reader(c);
    return send(c, p, form, { id: 'tools' }, { kind: 'sprout-tools', ...(await yourTools(ctx, p)) });
  });

  app.get('/settings/sprout/reads', async (c) => {
    const { p, form } = await reader(c);
    const [who, at] = [c.req.query('who') ?? '', c.req.query('at') ?? ''];
    const [stack, picks] = await Promise.all([stackAsked(ctx, p, who, at), stackPicks(ctx, p)]);
    return send(c, p, form, { id: 'tools', title: 'What your agent reads', past: TOOLS_PATH }, { kind: 'sprout-reads', tabs: agentTabs('reads'), ...sproutReadsModel(stack, readsMeter(stack, BUDGET.standing.stack), { who, at, picks }) });
  });

  app.get('/settings/sprout/talk', async (c) => {
    const { p, form } = await reader(c);
    if (!cardOf(form, 'talk')) throw notFound('that card');
    const [prefs, followed] = await Promise.all([readPrefs(ctx.dbRead, p.userId), memberWorkspaces(ctx.dbRead, p).then((all) => followedPersona(ctx, p, new Set(all.filter((w) => w.kind !== 'personal').map((w) => w.id)), null))]);
    return send(c, p, form, { id: 'talk' }, { kind: 'sprout-talk', answers: prefs['sprout.cards'].talk ?? {}, everyone: form.everyone, ...(followed.persona ? { persona: followed.persona.name } : {}) });
  });

  const voicePage = (page: 'voice' | 'found') => async (c: Context<HubEnv>): Promise<Response> => {
    const { p, form } = await reader(c);
    if (form.off.includes('voice')) throw notFound('that card');
    if (p.viewAs) throw forbidden('only a person sees their own writing voice');
    const o = { kind: 'person', userId: p.userId } as const;
    const live = await personVoice(ctx.dbRead, p.orgId, p.userId);
    return send(c, p, form, page === 'found' ? { id: 'voice', title: 'What Sprout found', past: `${YOUR_SPROUT_PATH}/voice` } : { id: 'voice' }, { kind: 'sprout-voice', page, api: '/api/v1/me/sprout/voice', version: live.version, voice: live.voice, ...(await waitsOn(ctx, p, o, live.voice)) });
  };
  app.get('/settings/sprout/voice', voicePage('voice'));
  app.get('/settings/sprout/voice/found', voicePage('found'));

  app.get('/settings/sprout/words', async (c) => {
    const { p, form } = await reader(c);
    return send(c, p, form, { id: 'words' }, { kind: 'sprout-words', api: '/api/v1/me/prefs', prefs: await readPrefs(ctx.dbRead, p.userId) });
  });

  app.get('/settings/sprout/engine', async (c) => {
    const { p, form } = await reader(c);
    return send(c, p, form, { id: 'engine' }, { kind: 'sprout-engine', ...(await prefsData(ctx, p, false)).view });
  });

  app.get('/settings/sprout/:card', async (c) => {
    const { p, form } = await reader(c);
    const card = cardOf(form, c.req.param('card'));
    if (!card) throw notFound('that card');
    const prefs = await readPrefs(ctx.dbRead, p.userId);
    return send(c, p, form, { id: card.id }, { kind: 'sprout-card', card, answers: prefs['sprout.cards'][card.id] ?? {}, ...(card.id === 'about' ? { facts: prefs['person.facts'] } : {}) });
  });

  app.get('/settings/spaces/:workspace/voice', async (c) => {
    const p = c.get('principal');
    if (!p) throw unauthorized();
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'viewer');
    if (ws.kind !== 'team') throw notFound('only a team space has a publishing voice');
    const o = { kind: 'space', ws } as const;
    const [live, org] = await Promise.all([teamVoice(ctx.dbRead, p.orgId, o), teamVoice(ctx.dbRead, p.orgId, { kind: 'org' })]);
    const mine = mayChange(p, o);
    const space = { slug: ws.slug, name: ws.name };
    const view: TeamVoiceModel = { api: `/api/v1/workspaces/${encodeURIComponent(ws.slug)}/voice`, version: live.version, voice: live.voice, space, org: org.voice, mine, ...(mine ? await waitsOn(ctx, p, o, live.voice) : { versions: [], suggestions: [] }) };
    return sendSettings(ctx, c, p, { title: 'Publishing voice', on: { space: ws.slug }, space, crumbs: [{ label: 'Spaces you own', href: '/settings#spaces' }, { label: ws.name, href: `/w/${encodeURIComponent(ws.slug)}` }, { label: 'Settings', href: spaceSettingsHref(ws.slug) }, { label: 'Publishing voice' }], view: { kind: 'team-voice', ...view } });
  });

  return app;
}
