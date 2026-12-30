/**
 * Saving the organization's cards (org.ts): read and written at
 * `instructions/@org/cards`, by an admin's page or an agent, as one version
 * with the organization's own words. A save is live at once, or goes to the
 * pilot first and waits for an admin to give it to everyone.
 */
import { parse, stringify } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { sha256 } from '../crypto.ts';
import { badRequest, conflict, forbidden, notFound } from '../http.ts';
import { can } from '../roles.ts';
import { ESTATE, estateLayer, LAYER_MAX, saveLayer } from '../sprout/layers.ts';
import { sproutSettings } from '../sprout/settings.ts';
import { keepGiven, startTrial } from '../sprout/watch/trials.ts';
import type { ChangeResult } from '../text/change.ts';
import { checked } from './cards.ts';
import type { Answers } from './fields.ts';
import { estateTold, isOrgCard, ORG_CARD_IDS, ORG_CARDS, orgCard, orgCardAddress, type OrgCardId, type OrgCards } from './org.ts';

export const ORG_CARDS_AT = 'instructions/@org/cards';

/** Checks one card's answers: its pick, and its fields as any card's are. */
export function orgAnswers(id: OrgCardId, input: unknown): Answers {
  const card = orgCard(id);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest(`${card.title}: its answers are names and values`);
  const { pick } = card;
  const rest = Object.fromEntries(Object.entries(input).filter(([k]) => k !== pick?.id));
  const side = pick ? (input as Record<string, unknown>)[pick.id] : undefined;
  if (side !== undefined && side !== 'a' && side !== 'b') throw badRequest(`${pick!.id} is a or b`);
  // The check reads only a card's name and its fields, which both kinds of card have.
  return { ...checked({ ...card, id: 'about' }, rest), ...(side ? { [pick!.id]: side } : {}) };
}

/** Whether what is new goes to the pilot first: a pilot is named, and the rollout says so. */
export async function pilotFirst(ctx: Pick<AppContext, 'db'>, orgId: string): Promise<boolean> {
  const s = await sproutSettings(ctx.db, orgId);
  return s.rollout.pilot_first && s.waves.some((w) => w.pilot && w.who.length > 0);
}

export interface OrgSaved {
  readonly version: number;
  readonly same: boolean;
  /** It went to the pilot, and waits there. */
  readonly pilot: boolean;
}

/** Saves the words or some of the cards of the organization's own instructions, for everyone or for the pilot first. */
export async function saveEstate(ctx: AppContext, p: Principal, change: { readonly cards?: OrgCards; readonly text?: string; readonly whole?: OrgCards }, o: { readonly pilot?: boolean } = {}): Promise<OrgSaved> {
  if (!can(p, 'sprout', 'act')) throw forbidden("only a System admin changes the organization's instructions (VAN-2034)");
  const was = await estateLayer(ctx.db, p.orgId);
  const cards: OrgCards = Object.fromEntries(Object.entries(change.whole ?? { ...was.cards, ...change.cards }).filter(([, a]) => Object.keys(a).length));
  const text = change.text ?? was.text;
  const size = estateTold(cards, text).length;
  if (size > LAYER_MAX) throw badRequest(`the organization's instructions hold at most ${LAYER_MAX} characters, its cards and its own words together; these have ${size}`);
  if (o.pilot && !(await sproutSettings(ctx.db, p.orgId)).waves.some((w) => w.pilot && w.who.length)) throw conflict('there is no pilot yet: mark a wave as the pilot first, at Admin, Sprout, People and rollout');
  const saved = await saveLayer(ctx.db, p.orgId, ESTATE, text, p.userId, { cards, live: !o.pilot });
  if (saved.same) return { ...saved, pilot: false };
  if (o.pilot) await startTrial(ctx.db, p.orgId, p.userId, { kind: 'rules', new: { version: saved.version }, was: { version: was.version } });
  // The version everyone had is kept, so an admin can go back to it.
  else await keepGiven(ctx.db, p.orgId, p.userId, { kind: 'rules', new: { version: saved.version }, was: { version: was.version } });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.instructions.save', surface: p.surface, target: 'estate', details: { before: was.version || null, version: saved.version, ...(change.cards ? { cards: Object.keys(change.cards) } : {}), ...(o.pilot ? { pilot: true } : {}) } });
  return { ...saved, pilot: o.pilot === true };
}

/** The cards as text: every one, or one by its name. */
export async function orgCardsThing(ctx: AppContext, p: Principal, id: string | undefined): Promise<{ address: string; version: string; text: string }> {
  const { cards, version } = await estateLayer(ctx.db, p.orgId);
  if (id !== undefined && !isOrgCard(id)) throw notFound(`${ORG_CARDS_AT}/${id}; the cards are ${ORG_CARD_IDS.join(', ')}`);
  const help = (c: (typeof ORG_CARDS)[number]): string => [`# ${c.title}: ${c.lead}`, ...(c.pick ? [`# ${c.pick.id}: a (${c.pick.a.writes}) or b (${c.pick.b.writes})`] : []), ...c.sections.flatMap((s) => s.fields.map((f) => `# ${f.id}: ${f.label} (${f.kind === 'switch' ? 'true or false' : 'words'})`))].join('\n');
  const text = id
    ? `${help(orgCard(id as OrgCardId))}\n${stringify(cards[id as OrgCardId] ?? {}, { lineWidth: 0 })}`
    : `# The organization's cards, version ${version}. Every conversation reads them, but where: read that at ${orgCardAddress('where')} before you look something up.\n${ORG_CARDS.map((c) => `${help(c)}\n${stringify({ [c.id]: cards[c.id] ?? {} }, { lineWidth: 0 })}`).join('\n')}`;
  return { address: id ? `${ORG_CARDS_AT}/${id}` : ORG_CARDS_AT, version: (await sha256(text)).slice(0, 16), text };
}

export async function writeOrgCards(ctx: AppContext, p: Principal, id: string | undefined, text: string): Promise<ChangeResult> {
  const address = id ? `${ORG_CARDS_AT}/${id}` : ORG_CARDS_AT;
  let raw: unknown;
  try {
    raw = parse(text) ?? {};
  } catch (err) {
    throw badRequest(`${address} does not read as YAML: ${(err as Error).message}`);
  }
  if (id !== undefined && !isOrgCard(id)) throw notFound(`${address}; the cards are ${ORG_CARD_IDS.join(', ')}`);
  const all = id ? { [id]: raw } : raw;
  if (!all || typeof all !== 'object' || Array.isArray(all)) throw badRequest(`${address}: cards by name, each with its answers`);
  const cards = Object.fromEntries(
    Object.entries(all).map(([k, v]) => {
      if (!isOrgCard(k)) throw badRequest(`${address}: there is no card ${k}; the cards are ${ORG_CARD_IDS.join(', ')}`);
      return [k, orgAnswers(k, v ?? {})];
    }),
  );
  const saved = await saveEstate(ctx, p, { cards });
  return { address, status: saved.same ? 'unchanged' : 'saved', version: String(saved.version), message: saved.same ? `${address} already says that` : `saved ${address} as version ${saved.version} of the organization's instructions; every conversation that opens from now on reads it` };
}
