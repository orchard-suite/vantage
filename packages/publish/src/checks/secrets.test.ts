import { expect, test } from 'bun:test';
import { secretsCheck } from './secrets.ts';
import { ctx, docPage, file, site } from './fixture.ts';

test('the secrets check finds each shape a secret takes, by file, and passes fonts and pictures', async () => {
  // a clean site, with fonts and pictures carried as long runs of letters, passes
  {
    const font = `@font-face{src:url(data:font/woff2;base64,${'QUJD'.repeat(400)})}`;
    expect(await secretsCheck.run([...site(), file('fonts.css', font, 'text/css')], ctx)).toEqual([]);
  }
  // each shape a secret takes is found, by file
  {
    const shapes: Record<string, string> = {
      'a private key': '-----BEGIN RSA PRIVATE KEY-----',
      'an AWS access key': 'AKIAABCDEFGHIJKLMNOP',
      'a GitHub token': `ghp_${'a'.repeat(36)}`,
      'a Slack token': 'xoxb-1234567890-abcdef',
      'a Stripe key': `sk_live_${'a'.repeat(24)}`,
      'a Google API key': `AIza${'b'.repeat(35)}`,
      'an Azure account key': `AccountKey=${'c'.repeat(60)}`,
      'a shared access signature': `https://x.blob.example/c?sv=1&sig=${'d'.repeat(40)}`,
      'a password in a connection string': 'Server=db;Password=hunter22;',
      'a signed token': `eyJ${'e'.repeat(20)}.eyJ${'f'.repeat(20)}.${'g'.repeat(20)}`,
    };
    for (const [name, secret] of Object.entries(shapes)) {
      const found = await secretsCheck.run([...site(), docPage('shop/leak.html', { views: [{ id: 'r', doc: { html: `<code>${secret}</code>` } }] })], ctx);
      expect(found).toEqual([{ check: 'secrets', path: 'shop/leak.html', message: `holds ${name}` }]);
    }
    // a text for agents too
    expect(await secretsCheck.run([...site(), file('shop/leak.md', `token: ghp_${'a'.repeat(36)}`)], ctx)).toEqual([{ check: 'secrets', path: 'shop/leak.md', message: 'holds a GitHub token' }]);
  }
});

