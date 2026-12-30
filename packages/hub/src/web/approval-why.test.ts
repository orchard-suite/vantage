import { describe, expect, test } from 'bun:test';
import { planCount, reasonHtml, whyOf } from './approval-why.ts';
import { reasonPartsOf, type Planned } from '../catalog/reason-parts.ts';
import { plannedText } from '../catalog/planned-words.ts';

const plan = (lines: number): string => ['The whole plan:', '', '```', ...Array.from({ length: lines }, (_, i) => `  \x1b[32m+\x1b[0m line ${i}`), '\x1b[1mPlan:\x1b[0m 3 to add, 1 to change, 0 to destroy.', '```'].join('\n');

const grant = (act: 'add' | 'remove', who: string, on: string, extra: Record<string, unknown> = {}) => ({ act, kind: 'azurerm_role_assignment', name: `${who}_${on}`, access: { who: { title: who, icon: 'azure_managed_identities', about: 'managed identity' }, can: 'read the secrets in', on: { title: on, icon: 'azure_key_vaults', about: 'key vault' }, role: 'Key Vault Secrets User' }, ...extra });

describe('why an approval was asked, as Markdown', () => {
  test('reads the counts off a colored plan', () => {
    expect(planCount(plan(2))).toEqual({ import: 0, add: 3, change: 1, destroy: 0 });
    expect(planCount('Plan: 2 to import, 0 to add, 0 to change, 1 to destroy.')).toEqual({ import: 2, add: 0, change: 0, destroy: 1 });
    expect(planCount('Just a reason.')).toBeUndefined();
  });

  test('a record with only a Markdown reason keeps its facts on the front', () => {
    expect(whyOf('t', { reason: 'Rotate the key.' }, [['Type', 'release']])).toEqual({ facts: [['Type', 'release']], html: reasonHtml('t', 'Rotate the key.') });
    expect(whyOf('t', {})).toEqual({ facts: [], html: null });
  });
});

describe('a plan said in plain words', () => {
  test('the catalog keeps every plain word a planned thing carries, so the card can say it', () => {
    const g = grant('add', 'reader-app', 'shop-vault', { code: '+ resource', title: 't', icon: 'i', about: 'a', parts: [{ name: 'scope', how: 'replaces', title: 'scope', was: 'a', now: 'b' }] });
    const planned = { items: [{ ...g, access: { ...g.access, wide: 'whole vault', who: { ...g.access.who, id: '11111111-1111-1111-1111-111111111111', unnamed: 'Name not found' } } }], where: { name: 'prod', live: true } };
    const [part] = reasonPartsOf([{ title: 'Planned', planned }])!;
    expect(part).toEqual({ title: 'Planned', planned });
    expect(reasonPartsOf([{ title: 'Planned', planned: { items: [{ act: 'explode', name: 'x' }] } }])).toBeUndefined();
  });

  test('says the plan by what it does to whom, and by its counts when it has no plain words', () => {
    const one: Planned = { items: [grant('add', 'reader-app', 'shop-vault')] };
    expect(plannedText(one)).toBe('Lets reader-app read the secrets in shop-vault.');
    const mixed: Planned = { items: [grant('remove', 'old-app', 'shop-vault'), grant('add', 'reader-app', 'orders-vault'), { act: 'add', kind: 'azurerm_role_definition', name: 'reader', title: 'Reader', about: 'role' }] };
    expect(plannedText(mixed)).toBe('Makes 1 role, gives 1 access, and takes 1 away.');
    expect(plannedText({ items: mixed.items.map(({ act, kind, name }) => ({ act, kind, name })) })).toBe('Removes 1 and adds 2.');
  });

  test('a number never stands before a sentence sent as a kind', () => {
    expect(plannedText({ items: [{ act: 'add', kind: 'Tool', name: 'ledger', about: '1 person gains it' }] })).toBe('Makes 1 tool.');
  });

  test('names what every number counts', () => {
    const some = (act: 'remove' | 'replace' | 'change' | 'import', n: number, about: string): Planned['items'] => Array.from({ length: n }, (_, i) => ({ act, name: `${act}-${i}`, about }));
    expect(plannedText({ items: some('change', 5, 'Tool setting') })).toBe('Changes 5 tool settings.');
    expect(plannedText({ items: [...some('replace', 1, 'database'), ...some('remove', 2, 'secret'), ...some('import', 3, 'tool setting')] })).toBe('Replaces 1 database, removes 2 secrets, and takes in 3 tool settings.');
    expect(plannedText({ items: [...some('change', 1, 'secret'), ...some('change', 1, 'database')] })).toBe('Changes 2 things.');
    expect(plannedText({ items: [{ ...grant('add', 'reader-app', 'shop-vault'), act: 'replace' }] })).toBe('Replaces 1 access.');
  });

  test('says where one access holds and why, and shows the edit behind it without counting it', () => {
    const g = grant('add', 'reader-app', 'Ledger', { detail: 'Reads every account.' });
    const planned: Planned = { items: [{ ...g, access: { ...g.access, can: 'use', in: 'Chat' } }], why: 'give the readers the ledger', edits: [{ title: 'tools.yaml', says: '1 tool added', code: '   - tool: map\n+  - tool: ledger' }] };
    expect(reasonPartsOf([{ title: 'Planned', planned }])).toEqual([{ title: 'Planned', planned }]);
    const html = whyOf('t', { parts: [{ title: 'Planned', planned }] }).html!;
    expect(html).toContain('Lets reader-app use Ledger in Chat.');
    expect(html).toContain('Why: give the readers the ledger');
    expect(html).toContain('Reads every account.');
    expect(html).toContain('The edit behind it');
    expect(html).toContain('   - tool: map\n<span class="add">+  - tool: ledger</span>');
    expect(html).toContain('aria-label="Access given 1"');
    expect(html).not.toContain('class="ap-bar"');
  });

  test('nothing is lost: every fact and the whole plan text fold into the plan record', () => {
    const planned: Planned = { items: [grant('add', 'reader-app', 'shop-vault')], where: { name: 'prod' } };
    const why = whyOf('t', { parts: [{ title: 'Commit', value: 'abc123' }, { title: 'Planned', planned }, { title: 'The whole plan', text: Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n') }, 'Whoever approves gives: a ticket'] }, [['Asked by', 'user@example.com']]);
    expect(why.facts).toEqual([]);
    expect(why.planned).toBe(true);
    expect(why.where).toEqual({ name: 'prod', live: false });
    const [front, record] = why.html!.split('<details class="ap-record">');
    expect(front).toContain('Whoever approves gives: a ticket');
    for (const fact of ['Asked by', 'user@example.com', 'Commit', 'abc123', 'Types', 'azurerm_role_assignment 1', 'Show the whole plan']) expect(record).toContain(fact);
  });

  test('a long group shows its first 5 and folds the rest', () => {
    const planned: Planned = { items: Array.from({ length: 12 }, (_, i) => grant('remove', `app-${i}`, 'shop-vault')) };
    const html = whyOf('t', { parts: [{ title: 'Planned', planned }] }).html!;
    const [shown, folded] = html.split('<details class="ap-more">');
    expect(shown!.match(/class="ap-row"/g)).toHaveLength(5);
    expect(folded).toContain('Show the other 7');
    expect(folded!.match(/class="ap-row"/g)).toHaveLength(7);
  });
});
