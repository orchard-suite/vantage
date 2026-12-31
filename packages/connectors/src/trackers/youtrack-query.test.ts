import { expect, test } from 'bun:test';
import { asksFor, jqlOf } from './youtrack-query.ts';

const shop = { shortName: 'SHOP', name: 'Corner Shop' };

test('a YouTrack search reads as the same slice in JQL, and one with no form there says why and is never guessed', () => {
  const same: Record<string, string> = {
    '(State: -Resolved or resolved date: {This week}) and (Type: -Epic and Type: -Program)': '(statusCategory != Done OR resolved >= -7d) AND ("Issue Type" not in ("Epic") AND "Issue Type" not in ("Program"))',
    'project: {Corner Shop} State: {In Progress}, Open order by: Priority desc': 'project in ("SHOP") AND status in ("In Progress", "Open")',
    '#Unresolved #Unassigned': 'statusCategory != Done AND assignee is EMPTY',
    'for: me created: {minus 2w} .. Today': 'assignee in (currentUser()) AND created >= -2w',
    'Counter: -{Front desk}': '("Counter" not in ("Front desk") OR "Counter" is EMPTY)',
    'has: {Due Date}': '"Due Date" is not EMPTY',
    '': '',
  };
  for (const [q, jql] of Object.entries(same)) expect([q, jqlOf(q, shop)]).toEqual([q, { jql }]);
  for (const q of ['till jam', 'State: Open State: New', 'created: {Last month}', '#{Front desk}', 'State: Open, -New', '(State: Open']) expect(jqlOf(q, shop)).toHaveProperty('problem');
  expect(asksFor('project: OPS, {corner shop} State: Open', shop)).toBe(true);
  expect(asksFor('project: OPS Summary: SHOP', shop)).toBe(false);
});
