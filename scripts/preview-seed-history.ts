/**
 * Two months the preview hub's support desk worked before today (VAN-5108
 * point 3): its tickets, each filed, answered, and solved through the hub's
 * own doors and then moved back to the days it happened on, and which one of
 * the free tickets each was when someone took it. What the numbers of the
 * desk are counted from.
 */
import type { TestApp } from '../packages/hub/src/testing.ts';
import { NOT_SOLVED, SOLVED } from '../packages/hub/src/tracking/hub-questions.ts';

type Headers = Record<string, string>;
type Call = (headers: Headers, method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;
interface Person {
  readonly headers: Headers;
  readonly email: string;
  readonly principal: { readonly userId: string };
}
type Agent = 'gus' | 'fay' | 'sam';
type Customer = 'bob' | 'cy' | 'dee' | 'eve';

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

/** What customers ask, and which list of steps it is solved by. */
const ASKED: readonly { readonly title: string; readonly type: 'problem' | 'question' | 'change'; readonly play?: number }[] = [
  { title: 'Till 1 will not open', type: 'problem', play: 0 },
  { title: 'Labels come out blank', type: 'problem', play: 1 },
  { title: 'How do I open the stock page?', type: 'question', play: 4 },
  { title: 'Till 2 is stuck shut', type: 'problem', play: 0 },
  { title: 'The card reader is slow', type: 'problem' },
  { title: 'A new clerk needs the orders page', type: 'question', play: 4 },
  { title: 'Labels print too small', type: 'problem', play: 1 },
  { title: 'Move the price list to the top', type: 'change' },
  { title: 'The drawer on till 4 sticks', type: 'problem', play: 0 },
  { title: 'The count stops at noon', type: 'problem' },
];
const WHO: readonly Customer[] = ['bob', 'dee', 'bob', 'eve', 'dee', 'cy', 'bob', 'eve'];
const HAD: readonly Agent[] = ['sam', 'gus', 'fay', 'sam', 'gus', 'sam', 'fay', 'gus', 'sam', 'fay'];

/** How many days ago each came in: fourteen in the month before, the rest since. */
const DAYS = [...Array.from({ length: 14 }, (_, i) => 58 - i * 2), ...Array.from({ length: 34 }, (_, i) => 29 - Math.floor((i * 21) / 34))];

/** The moment a stretch of the desk's own time ends: nights and Sundays do not count. */
function after(at: number, minutes: number): number {
  const local = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: 'numeric', weekday: 'short', hourCycle: 'h23', timeZone: 'America/Chicago' });
  let [t, left] = [at, minutes];
  const open = (x: number): boolean => {
    const p = Object.fromEntries(local.formatToParts(x).map((y) => [y.type, y.value]));
    return p['weekday'] !== 'Sun' && Number(p['hour']) >= 8 && Number(p['hour']) < 18;
  };
  // A step of ten minutes is exact enough for a made-up day.
  for (; left > 0; t += 10 * MINUTE) if (open(t)) left -= 10;
  while (!open(t)) t += 10 * MINUTE;
  return t;
}

export async function seedHistory(t: TestApp, call: Call, slug: string, desk: Readonly<Record<Agent, Person>>, customers: Readonly<Record<Customer, Person>>, plays: readonly { readonly id: string; readonly title: string }[]): Promise<void> {
  const db = t.ctx.db;
  const press = (who: Person): Headers => ({ 'x-forwarded-user': who.email.slice(0, who.email.indexOf('@')), 'x-forwarded-email': who.email, origin: t.ctx.config.PUBLIC_URL });
  const [space] = await db.query<{ id: string; org_id: string }>('select id, org_id from workspaces where slug = $1', [slug]);
  const filed: { readonly id: string; readonly key: string }[] = [];
  // One after the other, so each takes the same number every time.
  for (const [i] of DAYS.entries()) {
    const a = ASKED[(i * 7) % ASKED.length]!;
    const { key } = (await call(customers[WHO[i % WHO.length]!].headers, 'PUT', '/items', { kind: 'SUP', title: a.title, body: 'It started this morning.', labels: { type: a.type } })) as { key: string };
    const [row] = await db.query<{ id: string }>('select id from items where key = $1', [key]);
    filed.push({ id: row!.id, key });
  }
  const one = async (i: number): Promise<void> => {
    const { id, key } = filed[i]!;
    const a = ASKED[(i * 7) % ASKED.length]!;
    const had = HAD[i % HAD.length]!;
    const [who, customer] = [desk[had], customers[WHO[i % WHO.length]!]];
    const came = after(Date.now() - DAYS[i]! * DAY - 90 * MINUTE, 10 + ((i * 70) % 300));
    const high = i % 9 === 2;
    const late = had === 'sam' ? i % 5 === 0 : i % 11 === 1;
    const again = i % 13 === 6;
    const times: { readonly to: number; readonly at: number; readonly until: string | null }[] = [];
    const now = async (at: number, act: () => Promise<unknown>, until?: number): Promise<number> => {
      await act();
      const [e] = await db.query<{ last: string }>('select max(position)::text as last from item_events where item_id = $1', [id]);
      times.push({ to: Number(e!.last), at, until: until === undefined ? null : new Date(until).toISOString() });
      return at;
    };
    const then = (what: 'write' | 'wait') => ({ what, at: new Date(Date.now() + DAY).toISOString() });
    const note = (from: Person, text: string, next?: 'write' | 'wait') => call(press(from), 'POST', `/items/${key}/notes`, { text, audience: 'public', ...(next ? { then: then(next) } : {}) });
    await now(came, () => (high ? call(who.headers, 'PUT', '/items', { item: key, labels: { priority: 'High' } }) : Promise.resolve()));
    const took = await now(after(came, 10 + ((i * 20) % 30)), () => call(who.headers, 'PUT', '/items', { item: key, owner: who.email }));
    const said = after(took, i % 8 === 7 ? 120 : 10 + ((i * 10) % 30));
    const word = after(said, 180);
    await now(said, () => note(who, 'I have it. I will look at what changed and write you today.', 'write'), word);
    const second = late ? after(word, 20 + ((i * 35) % 120)) : after(said, 90 + ((i * 20) % 80));
    await now(second, () => note(who, 'Can you turn it off for a full minute, then on, and tell me what you see?', 'wait'), after(second, 600));
    const back = await now(after(second, 40 + ((i * 50) % 240)), () => note(customer, 'It works for a while, then it stops again.'));
    const more = after(back, 60);
    if (i % 3 === 0) await now(more, () => note(who, 'Then the part is worn. A new one is on its way, and I will call when it is there.', 'write'), after(more, 300));
    let end = await now(after(i % 3 === 0 ? more : back, 30 + ((i * 40) % 170)), () => call(press(who), 'POST', `/items/${key}/move`, { to: 'resolved', note: 'It is mended, and it works again.' }));
    if (again) {
      end = await now(after(end, 200), () => call(press(customer), 'POST', `/items/${key}/answer`, { option: NOT_SOLVED }));
      end = await now(after(end, 90), () => call(press(who), 'POST', `/items/${key}/move`, { to: 'resolved', note: 'The cable was loose too. It holds now.' }));
    }
    if (i % 4 !== 3) await now(after(end, 60), () => call(press(customer), 'POST', `/items/${key}/answer`, { option: SOLVED }));
    await db.query(
      `update item_events e set at = x.at, data = case when e.type = 'next' and x.until is not null then jsonb_set(e.data, '{step,at}', to_jsonb(x.until)) else e.data end
         from (select w."to", w.at, w.until, coalesce(lag(w."to") over (order by w.ord), 0) as since from unnest($2::bigint[], $3::timestamptz[], $4::text[]) with ordinality as w("to", at, until, ord)) x
        where e.item_id = $1 and e.position > x.since and e.position <= x."to"`,
      [id, times.map((x) => x.to), times.map((x) => new Date(x.at)), times.map((x) => x.until)],
    );
    await db.query('update item_rows set created_at = $2, state_since = $3, updated_at = $3, play = $4 where id = $1', [id, new Date(came), new Date(Math.max(...times.map((x) => x.at))), a.play === undefined ? null : JSON.stringify({ ...plays[a.play], done: [] })]);
    // Which one of the free tickets it was: most were first in line, and Sam now and then took one from further down.
    const passed = had === 'sam' ? i % 2 === 0 : i % 7 === 0;
    const other = filed[i + 1]?.id ?? filed[i - 1]!.id;
    await db.query('delete from desk_takes where item_id = $1', [id]);
    await db.query('insert into desk_takes (item_id, at, org_id, workspace_id, user_id, place, free, first_id, high_id) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)', [id, new Date(took), space!.org_id, space!.id, who.principal.userId, passed ? 2 + (i % 4) : 1, 6, passed ? other : null, passed && !high && i % 4 === 0 ? other : null]);
  };
  for (let i = 0; i < filed.length; i += 6) await Promise.all(filed.slice(i, i + 6).map((_, j) => one(i + j)));
}
