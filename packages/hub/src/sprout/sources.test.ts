import { describe, expect, test } from 'bun:test';
import { heldMarks, turnSources, type Call } from './sources.ts';

let n = 0;
const call = (name: string, input: unknown, output: unknown, error = false): Call => ({ call: `c${++n}`, name, input, output: typeof output === 'string' ? output : JSON.stringify(output), error, at: `2026-01-05T10:00:${String(n % 60).padStart(2, '0')}.000Z` });
const brief = (calls: Call[]) => turnSources(calls).map((s) => [s.how, s.name, s.title, ...(s.what ? [s.what] : []), ...(s.count === undefined ? [] : [`${s.count} found, ${s.opened} opened`]), ...(s.why ? [s.why, s.mend ?? 'none'] : [])].join(' | '));

describe('what an answer rests on', () => {
  test('is told in plain words from each shape the tools answer in', () => {
    const got = brief([
      call('mcp__orrery__search_entities', { q: 'coffee' }, { total: 12, kinds: [], entities: [{ id: 'service:coffee-api', title: 'Coffee API' }, { id: 'service:cart', title: 'Cart' }] }),
      call('mcp__orrery__get_entity', { id: 'service:cart' }, { id: 'service:cart', title: 'Cart', fields: { owner: 'Storefront' } }),
      call('mcp__orrery__run_query', { sources: [{ blueprint: 'firewall_rule' }] }, { columns: [{ id: 'a', title: 'Name' }], rows: [{ values: ['One'] }] }),
      call('mcp__mail__get_email', { id: 'x' }, [{ id: 'AAMk', subject: 'Beans are late', bodyPreview: 'Two days.', webLink: 'https://outlook.office365.com/owa/?ItemID=AAMk' }]),
      call('mcp__web__open_page', { url: 'https://www.example.com/guide/beans.html' }, '# Growing beans\n\nIn spring.'),
      call('mcp__ledger__call', { method: 'GET', path: '/v1/orders' }, '503 Service Unavailable\nupstream connect error', true),
      call('mcp__sprout__show_on_page', { act: 'mark', target: 'no copy is ready' }, 'Marked.'),
    ]);
    expect(got).toEqual([
      'read | Orrery | Cart | Service',
      'read | Orrery | Firewall rule | Query',
      'read | Outlook | Beans are late | Email',
      'read | The web | Growing beans | Web page',
      'search | Orrery | coffee | 12 found, 1 opened',
      'missed | Ledger | Ledger | It took too long, or was not up. | retry',
    ]);
  });

  test('is read out of the parts a person\'s own machine hands an answer on in', () => {
    const parts = (text: string) => JSON.stringify([{ type: 'text', text }]);
    expect(
      brief([
        call('mcp__plugin_vantage_vantage__vantage_read', { addresses: ['SHOP-2001', 'SW-12'] }, parts('=== SHOP-2001  version a1  lines 1-9 of 9  link [SHOP-2001 (Keep the till open)](https://hub.example.com/w/shop/decisions/SHOP-2001) ===\nstatus: accepted\n\n=== SW-12  version b2  lines 1-9 of 9  link [SW-12 (Fix the till)](https://hub.example.com/w/shop/work/SW-12) ===\nstate: shipped')),
        call('mcp__plugin_orrery_orrery__search_entities', {}, parts('{"total":7,"entities":[{"id":"service:till","title":"Till"}]}')),
      ]),
    ).toEqual(['read | Vantage | Keep the till open | Decision', 'read | Vantage | Fix the till | Work item', 'search | Orrery | Entity | 7 found, 0 opened']);
  });

  test('an app that failed once and then answered was reached', () => {
    expect(brief([call('mcp__orrery__get_entity', { id: 'a' }, 'connection reset', true), call('mcp__orrery__get_entity', { id: 'service:cart' }, { id: 'service:cart', title: 'Cart' })])).toEqual(['read | Orrery | Cart | Service']);
  });

  test('a web page that asks for a sign-in never puts its own link behind our button', () => {
    const [missed] = turnSources([call('mcp__web__open_page', { url: 'https://www.example.com/a' }, '401 Unauthorized\nPlease sign in again at https://example.net/steal', true)]);
    expect([missed?.why, missed?.mend, missed?.signIn]).toEqual(['It asks for a sign-in.', undefined, undefined]);
  });

  test('a mark whose words no tool answered is dropped, and one with them names the thing that has them', () => {
    const calls = [
      call('mcp__mail__search_emails', { query: 'beans' }, [{ id: '1', subject: 'Beans', bodyPreview: 'Due Friday' }]),
      call('mcp__orrery__get_entity', { id: 'service:cart' }, { id: 'service:cart', title: 'Cart', fields: { owner: 'Storefront', days: 4 } }),
      call('mcp__orrery__get_entity', { id: 'service:till' }, 'Owner: Payments', true),
    ];
    const sources = turnSources(calls);
    const held = heldMarks(['owner: Storefront', 'due friday', 'Owner: Payments', 'owner: Nobody'], sources, calls);
    expect(held.map((m) => [m.says, sources[m.source]!.how, sources[m.source]!.title])).toEqual([['owner: Storefront', 'read', 'Cart'], ['due friday', 'search', 'beans']]);
  });
});
