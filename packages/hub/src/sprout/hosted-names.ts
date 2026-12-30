/**
 * What a conversation is called where its person sees it on its host
 * (ORC-0077 point 5): its own title, behind the emoji of its kind, as their
 * list on the hub shows it. The hub's title is the one both follow. A
 * rename here goes to the host, and one its person made on the host comes
 * back as the title here.
 */
import type { NamedFrame } from '@vantage/host/contract';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { chatKind, KIND_EMOJI } from './chat-kind.ts';
import { plainWords } from './chat-links.ts';
import { whose, whoseArgs } from './hosted-line.ts';
import { lock, put, type Hosted } from './hosted-row.ts';
import type { Handed } from './hosted-words.ts';
import { canAt, SHARED_HOST, type Line } from './hosts.ts';
import { titleFrom } from './instructions.ts';
import { append } from './store.ts';

/** The longest title a conversation takes. */
const TITLE_MAX = 200;

/** The title a conversation with none takes from its first message. */
export const firstTitle = (m: Pick<Handed, 'text' | 'points' | 'attachments'>): string => titleFrom(plainWords(m.text) || m.points?.subject || m.attachments?.map((a) => a.name).join(', ') || '');

/** What a start or a resume calls the conversation. `first` is the message that opens it. */
export const nameOn = (at: Pick<Hosted, 'title' | 'day' | 'works'>, first: Parameters<typeof firstTitle>[0]): { readonly name: string; readonly mark: string } => ({ name: (at.title || firstTitle(first) || 'A conversation').slice(0, TITLE_MAX), mark: KIND_EMOJI[chatKind(at)] });

/** Tells the conversation's machine what it is called now, where it was opened there and the machine shows names. */
export async function tellName(ctx: AppContext, conversationId: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const at = await lock(tx, conversationId, ctx.config.SPROUT_HOSTED_PER_PERSON);
    if (!at || at.host === SHARED_HOST || !at.title || (at.session === null && at.state === 'closed')) return;
    if (!(await canAt(tx, { orgId: at.org_id, userId: at.user_id }, at.host)).includes('names')) return;
    // Only the newest name counts: one still on its way is not worth sending.
    await tx.query("delete from sprout_host_commands where conversation_id = $1 and command ->> 'do' = 'rename'", [at.id]);
    await put(tx, at, { do: 'rename', conversation: at.id, name: at.title, mark: KIND_EMOJI[chatKind(at)] });
  });
}

/** Its person named a conversation on their machine: that is its title here too, and the machine is told it back behind its mark. */
export async function takeName(ctx: AppContext, key: Line, { named }: NamedFrame): Promise<void> {
  const title = named.name.trim().slice(0, TITLE_MAX);
  const c = title && (await maybe<{ title: string }>(ctx.db, `select c.title from sprout_conversations c where ${whose(key, 1, 'c')} and c.id = $3`, [...whoseArgs(key), named.conversation]));
  if (!c) return;
  if (c.title !== title) await append(ctx.db, named.conversation, [{ kind: 'titled', title }]);
  await tellName(ctx, named.conversation);
}
