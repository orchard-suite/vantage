/**
 * Which voice a draft is in (VAN-5097). Reading a voice in a conversation
 * is kept, so the card that waits for the person's Send says which voice
 * was used and why. A message to people whose voice was never read is sent
 * back to its agent before the person sees it, with the address to read.
 * Changing the voice on a card places the reader who settled it, so the
 * next draft to them is right by itself.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces } from '../authz.ts';
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { badRequest, notFound } from '../http.ts';
import { maybe } from '../db/db.ts';
import type { HeldAct, VoiceLine } from '../sprout/contract.ts';
import { settleAct, type ActOwner } from '../sprout/acts.ts';
import { goesOut } from './message.ts';
import { chooseGroup, isBlankTeam, placePerson, type Choice, type PageKind, type PersonVoice, type Reader } from './model.ts';
import { changeVoice, personVoice, spacesWithVoice, teamVoice } from './store.ts';

type Use =
  | { readonly kind: 'person'; readonly readers: readonly Reader[]; readonly group: string }
  /** A page written in a team's voice, by slug, or the organization's with no space. */
  | { readonly kind: 'team'; readonly space?: string; readonly name: string; readonly page?: PageKind };

/** Keeps that a conversation's agent read a voice; nowhere else is there a draft to say it on. */
export async function keepUse(db: Db, p: Principal, use: Use): Promise<void> {
  if (!p.conversation) return;
  const readers = use.kind === 'person' ? use.readers.map((r) => r.address) : [];
  await db.query('insert into voice_uses (id, conversation_id, user_id, readers, body) select $1, c.id, $3, $4::text[], $5::jsonb from sprout_conversations c where c.id = $2 and c.user_id = $3', [`vus_${randomId()}`, p.conversation, p.userId, readers, JSON.stringify(use)]);
}

async function usesOf(db: Db, conversationId: string): Promise<Use[]> {
  return (await db.query<{ body: Use }>('select body from voice_uses where conversation_id = $1 order by created_at desc, id limit 30', [conversationId])).map((r) => r.body);
}

/** The groups a person may pick in a draft's place, the one it is in first out. */
const others = (v: PersonVoice, group: string): VoiceLine['others'] => v.groups.filter((g) => g.id !== group).map((g) => ({ id: g.id, name: g.name }));

const personLine = (v: PersonVoice, c: Choice): VoiceLine => ({ kind: 'person', id: c.group.id, name: c.group.name, why: c.why, ...(c.decider ? { who: c.decider.name?.split(/\s+/)[0] ?? c.decider.address } : {}), others: others(v, c.group.id) });

/** What a held call says of its voice: a line for its card, or words that send it back to its agent. */
export type Voiced = { readonly line?: VoiceLine } | { readonly refused: string };

export async function voiceOn(ctx: Pick<AppContext, 'db'>, o: ActOwner, p: Principal | undefined, tool: string, args: Readonly<Record<string, unknown>>): Promise<Voiced> {
  const goes = goesOut(tool, args);
  if (!goes || !p) return {};
  const uses = await usesOf(ctx.db, o.conversationId);
  if (goes.kind === 'page') {
    const teams = await teamsToPick(ctx, p);
    if (!teams.length) return {};
    const use = uses.find((u) => u.kind === 'team');
    if (!use) return { refused: `Nothing has gone. This is published for many, so it is written in a team's voice. Read voice/<space>/news (or /docs, /blog) for the space it is for (${teams.map((t) => t.id || 'the organization, at voice').join(', ')}), write it in that voice, and call this again.` };
    return { line: { kind: 'team', id: use.space ?? '', name: use.name, why: 'It goes to many readers, so the team speaks.', others: teams.filter((t) => t.id !== (use.space ?? '')) } };
  }
  const live = await personVoice(ctx.db, o.orgId, o.userId);
  if (live.version === 0 || !live.voice.use.includes(goes.channel)) return {};
  const mine = uses.filter((u): u is Extract<Use, { kind: 'person' }> => u.kind === 'person');
  // A reply and a chat post name nobody in the call, so they are for whoever the voice was last read for.
  const readers = goes.readers.length ? goes.readers : (mine[0]?.readers ?? []);
  const told = new Map(mine.flatMap((u) => u.readers.map((r) => [r.address, r] as const)).reverse());
  const c = chooseGroup(live.voice, readers.map((r) => ({ ...told.get(r.address), ...r, name: r.name ?? told.get(r.address)?.name, title: told.get(r.address)?.title })));
  const missing = readers.filter((r) => !told.has(r.address));
  if (!readers.length || missing.length || !mine.some((u) => u.group === c.group.id)) {
    const [to, cc] = [readers.filter((r) => !r.copied), readers.filter((r) => r.copied)].map((l) => l.map((r) => r.address).join(','));
    return { refused: `Nothing has gone. Your person keeps a writing voice for this, and it was not read for these readers. Read voice/@me/for/${to || '<the addresses of the people on it>'}${cc ? `/cc/${cc}` : ''}, write the message in that voice, and call this again.` };
  }
  return { line: personLine(live.voice, c) };
}

/** The voices a published page may be in: the organization's, and each team's that has one, among the spaces the person belongs to. */
async function teamsToPick(ctx: Pick<AppContext, 'db'>, p: Principal): Promise<{ id: string; name: string }[]> {
  const spaces = (await memberWorkspaces(ctx.db, p)).filter((w) => w.kind !== 'personal');
  const [own, org] = await Promise.all([spacesWithVoice(ctx.db, p.orgId, spaces.map((w) => w.id)), teamVoice(ctx.db, p.orgId, { kind: 'org' })]);
  return [...spaces.filter((w) => own.has(w.id)).map((w) => ({ id: w.slug, name: w.name })), ...(isBlankTeam(org.voice) ? [] : [{ id: '', name: 'The organization' }])];
}

/**
 * The person picked another voice on a card. In their own voice, the
 * reader who settled it moves to the group they picked, with every reader
 * who would still make it a more careful one; the draft is dropped, and
 * the answer is what to ask Sprout for next.
 */
export async function changeOn(ctx: AppContext, p: Principal, o: ActOwner, act: string, to: string): Promise<{ readonly say: string }> {
  const row = await maybe<{ tool: string; args: Record<string, unknown>; body: HeldAct }>(
    ctx.db,
    `select a.tool, a.args, (select e.body->'body' from sprout_events e where e.conversation_id = a.conversation_id and e.body->>'kind' = 'act.held' and e.body->>'act' = a.id order by e.seq desc limit 1) as body
       from sprout_acts a where a.id = $1 and a.conversation_id = $2 and a.user_id = $3 and a.state = 'waiting'`,
    [act, o.conversationId, o.userId],
  );
  const line = row?.body?.voice;
  if (!row || !line) throw notFound('a draft that waits here with a voice');
  const next = line.others.find((x) => x.id === to);
  if (!next) throw badRequest(`pick one of ${line.others.map((x) => x.name).join(', ')}`);
  let say: string;
  if (line.kind === 'team') {
    say = `Write that page again in ${next.id ? `${next.name}'s` : "the organization's"} voice (voice/${next.id ? `${next.id}/news` : ''}).`.replace('voice/)', 'voice)');
  } else {
    const uses = await usesOf(ctx.db, o.conversationId);
    const told = new Map(uses.flatMap((u) => (u.kind === 'person' ? u.readers.map((r) => [r.address, r] as const) : [])).reverse());
    const goes = goesOut(row.tool, row.args);
    const named = goes?.kind === 'message' && goes.readers.length ? goes.readers : ((uses.find((u) => u.kind === 'person') as Extract<Use, { kind: 'person' }> | undefined)?.readers ?? []);
    const readers = named.map((r) => ({ ...told.get(r.address), ...r, name: r.name ?? told.get(r.address)?.name, title: told.get(r.address)?.title }));
    const moved: string[] = [];
    await changeVoice(ctx, p, { kind: 'person', userId: p.userId }, (v) => {
      let voice = v as PersonVoice;
      // Each pass moves the reader who settles it; it ends, since each reader moves once.
      for (let i = 0; i < readers.length; i++) {
        const c = chooseGroup(voice, readers);
        if (c.group.id === to || !c.decider) break;
        moved.push(c.decider.name ?? c.decider.address);
        voice = placePerson(voice, { name: c.decider.name ?? c.decider.address, ...(c.decider.address.includes('@') ? { email: c.decider.address } : {}) }, to);
      }
      return voice;
    });
    say = `Write that again in my ${next.name} voice.${moved.length ? ` ${moved.join(' and ')} ${moved.length === 1 ? 'is' : 'are'} in ${next.name} now.` : ''}`;
  }
  await settleAct(ctx, o, act, false);
  return { say };
}
