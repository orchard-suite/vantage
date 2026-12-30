/** A Jira board's filter as an item query (VAN-3052, VAN-3042): what translates, and what stops it, said plainly. */
import { describe, expect, test } from 'bun:test';
import { parseQuery } from '../tracking/query.ts';
import { jqlQuery, type JqlPlace } from './jql.ts';

const at: JqlPlace = {
  project: 'BCN',
  states: new Map([['to do', 'to-do'], ['in progress', 'in-progress'], ['qa', 'qa']]),
  categories: new Map([['not-started', ['to-do']], ['in-progress', ['in-progress', 'qa']], ['done', ['done', 'canceled']]]),
  people: { 'acct-ada': 'ada@example.com', 'acct-bob': 'bob@example.com', 'acct-gone': null },
  parents: new Map([['BCN-1', 'BCN-1'], ['SHOP-9', 'SHOP-9']]),
  labels: new Map([
    ['client program', { label: 'program' }],
    ['project number', { label: 'project_number' }],
    ['priority', { label: 'priority', values: { Highest: 'high' } }],
  ]),
};

const q = (query: string, person = false, others: string[] = []) => ({ query, person, others });

describe('a board filter as a query (VAN-3052)', () => {
  test('the project alone is every item, and the order it asks for is the look, not the slice', () => {
    expect(jqlQuery('project = BCN ORDER BY Rank ASC', at)).toEqual(q(''));
    expect(jqlQuery('project in ("BCN") order by created DESC', at)).toEqual(q(''));
  });

  test("one person's items say so, as the reader or by the mapping's person", () => {
    expect(jqlQuery('project = BCN AND assignee = currentUser() ORDER BY Rank ASC', at)).toEqual(q('owner: me', true));
    expect(jqlQuery('project = BCN and assignee = "acct-ada"', at)).toEqual(q('owner: ada@example.com', true));
    // Jira's != leaves out the tickets with nobody, as `is not` would.
    expect(jqlQuery('project = BCN AND assignee != currentUser()', at)).toEqual(q('-owner: me -owner: none'));
    expect(jqlQuery('project = BCN AND assignee = currentUser() AND status != QA', at)).toEqual(q('owner: me -state: qa'));
  });

  test('several people come across, and one the mirror does not map is left out and said', () => {
    expect(jqlQuery('project = BCN AND assignee in (acct-ada, "acct-bob")', at)).toEqual(q('(owner: ada@example.com or owner: bob@example.com)'));
    expect(jqlQuery('assignee in (acct-ada, currentUser()) AND status = QA', at)).toEqual(q('(owner: ada@example.com or owner: me) state: qa'));
    expect(jqlQuery('assignee not in (acct-ada, acct-bob)', at)).toEqual(q('-owner: ada@example.com -owner: bob@example.com -owner: none'));
    expect(jqlQuery('assignee in (acct-ada, acct-gone, acct-new)', at)).toEqual({ ...q('owner: ada@example.com'), partly: ['2 of the 3 people it names, whom the mirror does not map'] });
    expect(jqlQuery('assignee in (acct-gone, acct-new)', at)).toEqual({ problem: 'it names 2 people, none of them anyone the mirror maps' });
    expect(jqlQuery('assignee in (acct-ada, EMPTY)', at)).toEqual({ problem: 'it asks who has no assignee (assignee in acct-ada, EMPTY), and an item here keeps the last person its ticket named' });
    // A rule asks it of items the hub keeps, where no owner means nobody.
    expect(jqlQuery('assignee is EMPTY', { ...at, live: true })).toEqual(q('owner: none'));
    expect(jqlQuery('assignee in membersOf("jira-users")', at)).toMatchObject({ problem: expect.stringContaining('membersOf') });
  });

  test('a parent is the item its ticket became, by any name Jira has for the field', () => {
    expect(jqlQuery('project = BCN AND parent = bcn-1', at)).toEqual(q('parent: BCN-1'));
    expect(jqlQuery('"Epic Link" in (BCN-1, SHOP-9)', at)).toEqual(q('(parent: BCN-1 or parent: SHOP-9)'));
    expect(jqlQuery('"Parent Link" != SHOP-9', at)).toEqual(q('-parent: SHOP-9 -parent: none'));
    expect(jqlQuery('"Epic Link" is EMPTY OR parent = BCN-1', at)).toEqual(q('(parent: none or parent: BCN-1)'));
    expect(jqlQuery('parent in (BCN-1, BCN-77)', at)).toEqual({ ...q('parent: BCN-1'), partly: ['what sits under BCN-77, which no mirror here holds yet'] });
    expect(jqlQuery('parent = BCN-77', at)).toEqual({ problem: 'it names the parent BCN-77, which no mirror here holds yet' });
  });

  test('statuses, their categories, and resolution become states', () => {
    expect(jqlQuery('project = BCN AND status in ("To Do", "In Progress")', at)).toEqual(q('state: to-do,in-progress'));
    expect(jqlQuery('project = BCN AND statusCategory != Done', at)).toEqual(q('-state: done,canceled'));
    expect(jqlQuery('project = BCN AND resolution = Unresolved', at)).toEqual(q('state: open'));
    expect(jqlQuery('project=BCN AND resolution is EMPTY', at)).toEqual(q('state: open'));
    // A status only another project's workflow has holds none of this one's items.
    expect(jqlQuery('status in (QA, Rollout)', at)).toEqual(q('state: qa'));
    expect(jqlQuery('status = Rollout OR status = QA', at)).toEqual(q('state: qa'));
    expect(jqlQuery('status != Rollout', at)).toEqual(q(''));
  });

  test('OR and parentheses come across, over the fields the mapping keeps as labels, each value as it maps', () => {
    const r = jqlQuery('"Client Program" in ("Beacon Retail", Internal) OR "Project Number" = P7634M OR priority = Highest', at);
    expect(r).toEqual(q('(label: "program=Beacon Retail" or label: program=Internal or label: project_number=P7634M or label: priority=high)'));
    expect(parseQuery((r as { query: string }).query).any).toHaveLength(1);
    expect(jqlQuery('project = BCN AND ("Client Program[Dropdown]" = Internal OR status = QA)', at)).toEqual(q('(label: program=Internal or state: qa)'));
    expect(jqlQuery('"Client Program" not in (Internal, Other) AND "Project Number" is not EMPTY', at)).toEqual(q('-label: program=Internal -label: program=Other label: program=* label: project_number=*'));
  });

  test("a filter that reaches other projects keeps this project's part and names the rest", () => {
    expect(jqlQuery('project in (BCN, SHOP) AND ("Client Program" = Internal) OR project in ("Shop Mobile App") ORDER BY Rank', at)).toEqual(q('label: program=Internal', false, ['SHOP', 'Shop Mobile App']));
    expect(jqlQuery('project in (BCN, SHOP) ORDER BY Rank ASC', at)).toEqual(q('', false, ['SHOP']));
    expect(jqlQuery('project = SHOP', at)).toEqual({ problem: "it holds none of BCN's items", never: true });
  });

  test('anything else is never guessed: the answer names what stopped it', () => {
    expect(jqlQuery('project = BCN AND labels = client', at)).toEqual({ problem: 'it filters on labels, which the mirror does not map (labels = client)' });
    expect(jqlQuery('project = BCN AND assignee = acct-gone', at)).toEqual({ problem: 'its assignee acct-gone is nobody the mirror maps' });
    expect(jqlQuery('project = BCN AND NOT status = QA', at)).toEqual({ problem: 'it uses NOT, which this reading does not follow' });
    expect(jqlQuery('project = BCN AND summary ~ "cache"', at)).toEqual({ problem: 'it compares with ~, which this reading does not follow' });
    expect(jqlQuery('project = BCN AND sprint in openSprints()', at)).toMatchObject({ problem: expect.any(String) });
    expect(jqlQuery('project = BCN AND (status = QA', at)).toEqual({ problem: 'a ( is never closed' });
  });

  test('a value in quotes may hold the words AND and OR', () => {
    const named: JqlPlace = { ...at, states: new Map([...at.states, ['waiting and or ready', 'waiting-and-or-ready']]) };
    expect(jqlQuery('project = BCN AND status = "Waiting AND or ready"', named)).toEqual(q('state: waiting-and-or-ready'));
  });
});
