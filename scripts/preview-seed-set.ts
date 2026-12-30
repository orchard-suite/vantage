/**
 * The preview hub's requests that share one need (VAN-3155): three people
 * ask Beacon for three things, and the triage agent read them as one need.
 * Its picks for them stand on one card in Ada's Inbox, where one press
 * sends each asker their own answer.
 */
type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
type Headers = Record<string, string>;

export async function seedSet(call: Call, triage: Headers, asks: { readonly bob: Headers; readonly cy: Headers; readonly dee: Headers }, kinds: { readonly requests: string; readonly work: string }, owner: string): Promise<void> {
  const ask = async (who: Headers, title: string, body: string): Promise<string> => String((await call(who, 'PUT', '/items', { kind: kinds.requests, title, body, owner }))['key']);
  const first = await ask(asks.bob, 'Text me when my order is packed', 'I call the store twice to ask if I can come and get it.');
  const second = await ask(asks.cy, 'Show on the receipt when an order is ready', 'Customers stand at the desk and wait for an order nobody has packed yet.');
  const third = await ask(asks.dee, 'Print a list of packed orders each hour', 'I walk to the back of the store to see what is packed.');
  const suggest = (key: string, move: string, note: string, set: Record<string, unknown>) => call(triage, 'POST', `/items/${key}/suggest`, { move, values: { note }, why: { note: 'It is the same need.' }, set });
  await suggest(first, 'accept', 'Yes. You get a text message as soon as your order is packed.', { need: 'Nobody outside the packing room can see when an order is packed, so people call, wait, or walk over to ask.', new: { title: 'Tell everyone when an order is packed', kind: kinds.work } });
  await suggest(second, 'accept', 'Yes. The desk sees it on the order, and the customer gets a message, so nobody waits for nothing.', { with: first });
  await suggest(third, 'decline', 'No list on paper: it is old as soon as it is printed. The order itself will say when it is packed.', { with: first });
}
