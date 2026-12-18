import { describe, expect, test } from 'bun:test';
import { bare, SAMPLE_YAML } from '../testing.ts';
import { agent } from '../mcp/testing.ts';

const SPEC = '# Specification\n\n## Orders {#orders}\n\nEvery order has a number.\n';
const TIES = JSON.stringify({ 'shop-api': ['SPEC-12', 'SPEC-13'] });
const MOCKUP = '<!doctype html><html><head><title>Mockup</title></head><body><script>document.body.dataset.ran = "yes"</script></body></html>';
const YAML = `${SAMPLE_YAML}artifacts:\n  - { file: artifacts/SPEC.md, title: Specification, about: The analyzer writes it }\n  - { file: artifacts/ties.json, title: Box ties }\n`;

describe('artifacts: files a document keeps and never draws', () => {
  test('a save keeps them, a reader reads one back from the head, and a page address reads a Markdown one', async () => {
    const t = await bare();
    const me = await t.bearer('author', { admin: true });
    const a = await agent(t, me.headers);
    const saved = await a.call('vantage_write', {
      writes: [{ address: '~/shop', text: YAML }, { address: '~/shop/artifacts/SPEC.md', text: SPEC }],
      assets: { 'artifacts/ties.json': Buffer.from(TIES).toString('base64') },
    });
    expect(saved).toContain('saved ');
    const ws = /saved (\S+)\/shop version/.exec(saved)![1]!;
    const res = await t.app.request(`/api/v1/text/file?address=${ws}/shop/artifacts/ties.json`, { headers: me.headers });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/json');
    expect(await res.text()).toBe(TIES);
    expect(await a.call('vantage_read', { addresses: [`${ws}/shop/artifacts/SPEC.md#orders`] })).toContain('Every order has a number.');
  });

  test("an HTML artifact opens as a page only inside a sandbox, so its script never runs as the reader's sign-in", async () => {
    const t = await bare();
    const me = await t.bearer('author', { admin: true });
    const a = await agent(t, me.headers);
    const saved = await a.call('vantage_write', { writes: [{ address: '~/shop', text: `${SAMPLE_YAML}artifacts:\n  - { file: artifacts/mockup.html }\n` }], assets: { 'artifacts/mockup.html': Buffer.from(MOCKUP).toString('base64') } });
    const ws = /saved (\S+)\/shop version/.exec(saved)![1]!;
    const res = await t.app.request(`/api/v1/text/file?address=${ws}/shop/artifacts/mockup.html`, { headers: me.headers });
    expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8');
    const policy = res.headers.get('content-security-policy') ?? '';
    expect(policy).toMatch(/(^|; )sandbox allow-scripts[^;]*/);
    expect(policy).not.toContain('allow-same-origin');
    expect(policy).toContain("default-src 'none'");
    expect(await res.text()).toContain('document.body.dataset.ran');
  });

  test('an artifact the document lists and does not carry refuses the save, and so does one outside artifacts/', async () => {
    const t = await bare();
    const me = await t.bearer('author', { admin: true });
    const a = await agent(t, me.headers);
    const missing = (await a.attempt('vantage_write', { writes: [{ address: '~/shop', text: `${SAMPLE_YAML}artifacts:\n  - { file: artifacts/SPEC.md }\n` }] })).text;
    expect(missing).toContain('artifact-missing');
    const outside = (await a.attempt('vantage_write', { writes: [{ address: '~/shop', text: `${SAMPLE_YAML}artifacts:\n  - { file: SPEC.json }\n` }] })).text;
    expect(outside).toContain('artifact-path');
  });
});
