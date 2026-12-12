/**
 * The preview's goals above and beside the Beacon team's (VAN-5054): the
 * company's goal in Acme's space, the department's two in Technology's,
 * and one each of the Platform and Payments teams, so the Goals place
 * shows lines three scopes deep and a switch with every level of the
 * tree. Seeded through the hub's API, like the rest of the preview.
 */
type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

interface Person {
  readonly headers: Headers;
  readonly email: string;
}

const kindYaml = (name: string, prefix: string): string => `title: ${name} goals\nkind: { prefix: ${prefix}, name: ${name} goals, base: goal }\nviews: []\n`;

/** `top` is the Beacon team's goal at the head of its own line; it goes under the department's. */
export async function seedGoalLines(call: Call, people: { readonly ada: Person; readonly sam: Person; readonly bob: Person; readonly cy: Person; readonly dee: Person }, spaces: { readonly acme: string; readonly technology: string; readonly platform: string; readonly payments: string }, top: string, year: number): Promise<void> {
  const { ada, sam, bob, cy, dee } = people;
  await call(ada.headers, 'POST', `/workspaces/${spaces.acme}/documents`, { name: 'Acme goals kind', yaml: kindYaml('Acme', 'AGL') });
  await call(ada.headers, 'POST', `/workspaces/${spaces.technology}/documents`, { name: 'Technology goals kind', yaml: kindYaml('Technology', 'TGL') });
  await call(ada.headers, 'POST', `/workspaces/${spaces.platform}/documents`, { name: 'Platform goals kind', yaml: kindYaml('Platform', 'PGL') });
  await call(sam.headers, 'POST', `/workspaces/${spaces.payments}/documents`, { name: 'Payments goals kind', yaml: kindYaml('Payments', 'PYG') });
  const goal = async (by: Person, kind: string, title: string, owner: Person, labels: Record<string, string | number>, value?: number): Promise<string> => {
    const made = (await call(by.headers, 'PUT', '/items', { kind, title, owner: owner.email, labels: { year, ...labels } })) as { key: string };
    if (value !== undefined) await call(by.headers, 'POST', `/items/${made.key}/measure`, { value, note: 'Read from the weekly report.' });
    // Agreed, so it reads as a goal under way.
    await call(by.headers, 'POST', `/items/${made.key}/move`, { to: 'active' });
    return made.key;
  };
  const under = (by: Person, key: string, target: string, share: number): Promise<unknown> => call(by.headers, 'POST', `/items/${key}/links`, { rel: 'part-of', target, share });

  const company = await goal(ada, 'AGL', 'Shoppers trust every price on the shelf', dee, {});
  const prices = await goal(ada, 'TGL', 'Prices are right in every channel', cy, {});
  const nights = await goal(ada, 'TGL', 'The platform runs a month with no page at night', cy, {});
  await under(ada, prices, company, 60);
  await under(ada, nights, company, 40);
  await under(ada, top, prices, 70);
  const refunds = await goal(sam, 'PYG', 'Refunds settle the same day', sam, { baseline: 0, target: 100, unit: 'percent of refunds' }, 55);
  // Ada links it: she reads the department's space, which Sam does not.
  await under(ada, refunds, prices, 30);
  const deploys = await goal(ada, 'PGL', 'A deploy never wakes anyone', bob, { baseline: 9, target: 0, unit: 'pages a month' }, 3);
  const alerts = await goal(ada, 'PGL', 'Every alert names its runbook', bob, { baseline: 0, target: 40, unit: 'alerts' }, 31);
  await under(ada, deploys, nights, 50);
  await under(ada, alerts, nights, 50);
}
