/**
 * Which words on a request are public whoever wrote them and whatever they
 * asked (VAN-3155 point 10): the asker's own, and the note on a resolve or
 * a decline. Every other note is for the team unless its writer says it is
 * public. The answer is written on the event, so what a note was when it
 * was written never changes with the rule.
 */
import { isAgent, type Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import type { Found } from './access.ts';
import { isAsker } from './asker-shape.ts';
import type { Audience } from './audience.ts';
import { classOf, type KindDef } from './kinds.ts';
import { isRequest } from './risk.ts';

/** Whether the words are an asker's own: said in person, or by an agent of an asker who reads the request only in public and so speaks to the team for them. */
export const askersWords = (f: Pick<Found, 'item' | 'kind' | 'publicly'>, p: Pick<Principal, 'userId' | 'agent' | 'token' | 'via' | 'module'>, agent: boolean): boolean => isRequest(f.kind.definition) && !p.module && isAsker(f.item, p.userId) && (f.publicly === true || !agent);

/** Whether a move's note is public by what the move does: it resolves the request, or declines it. */
export const answersAsker = (def: KindDef, from: string, to: string): boolean => isRequest(def) && (classOf(def, to) === 'done' || def.moves.some((m) => m.from === from && m.to === to && m.label === 'decline'));

/** Who a note is for as it is written; a note on anything but a request keeps what its writer said, or nothing, which is the team. */
export function audienceOf(f: Pick<Found, 'item' | 'kind' | 'publicly'>, p: Principal, asked: Audience | undefined, to?: string): Audience | undefined {
  const def = f.kind.definition;
  if (!isRequest(def)) return asked;
  const why = askersWords(f, p, isAgent(p)) ? "the asker's own words are public" : to !== undefined && answersAsker(def, f.item.state, to) ? 'the note on a resolve or a decline answers the asker, so it is public' : undefined;
  if (why && asked === 'team') throw badRequest(`${why}; leave audience out`);
  return why ? 'public' : (asked ?? 'team');
}
