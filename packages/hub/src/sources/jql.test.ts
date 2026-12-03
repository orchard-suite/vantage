/** A Jira board's filter as an item query (VAN-3052): what translates, and what stops it, said plainly. */
import { describe, expect, test } from 'bun:test';
import { jqlQuery, type JqlPlace } from './jql.ts';

const at: JqlPlace = { project: 'BCN', states: new Map([['to do', 'to-do'], ['in progress', 'in-progress'], ['qa', 'qa']]), people: { 'acct-ada': 'ada@example.com', 'acct-gone': null } };

describe('a board filter as a query (VAN-3052)', () => {
  test('the project alone is every item, and the order it asks for is the look, not the slice', () => {
    expect(jqlQuery('project = BCN ORDER BY Rank ASC', at)).toEqual({ query: '', person: false });
    expect(jqlQuery('project in ("BCN") order by created DESC', at)).toEqual({ query: '', person: false });
  });

  test("one person's items say so, as the reader or by the mapping's person", () => {
    expect(jqlQuery('project = BCN AND assignee = currentUser() ORDER BY Rank ASC', at)).toEqual({ query: 'owner: me', person: true });
    expect(jqlQuery('project = BCN and assignee = "acct-ada"', at)).toEqual({ query: 'owner: ada@example.com', person: true });
    expect(jqlQuery('project = BCN AND assignee = currentUser() AND status != QA', at)).toEqual({ query: 'owner: me -state: qa', person: false });
  });

  test('statuses, their categories, and resolution become states', () => {
    expect(jqlQuery('project = BCN AND status in ("To Do", "In Progress")', at)).toEqual({ query: 'state: to-do,in-progress', person: false });
    expect(jqlQuery('project = BCN AND statusCategory != Done', at)).toEqual({ query: '-state: done', person: false });
    expect(jqlQuery('project = BCN AND resolution = Unresolved', at)).toEqual({ query: 'state: open', person: false });
    expect(jqlQuery('project = BCN AND resolution is EMPTY', at)).toEqual({ query: 'state: open', person: false });
  });

  test('anything else is never guessed: the answer names what stopped it', () => {
    expect(jqlQuery('project = BCN AND (assignee = currentUser() OR reporter = currentUser())', at)).toMatchObject({ problem: expect.stringContaining('OR') });
    expect(jqlQuery('project = BCN OR project = SHOP', at)).toEqual({ problem: 'it joins clauses with OR' });
    expect(jqlQuery('project = SHOP', at)).toEqual({ problem: 'it names projects beyond BCN (project = SHOP)' });
    expect(jqlQuery('project = BCN AND labels = client', at)).toEqual({ problem: 'it filters on labels, which the mirror does not map (labels = client)' });
    expect(jqlQuery('project = BCN AND assignee = acct-gone', at)).toEqual({ problem: 'its assignee acct-gone is nobody the mirror maps' });
    expect(jqlQuery('project = BCN AND status = Rollout', at)).toEqual({ problem: 'its status Rollout is not a state of the kind' });
    expect(jqlQuery('project = BCN AND sprint in openSprints()', at)).toMatchObject({ problem: expect.any(String) });
  });

  test('a value in quotes may hold the words AND and OR', () => {
    const named: JqlPlace = { ...at, states: new Map([...at.states, ['waiting and or ready', 'waiting-and-or-ready']]) };
    expect(jqlQuery('project = BCN AND status = "Waiting AND or ready"', named)).toEqual({ query: 'state: waiting-and-or-ready', person: false });
  });
});
