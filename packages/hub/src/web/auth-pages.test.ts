import { describe, expect, test } from 'bun:test';
import { messageHtml, signInHtml } from './auth-pages.ts';

describe('auth pages', () => {
  test('sign in keeps where the reader was going, and no message carries markup through', () => {
    expect(signInHtml('n', '/w/team/shop?view=context')).toContain('href="/auth/login?return=%2Fw%2Fteam%2Fshop%3Fview%3Dcontext"');
    expect(signInHtml('n', '/')).toContain('href="/auth/login"');
    expect(signInHtml('n', '/', 'Sign-in did not finish <b>x</b>')).not.toContain('<b>x</b>');
    expect(messageHtml('<i>t</i>', 'x', 'n')).not.toContain('<i>t</i>');
  });
});
