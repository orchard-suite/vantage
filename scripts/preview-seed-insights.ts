/**
 * The preview hub's insights (VAN-3032): two cards of a finder's kind,
 * each with what Vantage saw and what to do about it, so an insight's page
 * and the Inbox's Upkeep show one a person can act on.
 */
type Call = (headers: Record<string, string>, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const body = (lead: string, saw: readonly string[], facts: readonly string[]): string => [lead, '', '## Evidence', '', ...saw.map((x) => `- ${x}`), '', '## Facts', '', ...facts.map((x) => `- ${x}`)].join('\n');

export async function seedInsights(call: Call, ada: { readonly headers: Record<string, string>; readonly email: string }, space: string, reads: { readonly trouble: string; readonly size: string }): Promise<void> {
  await call(ada.headers, 'POST', `/workspaces/${space}/documents`, { name: 'Beacon insights kind', yaml: 'title: Beacon insights\nkind: { prefix: BCNI, name: Beacon insights, base: insight }\nviews: []\n' });
  const file = (title: string, labels: Record<string, string>, text: string) => call(ada.headers, 'PUT', '/items', { kind: 'BCNI', title, owner: ada.email, labels, body: text });
  await file(
    'Small items keep taking more than one sitting',
    { detector: 'size-overrun', subject: `${reads.size}:size`, severity: 'medium', fingerprint: 'sizes-1' },
    body('Split items of size S, or change what S means here.', ['4 of the last 6 small items needed a second builder.', 'The median small item took 38 minutes. Small is 5 to 15.'], ['share: 4 of 6']),
  );
  await file(
    'An agent stopped three times on the same item',
    { detector: 'run-trouble', subject: `${reads.trouble}:runs`, severity: 'high', fingerprint: 'trouble-1' },
    body('Read what the last agent wrote, then split the item or answer what it asked.', ['Three runs in a row ended with nothing finished.', 'Each one stopped at the same step: signing in to the label printer.'], ['runs: 3']),
  );
}
