import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';

// The key-titles check is a shell script the plugin ships as a Stop hook;
// these feed it the end of a turn the way the host does.
const SCRIPT = join(import.meta.dir, 'key-titles.sh');

function stop(message: string, active = false, env: Record<string, string> = {}): string {
  const input = { hook_event_name: 'Stop', session_id: 's', transcript_path: '/tmp/t.jsonl', stop_hook_active: active, last_assistant_message: message };
  const r = Bun.spawnSync(['sh', SCRIPT], { stdin: Buffer.from(JSON.stringify(input, null, 2)), env: { PATH: process.env['PATH'] ?? '', ...env } });
  expect(r.exitCode).toBe(0);
  return r.stdout.toString();
}

describe('key titles', () => {
  test('sends back a reply that links a key with no title, naming each key once', () => {
    const out = stop('Order: [SW-6](https://hub.example.com/w/shop/work/SW-6) first, then [SHOP-3001](https://hub.example.com/w/shop/decisions/SHOP-3001) and [SW-6](https://hub.example.com/w/shop/work/SW-6).');
    const answer = JSON.parse(out) as { decision: string; reason: string };
    expect(answer.decision).toBe('block');
    expect(answer.reason).toStartWith('Your reply names SHOP-3001 SW-6 without a titled link.');
    expect(answer.reason).toContain('[KEY (Title)](url)');
  });

  test('asks for one short line that titles the keys, never the reply again', () => {
    const { reason } = JSON.parse(stop('See [SW-6](https://hub.example.com/w/shop/work/SW-6).')) as { reason: string };
    expect(reason).toContain('already on screen, so never send it again');
    expect(reason).toContain('Send one short line');
    expect(reason).not.toContain('Send the reply again');
  });

  test('sends back a bare key of a kind the reply links, and leaves look-alikes and code', () => {
    const out = stop('[SW-6 (Clone the template)](https://hub.example.com/w/shop/work/SW-6) comes first. SW-7 follows, then SW-6 again. UTF-8 and `SW-9` stay.');
    expect((JSON.parse(out) as { reason: string }).reason).toStartWith('Your reply names SW-6 SW-7 without a titled link.');
  });

  test('passes titled keys, named links, links off a hub, and code', () => {
    expect(stop('[SW-6 (Clone the template)](https://hub.example.com/w/shop/work/SW-6) waits on [the cache page](https://hub.example.com/w/shop/cache).')).toBe('');
    expect(stop('See [UTF-8](https://example.com/utf8) and `[SW-6](url)`.')).toBe('');
    expect(stop('Nothing to link here.')).toBe('');
    expect(stop('[SW-6 (Clone the template)](https://hub.example.com/w/shop/work/SW-6), then [SW-7 (Retire (old) feed)](https://hub.example.com/w/shop/work/SW-7). See ISO-8601.')).toBe('');
  });

  test('sends back a reply that names a link between items in the hub\'s own words, and leaves code and replies about no hub thing', () => {
    const titled = '[SW-6 (Clone the template)](https://hub.example.com/w/shop/work/SW-6)';
    const { reason } = JSON.parse(stop(`The wait link on ${titled} still blocks the build.\nwaits-on is set.`)) as { reason: string };
    expect(reason).toStartWith('Your reply says wait link, waits-on, the hub\'s own words');
    expect(reason).toContain('blocked by');
    expect(stop(`I set \`waits-on\` on ${titled}, a part-of-speech tagger.`)).toBe('');
    expect(stop('A wait link, with no hub thing named.')).toBe('');
  });

  test('passes the second stop, so a reply is sent back at most once', () => {
    expect(stop('[SW-6](https://hub.example.com/w/shop/work/SW-6)', true)).toBe('');
  });

  test('never sends back a reply the hub\'s chat draws, which titles each key itself', () => {
    expect(stop('[SW-6](https://hub.example.com/w/shop/work/SW-6) and SW-7 wait.', false, { VANTAGE_CHAT_DRAWN: '1' })).toBe('');
  });
});
