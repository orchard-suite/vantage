/**
 * The preview hub's returns (preview-hub.ts calls it): a small team's work
 * by hand, in a space of its own, whose move to Done asks for fields, sets
 * one, and hands the item back to whoever asked for it. The guide shows
 * the form its board opens (guide/pages/kinds.md).
 */
type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
type Person = { readonly headers: Headers; readonly email: string };

const KIND = `title: Returns
kind:
  prefix: RTN
  name: Returns
  base: people-work
  labels:
    - { name: order, type: text, title: Order, required: true, hint: The order the shopper sent back }
    - { name: outcome, type: choice, title: Outcome, choices: [refunded, swapped, refused], hint: What the shopper got }
    - { name: blocked, type: text, title: Blocked by, hint: What it waits on }
  changes:
    moves:
      - { from: in-progress, to: done, label: finish, who: [author], needs: ["label:outcome"], form: ["label:outcome", "label:order", note], set: { blocked: null }, owner: asker }
views: []
`;

const RETURNS: readonly (readonly [title: string, order: string, state?: string])[] = [
  ['The blue kettle came back with a cracked lid', 'ORD-4410', 'in-progress'],
  ['Two lamps were sent in place of one', 'ORD-4417', 'in-progress'],
  ['The parcel from the north store never arrived', 'ORD-4421'],
  ['A shopper wants a larger coat', 'ORD-4426'],
];

export async function seedReturns(call: Call, ada: Person, sam: Person): Promise<void> {
  const space = (await call(ada.headers, 'POST', '/workspaces', { name: 'Returns desk' })) as { slug: string };
  await call(ada.headers, 'POST', `/workspaces/${space.slug}/documents`, { name: 'Returns kind', yaml: KIND });
  for (const [title, order, state] of RETURNS) {
    const { key } = (await call(ada.headers, 'PUT', '/items', { kind: 'RTN', title, owner: sam.email, labels: { order, type: 'task' } })) as { key: string };
    if (state) await call(ada.headers, 'POST', `/items/${key}/move`, { to: state });
  }
}
