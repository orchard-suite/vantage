/**
 * The preview hub's waiting revision (preview-hub.ts calls it): an accepted
 * record an agent proposes to change, with planned work on it. The agent
 * marked one item as still right, so the Inbox card and the record's page
 * say what Accept does to each.
 */
type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

export async function seedRevision(call: Call, ada: { headers: Headers; email: string }, agent: Headers, space: string): Promise<void> {
  // Work an approval opens, so a change of ground sends it back to be planned.
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Beacon builds kind', yaml: 'title: Beacon builds\nkind: { prefix: BCB, name: Beacon builds, base: agentic-work }\nviews: []\n' });
  const { decision } = (await call(ada.headers, 'POST', '/registries/BEA/decisions', { category: 3, decidedOn: '2026-11-20', title: 'Reports go out by email each week', context: 'People asked for one place to read the week.', decision: 'Every report is sent by email at the end of the week.', consequences: 'Each report waits for Friday.', deciders: [ada.email] })) as { decision: { ref: string } };
  const planned = async (title: string, done: string): Promise<string> => {
    const { key } = (await call(ada.headers, 'PUT', '/items', { kind: 'BCB', title, owner: ada.email, body: `## Done when\n\n- ${done}\n`, labels: { size: 'small' } })) as { key: string };
    await call(ada.headers, 'POST', `/items/${key}/links`, { rel: 'decision', target: decision.ref });
    for (const to of ['shaping', 'ready']) await call(ada.headers, 'POST', `/items/${key}/move`, { to });
    return key;
  };
  await planned('Send the weekly report on Friday', 'Each reader gets the report by Friday at noon.');
  const stands = await planned('Show last week beside this week in a report', 'A report shows both weeks side by side.');
  await call(agent, 'PATCH', `/decisions/${decision.ref}`, { decision: 'Every report is on its own page, fresh each morning. Email carries only the link.', message: 'Readers open a report two days late by email, and its numbers are old by then', touches: { [stands]: 'holds' } });
}
