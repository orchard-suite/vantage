/**
 * The two reads a `vantage-hub` connector makes of the requests that cross
 * between hubs (VAN-3213), each by an item query the other hub answers
 * (VAN-3042). Its intake: the open requests there that the query names and
 * that no item here names as a ticket yet, each with its text. Its
 * answers: the items there the query names, with the requests here each
 * came from, by its ref and its came-from links.
 */
import { HttpError, type ConnectorContext } from '../../connector.ts';
import { ANSWERS_MAX, INTAKE_MAX, INTAKE_TEXT_MAX, type Answer, type Intake } from '../../hub-requests.ts';

/** The most pages of a query one read follows. */
const PAGES_MAX = 20;
const PAGE = 100;

interface Row {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly class: Answer['class'];
  readonly workspace: string;
  readonly columns?: Readonly<Record<string, string>>;
}

interface Hub {
  readonly base: string;
  readonly headers: Readonly<Record<string, string>>;
}

async function getJson<T>(ctx: ConnectorContext<unknown>, hub: Hub, path: string): Promise<T> {
  const url = `${hub.base}/api/v1${path}`;
  const res = await ctx.fetch(url, { headers: hub.headers, signal: ctx.signal });
  if (!res.ok) throw new HttpError(res.status, url, await res.text());
  return (await res.json()) as T;
}

/** Every row a query answers, page after page, up to `most`. */
async function rows(ctx: ConnectorContext<unknown>, hub: Hub, query: string, most: number): Promise<Row[]> {
  const out: Row[] = [];
  let q: string | undefined = `${query} limit: ${PAGE}`;
  for (let page = 0; q && page < PAGES_MAX && out.length < most; page++) {
    const answer: { rows: Row[]; next?: string } = await getJson(ctx, hub, `/items?query=${encodeURIComponent(q)}`);
    out.push(...answer.rows);
    q = answer.next;
  }
  return out.slice(0, most);
}

const page = (hub: Hub, r: Pick<Row, 'workspace' | 'key'>): string => `${hub.base}/w/${encodeURIComponent(r.workspace)}/work/${encodeURIComponent(r.key)}`;

/** The open requests the query names that no item here names yet (`named`), each with its text. */
export async function readIntake(ctx: ConnectorContext<unknown>, hub: Hub, query: string, named: ReadonlySet<string>): Promise<Intake[]> {
  const open = (await rows(ctx, hub, `${query} state: open columns: asker`, INTAKE_MAX + named.size)).filter((r) => !named.has(r.key)).slice(0, INTAKE_MAX);
  const out: Intake[] = [];
  for (const r of open) {
    const read: { text: string } = await getJson(ctx, hub, `/text/read?address=${encodeURIComponent(r.key)}`);
    const asker = r.columns?.['asker'];
    out.push({ key: r.key, title: r.title, url: page(hub, r), state: r.state, ...(asker && asker !== 'nobody' ? { asker } : {}), text: read.text.slice(0, INTAKE_TEXT_MAX) });
  }
  return out;
}

/** The keys a came-from column names: an item's key, or a ticket's as `connector#KEY`. */
const cameFrom = (text: string | undefined): string[] => (text && text !== 'none' ? text.split(', ').map((x) => x.slice(x.indexOf('#') + 1)) : []);

/** The items the query names, each with the requests it came from: its ref and its came-from links. */
export async function readAnswers(ctx: ConnectorContext<unknown>, hub: Hub, query: string): Promise<Answer[]> {
  const out: Answer[] = [];
  for (const r of await rows(ctx, hub, `${query} columns: ref,came-from`, ANSWERS_MAX)) {
    const ref = r.columns?.['ref'];
    const requests = [...new Set([...(ref && ref !== 'none' ? [ref] : []), ...cameFrom(r.columns?.['came-from'])])].slice(0, 50);
    if (requests.length) out.push({ key: r.key, title: r.title, url: page(hub, r), class: r.class, requests });
  }
  return out;
}
