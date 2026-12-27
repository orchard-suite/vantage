/**
 * The preview hub's started work (VAN-3211): what Ada asked her agent to
 * start, in her own conversation, each a go on Beacon's work in her words.
 * Two wait on her machine, one an agent works, and one waits on her
 * answer, so the item pages, Beacon's Overview, and My work show who moves
 * each at its three heights.
 */
type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

/** Starts the Beacon items, by their place in the seed's keys, each with the words Ada said. */
export async function seedStarted(call: Call, agent: Record<string, string>, goals: { readonly machine: readonly string[]; readonly agent: readonly string[]; readonly asked: string }): Promise<void> {
  const start = async (words: string, on: readonly string[]): Promise<void> => {
    for (const item of on) await call(agent, 'PUT', '/items', { item, start: 'anyway', words });
  };
  await start('Ship the Desk beta', goals.machine);
  await start('Sort the spend report work', goals.agent);
  await start('Reply to the newest message', [goals.asked]);
}
