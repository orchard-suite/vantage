import { describe, expect, test } from 'bun:test';
import { isPublic } from '../guard/outbound.ts';
import { fetchSiteIcon } from './icons.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0]);

/** An internet of a few pages, and what was asked of it. */
function net(pages: Record<string, () => Response>): { fetch: typeof fetch; asked: string[] } {
  const asked: string[] = [];
  const go = async (url: string | URL | Request): Promise<Response> => {
    asked.push(String(url));
    return pages[String(url)]?.() ?? new Response('', { status: 404 });
  };
  return { fetch: Object.assign(go, { preconnect: () => undefined }) as unknown as typeof fetch, asked };
}
const names: Record<string, string[]> = { 'beans.dev': ['93.184.216.34'], 'cdn.beans.dev': ['93.184.216.35'], 'login.oats.dev': ['93.184.216.36'], 'inside.beans.dev': ['10.0.0.8'], 'both.beans.dev': ['93.184.216.34', '169.254.169.254'] };
const resolve = async (host: string): Promise<string[]> => names[host] ?? [];

describe('the icon of a site', () => {
  test('is asked of public addresses alone', () => {
    for (const a of ['10.1.2.3', '127.0.0.1', '169.254.169.254', '172.20.0.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '224.0.0.1', '168.63.129.16', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::', 'nonsense']) expect({ a, open: isPublic(a) }).toEqual({ a, open: false });
    for (const a of ['93.184.216.34', '2606:4700::1111']) expect({ a, open: isPublic(a) }).toEqual({ a, open: true });
  });

  test('never follows a page or a redirect to an address inside a network, or off https', async () => {
    const { fetch, asked } = net({
      'https://beans.dev/': () => new Response('<link rel="icon" href="https://inside.beans.dev/i.png"><link rel="icon" href="http://beans.dev/i.png"><link rel="icon" href="/moved.png">', { headers: { 'content-type': 'text/html' } }),
      'https://beans.dev/moved.png': () => new Response(null, { status: 302, headers: { location: 'https://both.beans.dev/i.png' } }),
      'https://beans.dev/favicon.ico': () => new Response(null, { status: 302, headers: { location: 'https://localhost/i.png' } }),
    });
    expect(await fetchSiteIcon(fetch, 'beans.dev', resolve)).toBeUndefined();
    expect(asked).toEqual(['https://beans.dev/', 'https://beans.dev/moved.png', 'https://beans.dev/favicon.ico']);
    expect(await fetchSiteIcon(fetch, 'inside.beans.dev', resolve)).toBeUndefined();
    expect(asked).toHaveLength(3);
  });

  test('is never the icon of the sign-in page a private site sends a stranger to', async () => {
    const { fetch } = net({
      'https://beans.dev/': () => new Response(null, { status: 302, headers: { location: 'https://login.oats.dev/authorize?client_id=1' } }),
      'https://login.oats.dev/authorize?client_id=1': () => new Response('<link rel="icon" href="/i.png">'),
      'https://login.oats.dev/i.png': () => new Response(PNG),
    });
    expect(await fetchSiteIcon(fetch, 'beans.dev', resolve)).toBeUndefined();
  });

  test("is an app's own logo from where its maker keeps it, when its site shows a stranger none", async () => {
    const { fetch, asked } = net({ 'https://cdn.vsassets.io/content/icons/favicon.ico': () => new Response(PNG) });
    expect(await fetchSiteIcon(fetch, 'dev.azure.com', async () => ['93.184.216.34'])).toEqual({ type: 'image/png', bytes: PNG });
    expect(asked).toHaveLength(1);
  });

  test('is a picture by its bytes, whatever the site calls it', async () => {
    const page = (icon: () => Response) => net({ 'https://beans.dev/': () => new Response("<link rel='shortcut icon' href='https://cdn.beans.dev/i'>"), 'https://cdn.beans.dev/i': icon });
    expect(await fetchSiteIcon(page(() => new Response(PNG, { headers: { 'content-type': 'text/html' } })).fetch, 'beans.dev', resolve)).toEqual({ type: 'image/png', bytes: PNG });
    expect(await fetchSiteIcon(page(() => new Response('<html><script>1</script>', { headers: { 'content-type': 'image/png' } })).fetch, 'beans.dev', resolve)).toBeUndefined();
    expect(await fetchSiteIcon(page(() => new Response(Buffer.concat([PNG, Buffer.alloc(200_000)]))).fetch, 'beans.dev', resolve)).toBeUndefined();
  });
});
