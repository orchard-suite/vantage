/**
 * The preview hub's orders (VAN-5049): what Ada asked her chief of staff
 * for, written by her agent into her own space, each waiting on Beacon's
 * work. One waits on her machine, one an agent works, one waits on her
 * answer, and one is done, so the order page, Beacon's Overview, and My
 * work show the one log at its three heights.
 */
type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** The orders, each with the Beacon items it waits on, by their place in the seed's keys, and where its goals run. */
export async function seedOrders(call: Call, ada: { readonly headers: Record<string, string> }, agent: Record<string, string>, goals: { readonly machine: readonly string[]; readonly agent: readonly string[]; readonly asked: string; readonly done: string }, seat: string): Promise<void> {
  const spaces = (await call(ada.headers, 'GET', '/workspaces')) as { workspaces: { slug: string; kind: string }[] };
  const own = spaces.workspaces.find((w) => w.kind === 'personal')!.slug;
  const order = async (title: string, on: readonly string[], labels: Record<string, string> = {}): Promise<void> => {
    const { key } = (await call(agent, 'PUT', '/items', { kind: `${own}/orders`, title, labels })) as { key: string };
    for (const g of on) await call(agent, 'POST', `/items/${key}/links`, { rel: 'waits-on', target: g });
  };
  await order('Ship the Desk beta', goals.machine);
  await order('Sort the spend report work', goals.agent, { seat });
  await order('Reply to the newest message', [goals.asked], { seat });
  await order('Finish the spend report', [goals.done], { seat });
}
