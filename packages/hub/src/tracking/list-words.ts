/** A lane's list in the catalog, in words: what the hub and the app both say of it. It reads nothing, so a page may load it. */
import type { LaneList } from '@vantage/model';

/** How a condition of a list reads between its field and its value. */
export const OP_WORDS = { eq: 'is', neq: 'is not', contains: 'has', exists: 'is set' } as const;

/** A list in the catalog in a few words: the contacts of each account where stage is live. */
export const listText = (l: LaneList): string => `the ${l.contacts} of each ${l.kind} in the catalog${l.filter?.length ? ` where ${l.filter.map((c) => `${c.field} ${OP_WORDS[c.op]}${c.op === 'exists' ? '' : ` ${c.value}`}`).join(' and ')}` : ''}, by ${l.address}`;
