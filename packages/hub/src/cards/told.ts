/**
 * What a person's cards and voices put in every session of theirs
 * (VAN-5096, VAN-5097): the words of the cards read always, then one line
 * for each thing that is read only when a job needs it, with its address.
 * A card or a voice that says nothing is not named, so a blank one costs
 * no words.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces } from '../authz.ts';
import type { Prefs } from '../prefs/model.ts';
import { isBlankTeam } from '../voice/model.ts';
import { personVoice, spacesWithVoice, teamVoice } from '../voice/store.ts';
import { alwaysText, cardsOf, cardText, type CardId, type Form } from './fields.ts';
import { sproutForm, VOICE_CARD } from './form.ts';

/** Where a card is read, as an address. */
export const cardAddress = (id: CardId): string => `instructions/@me/cards/${id}`;

/** What a card is read before, for each read only when a job needs it. */
const BEFORE: Partial<Record<CardId, string>> = {
  mail: 'you sort, archive, or sum up their mail',
  work: 'you file work for them or report on their work',
};

/** The lines that say where the rest is read, for what says something. */
export function pointers(form: Form, cards: Prefs['sprout.cards'], voice: { readonly person: boolean; readonly spaces: readonly string[]; readonly org: boolean }): string[] {
  const out = cardsOf(form).flatMap((c) => (c.when === 'needed' && cardText(c, cards[c.id], form) ? [`- Before ${BEFORE[c.id] ?? 'work it is about'}: ${cardAddress(c.id)}`] : []));
  if (voice.person) out.push('- Before you write mail or a chat as them: voice/@me/for/<to addresses, by commas>, with /cc/<copied> after it. It is their voice for those readers. Say which voice you used when you show a draft.');
  if (voice.spaces.length || voice.org) out.push(`- Before you write a page, a blog post, or news many will read: voice/<space>/docs, /blog, or /news${voice.spaces.length ? ` (${voice.spaces.join(', ')} ${voice.spaces.length === 1 ? 'has its own' : 'have their own'}; another space reads the organization's)` : ''}. A published page is in the team's voice, not theirs.`);
  return out;
}

/** The lines the hub itself adds for this person, one for each thing read only when a job needs it. */
export async function pointersTold(ctx: AppContext, p: Principal, prefs: Prefs): Promise<{ readonly form: Form; readonly lines: readonly string[] }> {
  const [form, mine, org, spaces] = await Promise.all([sproutForm(ctx.db, p.orgId), personVoice(ctx.db, p.orgId, p.userId), teamVoice(ctx.db, p.orgId, { kind: 'org' }), memberWorkspaces(ctx.db, p)]);
  const teams = spaces.filter((w) => w.kind !== 'personal');
  const own = await spacesWithVoice(ctx.db, p.orgId, teams.map((w) => w.id));
  return { form, lines: pointers(form, prefs['sprout.cards'], { person: mine.version > 0 && !form.off.includes(VOICE_CARD), spaces: teams.filter((w) => own.has(w.id)).map((w) => w.slug).sort(), org: !isBlankTeam(org.voice) }) };
}

/** The person's cards as every session of theirs reads them; empty when they say nothing. */
export async function cardsTold(ctx: AppContext, p: Principal, prefs: Prefs): Promise<string> {
  const { form, lines } = await pointersTold(ctx, p, prefs);
  return [alwaysText(form, prefs['sprout.cards']), lines.length ? `### Read these first, only when the work needs them\n${lines.join('\n')}` : ''].filter(Boolean).join('\n\n');
}
