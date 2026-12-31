/**
 * A dark spot (VAN-0004): a part of the estate with no page, no evidence,
 * no owner, or one person who ever changed it. One finding for each
 * diagram, which names its boxes, each repository, and each area. Its acts
 * are to have an agent draft the page from the code, to name an owner, or
 * to say why not. A person holds a few at a time. Once nothing is missing
 * the hub ends it itself.
 */
import type { Detector, Evidence, Finding } from '../detector.ts';
import type { Lacks } from '../../estate/measure.ts';
import { DARK_SPOT, lackingOf, ownerless, spotFacts, spotSubject, type DarkSpot } from '../../estate/spots.ts';

/** How many a person holds at once. */
export const SPOTS_EACH = 5;
/** How many boxes one finding names. */
const NAMED = 10;

const boxes = (n: number): string => (n === 1 ? '1 box' : `${n} boxes`);

/** What one part lacks, as a person says it. */
function lacks(name: string, x: Lacks): string {
  const none = [...(x.page ? ['no page'] : []), ...(x.evidence ? ['no evidence'] : [])];
  if (!none.length) return `Every commit Vantage has seen on ${name} is from ${x.one ?? 'one person'}`;
  return `${name} has ${none.join(' and ')}${x.one ? `, and every commit Vantage has seen on it is from ${x.one}` : ''}`;
}

function title(x: DarkSpot): string {
  const t = x.thing;
  const n = lackingOf(t);
  if (t.kind === 'diagram') {
    if (n.page) return `${boxes(n.page)} in ${t.name} ${n.page === 1 ? 'has' : 'have'} no page`;
    if (n.evidence) return `${boxes(n.evidence)} in ${t.name} ${n.evidence === 1 ? 'names' : 'name'} no code`;
    if (n.one) return `Only one person has changed the code of ${boxes(n.one)} in ${t.name}`;
  } else {
    if (t.page) return `No page explains ${t.name}`;
    if (t.evidence) return `No page or diagram of ${t.name} names its code`;
    if (t.one) return `Only ${t.one} has changed ${t.name}`;
  }
  return `Nobody owns ${t.name}`;
}

function evidence(x: DarkSpot): Evidence[] {
  const t = x.thing;
  const nobody = ownerless(t) ? [{ line: `Nobody is named to answer for ${t.name}`, address: t.kind === 'diagram' ? t.address : `${x.workspace}#coverage` }] : [];
  if (t.kind !== 'diagram') return [...(lackingOf(t).page + lackingOf(t).evidence + lackingOf(t).one ? [{ line: lacks(t.name, t), address: t.kind === 'area' ? `scopes/${t.key}` : t.key }] : []), ...nobody];
  const rest = t.gaps.length - NAMED;
  // The boxes that lack the most are named first.
  const most = (g: Lacks): number => (g.page ? 4 : 0) + (g.evidence ? 2 : 0) + (g.one ? 1 : 0);
  return [...[...t.gaps].sort((a, b) => most(b) - most(a)).slice(0, NAMED).map((g) => ({ line: lacks(g.name, g), address: `${t.address}#${g.id}` })), ...(rest > 0 ? [{ line: `${rest} more`, address: `${x.workspace}#coverage` }] : []), ...nobody];
}

/** What an agent does to draft what is missing, from the code. */
function draft(x: DarkSpot): string {
  const t = x.thing;
  const end = 'Say only what the code says, tie each claim to its files and commit (guide#evidence-and-what-may-be-stale), and never confirm the page: its owner reads it and does. The insight ends by itself once nothing is missing.';
  if (t.kind === 'diagram') return `Draft it: read \`${t.address}\`, and the files its evidence names${t.repository ? ` in ${t.repository}` : ''}; find the code of a box that names none, and tie the box to it. Write or extend a page in the same document that names each box above as \`[[<box>]]\` and says what it is for, what it needs, and how it fails. ${end}`;
  if (t.kind === 'repository') return `Draft it: read ${t.key}, then write a document in \`${x.workspace}\` with \`docs: { kind: system, repository: ${t.key} }\`: a diagram of its parts, and a page that says what it is for, how it runs, and how to change it. ${end}`;
  return `Draft it: read what \`scopes/${t.key}\` holds, its repositories, and its records, then write a page in \`${x.workspace}\` that says what ${t.name} is for, what it runs, and where to read about each part. ${end}`;
}

function found(x: DarkSpot): Finding {
  const t = x.thing;
  const n = lackingOf(t);
  const writes = n.page + n.evidence > 0;
  const name = ownerless(t);
  const ways = [...(writes || n.one ? ['Have an agent draft the page from the code'] : []), ...(name ? [`${writes || n.one ? 'name' : 'Name'} an owner`] : []), 'say why it is fine'];
  return {
    subject: spotSubject(t),
    scope: x.scope,
    title: title(x),
    lead: `${ways.length > 1 ? `${ways.slice(0, -1).join(', ')}, or ${ways.at(-1)!}` : ways[0]!}.`,
    severity: 'low',
    evidence: evidence(x),
    facts: spotFacts(t),
    ...(t.owner?.kind === 'user' ? { owner: t.owner.id } : {}),
    home: { workspaceId: x.workspaceId, apart: x.apart },
    acts: [
      ...(writes || n.one ? [draft(x)] : []),
      ...(t.kind === 'area' ? [] : [`Name an owner, when a person says who: \`vantage_patch {"edits":[{"address":"${x.workspace}#coverage","op":"set","path":"${t.kind === 'diagram' ? t.address.split('/')[1] : t.key}","value":"<their email>"}]}\`.`]),
      'Say why it is fine: dismiss it with the reason. It comes back only when what is missing changes a good deal.',
    ],
  };
}

export const darkSpot: Detector = {
  id: DARK_SPOT,
  about: 'a part of the estate has no page, no evidence, no owner, or one person who ever changed it',
  endsWhenGone: 'reason',
  detect(f) {
    const held = new Map<string, number>();
    return f.darkSpots.flatMap((x) => {
      const who = x.thing.owner?.id ?? '';
      const n = (held.get(who) ?? 0) + 1;
      held.set(who, n);
      return n > SPOTS_EACH ? [] : [found(x)];
    });
  },
};
