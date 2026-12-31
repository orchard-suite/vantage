/**
 * The preview hub's claims (preview-hub.ts calls it): the canteen's own
 * space, which is about food and health and holds no code. Its page of
 * notes says what a trial found, a claim quotes it, a second claim rests on
 * the first, and a decision rests on the second. The notes are then
 * corrected, so the claim that quotes them, and the decision two steps up,
 * each say which reason moved. A second decision's reasons all hold.
 */
type Call = (method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const NOTES = '# What we read about salt\n\n## The trial\n\nIn the harbor trial, blood pressure fell by five points in eight weeks.\n\n## The canteen\n\nA bowl of our soup holds three grams of salt.\n';

const CLAIMS = (space: string): string => `title: Salt in the canteen
claims:
  - id: trial
    says: Less salt lowers blood pressure in adults.
    rests_on:
      - { kind: quote, from: "${space}/salt-notes#main", quote: "blood pressure fell by five points", by: Harbor Clinic, field: medicine }
      - { kind: measurement, says: "The city clinic saw the same fall in its own patients.", by: City Clinic, field: public health }
  - id: taste
    says: People finish soup with half the salt.
    rests_on:
      - { kind: test, says: "Forty people ate it for a week. The bowls came back empty.", by: The kitchen, field: cooking }
  - id: soup
    says: Half the salt in our soup is better for the staff.
    rests_on:
      - { kind: inference, from: "#claims.trial", says: "What holds for adults holds for the staff." }
      - { leaf: assumption, says: "Staff do not add the salt back at the table." }
views: []
`;

export async function seedClaims(call: Call, decider: string): Promise<void> {
  const { slug } = (await call('POST', '/workspaces', { name: 'Canteen' })) as { slug: string };
  await call('POST', `/workspaces/${slug}/registries`, { prefix: 'CAN', name: 'Canteen decisions' });
  const notes = { name: 'Salt notes', yaml: 'title: Salt notes\nviews:\n  - { id: main, kind: doc, title: Salt notes, file: pages/main.md }\n' };
  await call('POST', `/workspaces/${slug}/documents`, { ...notes, pages: { 'pages/main.md': NOTES } });
  await call('POST', `/workspaces/${slug}/documents`, { name: 'Salt in the canteen', yaml: CLAIMS(slug) });
  const record = (extra: Record<string, unknown>) => call('POST', '/registries/CAN/decisions', { category: 0, status: 'accepted', decidedOn: '2026-11-20', deciders: [decider], ...extra });
  await record({
    title: 'The soup has half the salt it had',
    context: 'Three people asked the kitchen for food with less salt. The soup is what most of the staff eat.',
    decision: 'The canteen makes its soup with half the salt.',
    consequences: '### Benefits\n\n- The meal most people eat is better for them.\n\n### Costs\n\n- The kitchen buys more herbs.',
    alternatives: [{ option: 'A second soup with no salt', rejected: 'Two pots each day, and most of the second is thrown away.' }],
    restsOn: [{ kind: 'inference', from: `${slug}/salt-in-the-canteen#claims.soup`, says: 'What is better for the staff is what the canteen is for.' }, { kind: 'test', from: `${slug}/salt-in-the-canteen#claims.taste`, says: 'Nobody sent it back.' }],
  });
  await record({
    title: 'Salt stands on every table',
    context: 'Some people want more salt than others.',
    decision: 'Each table has a salt cellar.',
    consequences: 'A person who wants more adds it.',
    restsOn: [{ kind: 'test', from: `${slug}/salt-in-the-canteen#claims.taste`, says: 'Most people add none.' }],
  });
  const address = `${slug}/salt-notes/pages/main.md`;
  const { version } = (await call('GET', `/text/read?address=${encodeURIComponent(address)}`)) as { version: string };
  await call('POST', '/text/write', { writes: [{ address, base: version, text: NOTES.replace('five points', 'two points') }] });
}
