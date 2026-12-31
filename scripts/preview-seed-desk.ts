/**
 * The preview hub's IT desk (preview-hub.ts calls it): a space whose
 * requests to reset an access are fulfilled by an action of the catalog,
 * one of them under way and one still to answer, and a stand-in for the
 * part of the catalog that binds and runs that action. The guide shows
 * both screens (guide/pages/requests.md).
 */
type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
type Person = { readonly headers: Headers; readonly email: string };

const CATALOG = 'https://catalog.example.com';
const RESET = { id: 'reset-access', title: 'Reset access', description: 'Makes a new sign-in for one system and mails it to the person.' };

const KIND = `title: IT desk
kind:
  prefix: DESK
  name: IT desk
  base: request
  labels:
    - { name: system, type: choice, title: System, choices: [Till, Stock, Payroll] }
  types:
    - { name: access-reset, title: Access reset, nature: problem, asks: [system], owner: ada@example.com, fulfilled_by: action, hint: You are locked out of a system. }
    - { name: new-laptop, title: A new laptop, nature: problem, owner: ada@example.com, fulfilled_by: action, hint: Yours is broken or too slow. }
    - { name: question, title: Question, nature: question, hint: You want an answer. }
views: []
`;

/** The catalog's part: the action, what it is bound to, and its runs, each still under way. */
export function deskEndpoint(next: typeof fetch): typeof fetch {
  let on: unknown[] = [];
  const answer = (method: string, url: URL, body: string): unknown => {
    if (url.pathname === '/v1/actions' && url.searchParams.has('on')) return { actions: on.length ? [{ ...RESET, on }] : [] };
    if (url.pathname === `/v1/actions/${RESET.id}/on`) {
      on = [...on.filter((e) => JSON.stringify(e) !== body), ...(method === 'POST' ? [JSON.parse(body)] : [])];
      return { action: RESET, on, added: true };
    }
    if (url.pathname === `/v1/actions/${RESET.id}/run`) return { id: 'reset-1', action: RESET.id, state: 'running' };
    if (url.pathname === `/v1/actions/${RESET.id}`) return { ...RESET, inputs: { item: { type: 'string', required: true }, system: { type: 'string', required: true } }, canRun: true };
    if (url.pathname === '/v1/action-runs/reset-1') return { id: 'reset-1', action: RESET.id, state: 'running', summary: null, log: [] };
    return undefined;
  };
  return Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const said = url.origin === CATALOG ? answer(init?.method ?? 'GET', url, String(init?.body ?? '')) : undefined;
      return said === undefined ? next(input, init) : Response.json(said);
    },
    { preconnect: () => undefined },
  );
}

export async function seedDesk(call: Call, ada: Person, bob: Person, cy: Person): Promise<void> {
  const space = (await call(ada.headers, 'POST', '/workspaces', { name: 'IT desk' })) as { slug: string };
  await call(ada.headers, 'POST', `/workspaces/${space.slug}/documents`, { name: 'IT desk kind', yaml: KIND });
  await call(ada.headers, 'PUT', `/kinds/${space.slug}:it-desk-kind/types/access-reset/action`, { action: RESET.id });
  const ask = async (who: Person, title: string, system: string, body: string): Promise<string> => ((await call(who.headers, 'PUT', '/items', { kind: 'DESK', title, body, labels: { type: 'access-reset', system } })) as { key: string }).key;
  const first = await ask(bob, 'I am locked out of the till', 'Till', 'It says my code is wrong. I open the north store at eight tomorrow.');
  await ask(cy, 'I cannot sign in to the stock count', 'Stock', 'It asks for a code I never got. The count is tonight.');
  await call(ada.headers, 'POST', `/items/${first}/move`, { to: 'accepted' });
}
