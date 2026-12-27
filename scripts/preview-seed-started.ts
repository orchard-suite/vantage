/**
 * The preview hub's started work (VAN-3211): what Ada asked her agent to
 * start, in her own conversation, each a go on Beacon's work in her words.
 * Two wait on her machine, one an agent works, and one waits on her
 * answer, so the item pages, Beacon's Overview, and My work show who moves
 * each at its three heights. Sam started more, one that asks Ada a
 * question, so her pages name another person.
 */
type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** Starts the Beacon items, by their place in the seed's keys, each with the words Ada said. */
export async function seedStarted(call: Call, agent: Record<string, string>, goals: { readonly machine: readonly string[]; readonly agent: readonly string[]; readonly asked: string }, sam: { readonly headers: Record<string, string>; readonly items: readonly string[] }): Promise<void> {
  const start = async (words: string, on: readonly string[], by = agent): Promise<void> => {
    for (const item of on) await call(by, 'PUT', '/items', { item, start: 'anyway', words });
  };
  await start('Ship the Desk beta', goals.machine);
  await start('Sort the spend report work', goals.agent);
  await start('Reply to the newest message', [goals.asked]);
  await start('Finish the handover', sam.items, sam.headers);
}
