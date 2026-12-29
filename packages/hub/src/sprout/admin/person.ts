/**
 * What an admin does for one person whose Sprout is stuck or bare
 * (VAN-5021 point 19): end what it is doing and keep every chat, and fill
 * in what the person left blank on their About me card. The admin is never
 * shown what is there. A person's team and manager are filled in once from
 * the directory the same way, before they first use Sprout.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { audit } from '../../audit.ts';
import { checked, cardIn, NAME } from '../../cards/cards.ts';
import type { Answers } from '../../cards/fields.ts';
import { sproutForm } from '../../cards/form.ts';
import { maybe } from '../../db/db.ts';
import { conflict, notFound } from '../../http.ts';
import { readPrefs, writePrefs } from '../../prefs/repo.ts';
import { endConversation } from '../end-conversation.ts';
import { sproutSettings } from '../settings.ts';
import { tell } from './tell.ts';

export interface Helped {
  readonly id: string;
  readonly email: string | null;
  readonly signed: boolean;
}

export async function helped(ctx: AppContext, orgId: string, id: string): Promise<Helped> {
  const who = await maybe<Helped>(ctx.db, 'select id, lower(email) as email, pending_since is null as signed from users where org_id = $1 and id = $2 and disabled_at is null', [orgId, id]);
  if (!who) throw notFound('that person');
  return who;
}

/** Ends whatever a person's own chats are in the middle of. Every chat stays, and the next message starts clean. */
export async function startFresh(ctx: AppContext, p: Principal, id: string): Promise<number> {
  await helped(ctx, p.orgId, id);
  const open = await ctx.db.query<{ id: string; turn: string | null }>("select c.id, h.turn from sprout_conversations c join sprout_hosted h on h.conversation_id = c.id where c.org_id = $1 and c.user_id = $2 and c.job_run is null and (h.state <> 'closed' or h.turn is not null)", [p.orgId, id]);
  for (const c of open) await endConversation(ctx, p.orgId, { id: c.id, user_id: id, turn: c.turn });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.person.fresh', surface: p.surface, target: `user:${id}`, details: { ended: open.length } });
  return open.length;
}

const isBlank = (v: unknown): boolean => v === undefined || v === '' || (Array.isArray(v) && !v.length);

/** Fills the blanks of a person's About me card, and leaves every answer they gave. Answers the fields it filled. */
async function fillAbout(ctx: AppContext, orgId: string, userId: string, input: Answers): Promise<string[]> {
  const cards = (await readPrefs(ctx.db, userId))[NAME];
  const was = cards.about ?? {};
  const add = Object.fromEntries(Object.entries(checked(cardIn(await sproutForm(ctx.db, orgId), 'about'), input)).filter(([k]) => isBlank(was[k])));
  const filled = Object.keys(add);
  if (filled.length) await writePrefs(ctx.db, userId, { [NAME]: { ...cards, about: { ...was, ...add } } }, 'admin');
  return filled;
}

/** An admin sets up Your Sprout for a person, who is told and can change it back. */
export async function setUpFor(ctx: AppContext, p: Principal, id: string, input: Answers): Promise<void> {
  await helped(ctx, p.orgId, id);
  if (!Object.keys(input).length) throw conflict('Write at least one of them.');
  const filled = await fillAbout(ctx, p.orgId, id, input);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.person.setup', surface: p.surface, target: `user:${id}`, details: { offered: Object.keys(input) } });
  if (filled.length) await tell(ctx, p.orgId, id, 'An admin filled in Your Sprout for you', { text: 'An admin filled in part of your About me card, so Sprout knows more about your work. Read it, and change whatever is not right.', link: { label: 'Open About me', href: `${ctx.config.PUBLIC_URL}/settings/sprout/about` } });
}

/** Fills in a person's team and manager from the directory, once, where they never saved a card and the organization does this. */
export async function fillFromDirectory(ctx: AppContext, orgId: string, userId: string): Promise<void> {
  if (!(await sproutSettings(ctx.db, orgId)).rollout.fill_answers) return;
  if (await maybe(ctx.db, 'select 1 as kept from person_prefs where user_id = $1 and name = $2', [userId, NAME])) return;
  const known = await maybe<{ boss: string | null; email: string | null; teams: string | null }>(
    ctx.db,
    `select m.display_name as boss, lower(m.email) as email, (select string_agg(t.name, ', ' order by t.name) from team_members x join teams t on t.id = x.team_id where x.user_id = u.id) as teams
       from users u left join person_managers pm on pm.user_id = u.id and pm.org_id = u.org_id left join users m on m.id = pm.manager_id and m.disabled_at is null where u.org_id = $1 and u.id = $2 limit 1`,
    [orgId, userId],
  );
  if (!known?.boss && !known?.teams) return;
  await fillAbout(ctx, orgId, userId, { ...(known.boss ? { boss: [{ name: known.boss, ...(known.email ? { email: known.email } : {}) }] } : {}), ...(known.teams ? { team: known.teams } : {}) });
}
