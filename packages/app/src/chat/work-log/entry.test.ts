import { describe, expect, test } from 'bun:test';
import type { EventBody } from '../../../../hub/src/sprout/contract.ts';
import type { EntryOf } from '../state/conversation.ts';
import { conversationOf } from '../testing/stream.ts';
import { resolveToolCall, serverApps, workEntryOf, type WorkLogEntryOf } from './entry.ts';

const VANTAGE = { app: 'vantage', name: 'Vantage' };

describe('which tool a call names', () => {
  test("a tool on the hub's door is a hub tool by its own name", () => {
    expect(resolveToolCall('mcp__vantage__vantage_read', { addresses: ['shop/till'] })).toEqual({ toolName: 'vantage_read', hub: true, app: VANTAGE, input: { addresses: ['shop/till'] } });
  });

  test('a tool called through vantage_tool is that tool, with what it was given', () => {
    expect(resolveToolCall('mcp__vantage__vantage_tool', { tool: 'vantage_item', arguments: { actions: [{ item: 'SHOPW-4', hold: 'me' }] } })).toEqual({
      toolName: 'vantage_item',
      hub: true,
      app: VANTAGE,
      input: { actions: [{ item: 'SHOPW-4', hold: 'me' }] },
    });
    // A call that names no tool stays what it is.
    expect(resolveToolCall('mcp__vantage__vantage_tool', {})).toEqual({ toolName: 'vantage_tool', hub: true, app: VANTAGE, input: {} });
  });

  test('a tool from another server carries where it came from', () => {
    expect(resolveToolCall('mcp__shop-mail__search_messages', { q: 'till' })).toEqual({ toolName: 'search_messages', hub: false, server: 'shop-mail', app: { app: 'shop-mail', name: 'Shop mail' }, input: { q: 'till' } });
  });

  test("a call through a plain door is what its path or its body names, so a read of the hub's own is never counted as a change", () => {
    const door = (input: unknown) => resolveToolCall('mcp__vantage__call', input);
    expect(door({ path: '/api/v1/text/read', query: { address: 'shop/till' } })).toMatchObject({ toolName: 'vantage_read', input: { address: 'shop/till' } });
    expect(door({ path: '/mcp', method: 'POST', body: { method: 'tools/call', params: { name: 'vantage_find', arguments: { query: 'till' } } } })).toMatchObject({ toolName: 'vantage_find', input: { query: 'till' } });
    expect(resolveToolCall('mcp__azure-devops-releases__call', { path: '/shop/till/_apis/release/releases/12?top=5' })).toMatchObject({ toolName: 'GET /shop/till/{}/release/releases/{}', app: { name: 'Azure DevOps' } });
  });

  test("a step stays in no app when it only runs on the agent's own machine", () => {
    const app = (command: string) => resolveToolCall('Bash', { command }).app?.name;
    expect(['az monitor app-insights component show', 'cd shop && az pipelines runs list | head', 'NS=till; kubectl get pods -n $NS', 'git fetch && glab mr list', 'curl -s "https://dev.azure.com/shop/_apis/projects"', 'x=$(gh pr list)'].map(app)).toEqual(['Azure', 'Azure DevOps', 'Kubernetes', 'GitLab', 'Azure DevOps', 'GitHub']);
    expect(['echo "git push; az login"', "cat > run.sh <<'EOF'\nkubectl get pods\nEOF", 'az account show; kubectl get pods', 'grep -r az .'].map(app)).toEqual([undefined, undefined, undefined, undefined]);
    expect(resolveToolCall('Read', { file_path: '/shop/till.ts' }).app).toBeUndefined();
    expect(resolveToolCall('WebFetch', { url: 'https://www.beans.invalid/a' }).app).toEqual({ app: 'web', name: 'beans.invalid', site: 'beans.invalid' });
  });
});

describe('a row of the conversation as a step', () => {
  const sent: EventBody[] = [{ kind: 'sent', id: 'm1', text: 'Draw the shop' }, { kind: 'turn.started', turn: 't1', model: 'harbor-large' }];
  const started: EventBody = { kind: 'tool.started', turn: 't1', call: 'c1', name: 'mcp__vantage__vantage_read', input: { addresses: ['shop/till'] } };
  const stepsOf = (bodies: readonly EventBody[]): EntryOf<'thinking' | 'tool'>[] => conversationOf([...sent, ...bodies]).entries.flatMap((entry) => (entry.kind === 'thinking' || entry.kind === 'tool' ? [entry] : []));

  test('a call is running while its turn works, and stopped once the turn ended without its answer', () => {
    const [call] = stepsOf([started]);
    expect(workEntryOf(call!, true, true)).toMatchObject({ id: 'c1', itemType: 'tool', turn: 't1', status: 'inProgress', toolName: 'vantage_read', hub: true });
    expect(workEntryOf(call!, false, true)).toMatchObject({ status: 'stopped' });
  });

  test('an answer finishes the call, and an error fails it', () => {
    const [done] = stepsOf([started, { kind: 'tool.ended', call: 'c1', output: 'The till.', error: false }]);
    expect(workEntryOf(done!, true, true)).toMatchObject({ status: 'completed', output: 'The till.' });
    const [failed] = stepsOf([started, { kind: 'tool.ended', call: 'c1', output: 'No such thing.', error: true }]);
    expect(workEntryOf(failed!, true, true)).toMatchObject({ status: 'failed', output: 'No such thing.' });
  });

  test('a thought is arriving only while it is the last thing in a turn at work', () => {
    const [thought] = stepsOf([{ kind: 'thinking', turn: 't1', block: 0, delta: 'Three parts.' }]);
    expect(workEntryOf(thought!, true, true)).toMatchObject({ itemType: 'reasoning', detail: 'Three parts.', status: 'inProgress' });
    expect(workEntryOf(thought!, true, false)).toMatchObject({ status: 'completed' });
    expect(workEntryOf(thought!, false, true)).toMatchObject({ status: 'completed' });
  });

  test('a step that did not change is the same value on every reading', () => {
    const [call] = stepsOf([started]);
    expect(workEntryOf(call!, true, true)).toBe(workEntryOf(call!, true, false));
    expect(workEntryOf(call!, false, true)).not.toBe(workEntryOf(call!, true, true));
  });

  test('a server no product names is the app its answers link, in every step of the conversation', () => {
    const mail = (call: string, output: string, error = false): EventBody[] => [{ kind: 'tool.started', turn: 't1', call, name: 'mcp__mail__list_events', input: {} }, { kind: 'tool.ended', call, output, error }];
    const steps = stepsOf([...mail('c1', 'Too slow.', true), ...mail('c2', JSON.stringify({ value: [{ subject: 'Till review', webLink: 'https://outlook.office365.com/x' }] }))]);
    const names = (apps?: ReturnType<typeof serverApps>) => steps.map((s) => (workEntryOf(s, true, false, apps) as WorkLogEntryOf<'tool'>).app?.name);
    expect(names()).toEqual(['Mail', 'Outlook']);
    expect(names(serverApps(steps))).toEqual(['Outlook', 'Outlook']);
  });
});
