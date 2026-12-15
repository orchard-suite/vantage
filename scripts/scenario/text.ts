/**
 * Made-up words for a scenario: titles, bodies, notes, documents with a
 * page, and decision records, each the same for the same number, so two
 * builds of one shape hold the same text. Nothing here comes from a hub.
 */

const NOUNS = ['order', 'invoice', 'refund', 'basket', 'shipment', 'coupon', 'stock', 'receipt', 'price', 'return', 'payment', 'label', 'courier', 'catalog', 'review', 'account'];
const VERBS = ['keeps', 'sends', 'checks', 'counts', 'holds', 'moves', 'prints', 'tracks', 'opens', 'closes', 'splits', 'joins'];
const PLACES = ['the shop', 'the warehouse', 'checkout', 'the front desk', 'the ledger', 'the app', 'the courier desk', 'the help desk'];

const pick = <T>(xs: readonly T[], i: number): T => xs[Math.abs(i) % xs.length]!;

/** A title of a few words, under the hub's 80 characters. */
export function title(i: number): string {
  const noun = pick(NOUNS, i);
  return `${noun[0]!.toUpperCase()}${noun.slice(1)} ${pick(VERBS, i * 7 + 3)} ${pick(NOUNS, i * 5 + 1)}s at ${pick(PLACES, i * 3)} (${i})`;
}

/** A sentence, different for each `i`. */
function sentence(i: number): string {
  return `${pick(PLACES, i)[0]!.toUpperCase()}${pick(PLACES, i).slice(1)} ${pick(VERBS, i * 3)} each ${pick(NOUNS, i * 11)} before the ${pick(NOUNS, i * 13 + 2)} ${pick(VERBS, i * 5 + 1)} it.`;
}

/** Plain prose of about `bytes` bytes, in short paragraphs. */
export function prose(i: number, bytes: number): string {
  const out: string[] = [];
  let size = 0;
  for (let n = 0; size < bytes; n++) {
    const s = sentence(i * 31 + n);
    out.push(n > 0 && n % 4 === 0 ? `\n\n${s}` : s);
    size += s.length + 1;
  }
  return out.join(' ').replace(/ \n\n/g, '\n\n');
}

/** An item's body: what it is for, and a Done when list. */
export function body(i: number, bytes: number): string {
  return `${prose(i, Math.max(80, bytes - 120))}\n\n## Done when\n\n- ${sentence(i + 1)}\n- ${sentence(i + 2)}\n`;
}

/** A document of a few boxes, the size most saved documents are, with a page of about `pageBytes` that explains it when that is more than none. The page is written in the document, so the document is whole in one version. */
export function documentText(i: number, pageBytes: number): string {
  return `title: Service ${i}
nodes:
  - id: client
    name: Client
    type: users
  - id: api
    name: API ${i}
    type: service
  - id: db
    name: Store ${i}
    type: database
  - id: queue
    name: Queue ${i}
    type: queue
relations:
  - { from: client, to: api, label: calls }
  - { from: api, to: db, label: reads }
  - { from: api, to: queue, label: sends }
views:
  - id: main
    title: Service ${i}
    include: { nodes: [client, api, db, queue] }
${pageBytes > 0 ? `  - id: overview\n    kind: doc\n    title: How It Works\n    text: |\n${pageText(i, pageBytes).replace(/^/gm, '      ').replace(/^ +$/gm, '')}` : ''}`;
}

/** The page a document carries: it names its boxes, so it covers the model. */
function pageText(i: number, bytes: number): string {
  return `# How Service ${i} Works\n\nThe [[client]] calls [[api]], which reads [[db]] and sends work to [[queue]].\n\n${prose(i, bytes)}\n`;
}

/** A decision record's words. */
export interface RecordWords {
  readonly title: string;
  readonly category: number;
  readonly decidedOn: string;
  readonly context: string;
  readonly decision: string;
  readonly consequences: string;
  readonly alternatives: readonly { readonly option: string; readonly rejected: string }[];
}

/** A decision record, in one of `categories` categories. */
export function recordWords(i: number, categories: number): RecordWords {
  return {
    title: `Service ${i} Keeps Its Orders in One Store`,
    category: i % categories,
    decidedOn: `2026-11-${String(1 + (i % 28)).padStart(2, '0')}`,
    context: prose(i, 300),
    decision: `Service ${i} keeps every order in one store, and the other list reads from it.`,
    consequences: '### Benefits\n\n- One list to count.\n\n### Costs\n\n- A move of the old list, once.',
    alternatives: [{ option: 'Keep both lists', rejected: 'Rejected: they drift apart again.' }],
  };
}
