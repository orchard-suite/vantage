import { expect, test } from 'bun:test';
import { mailText, type MailPicture } from './mail-text.ts';

const find = (src: string): MailPicture | undefined => (src === 'image001.png' ? { file: 'image001.png' } : src.startsWith('cid:') ? { gone: 'a picture the tracker did not keep' } : undefined);

test('a mail reads as its words: its own pictures by their files, never one that tells its sender it was read, and earlier mail as a quote', () => {
  const mail = `<html><head><style>p{color:red}</style></head><body>
    <div style="display:none">Preview line nobody sees</div>
    <p class=x>The <b>till </b>is stuck.&nbsp;See <a href="https://shop.example.com/till">the till</a>.</p>
    <ul><li>Counter one</li><li>Counter two</li></ul>
    <table><tr><th>Till</th><th>State</th></tr><tr><td>One</td><td>Stuck</td></tr></table>
    <img src="![](image001.png)" alt="The till"><img src="cid:logo@01"><img src="https://track.example.net/logo.png" alt="Logo">
    <img src="https://track.example.net/open.gif" width="1" height="1">
    <details><summary>&gt;&gt;&gt;</summary><p>Did you try again?</p></details></body></html>`;
  const text = mailText(mail, find);
  expect(text).toContain('The **till** is stuck. See [the till](https://shop.example.com/till).');
  expect(text).toContain('- Counter one\n- Counter two');
  expect(text).toMatch(/\| Till \| State \|\n\| -+ \| -+ \|\n\| One \| Stuck \|/);
  expect(text).toContain('![The till](image001.png)');
  expect(text).toContain('a picture the tracker did not keep');
  expect(text).toContain('[picture on the web: Logo](https://track.example.net/logo.png)');
  expect(text).not.toContain('![Logo]');
  expect(text).not.toMatch(/open\.gif|Preview line|color:red/);
  expect(text).toContain('> Did you try again?');
  // Markdown a person wrote is left as it stands.
  expect(mailText('Use `<b>` here,\n\n- as *is*', find)).toBe('Use `<b>` here,\n\n- as *is*');
});
