// upstream: t3code packages/shared/src/htmlRender.test.ts@48a7249eb284e83f8e327445d2b6b6a05a174cd2
import { describe, expect, test } from 'bun:test';
import { PAGE_FRAME } from '../../../render/src/tokens.ts';
import { htmlPageFileName, htmlPageFrameHeight, injectHtmlPageBootstrap, isHtmlPageEscape, pageThemeFragment, pageThemeMessage, readHtmlPageContentHeight } from './page.ts';

describe('htmlPageFrameHeight', () => {
  test('fits the height the page reported, within bounds, and starts at the least', () => {
    expect([undefined, 10, 420.2, 99_999].map((height) => htmlPageFrameHeight(height))).toEqual([PAGE_FRAME.min, PAGE_FRAME.min, 421, PAGE_FRAME.maxFit]);
  });
});

describe('injectHtmlPageBootstrap', () => {
  test("puts the theme ahead of the page's own head content", () => {
    const html = '<!doctype html><html><head><style>:root{--background:red}</style></head><body>x</body></html>';
    const injected = injectHtmlPageBootstrap(html);
    const themeAt = injected.indexOf('<style id="sprout-theme">');
    expect(themeAt).toBeGreaterThan(injected.indexOf('<head>'));
    expect(themeAt).toBeLessThan(injected.indexOf(':root{--background:red}'));
    expect(injected).toContain('<meta charset="utf-8">');
    expect(injected).toContain('name="viewport"');
  });

  test('wraps fragments without a head and keeps existing meta tags', () => {
    const fragment = '<meta charset="utf-8"><meta data-if="a<b" name="viewport" content="width=device-width"><p>hi</p>';
    const injected = injectHtmlPageBootstrap(fragment);
    expect(injected.startsWith('<!doctype html><head>')).toBe(true);
    expect(injected.match(/charset/g)).toHaveLength(1);
    expect(injected.match(/name="viewport"/g)).toHaveLength(1);
    expect(injected.endsWith('<p>hi</p>')).toBe(true);
  });

  test('never puts its markup inside a script or a comment that names a head', () => {
    const html = '<!-- <head> --><script>var s="<head>"</script><p>x</p>';
    expect(injectHtmlPageBootstrap(html).startsWith('<!doctype html><head>')).toBe(true);
  });

  test.each(['<!-->', '<!--->', '<!-- x --!>'])('finds the head and viewport after the comment %s', (comment) => {
    const html = `${comment}<html><head><meta name="viewport" content="width=1"></head><body><!-- --></body></html>`;
    const injected = injectHtmlPageBootstrap(html);
    expect(injected.indexOf('<meta charset="utf-8">')).toBe(html.indexOf('<head>') + '<head>'.length);
    expect(injected.match(/name="viewport"/g)).toHaveLength(1);
  });
});

describe('what a page posts', () => {
  test('reads only a positive height from a size message, and Escape from its own', () => {
    expect(readHtmlPageContentHeight({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { height: 300 } })).toBe(300);
    expect(readHtmlPageContentHeight({ jsonrpc: '2.0', method: 'ui/notifications/size-changed', params: { height: -1 } })).toBeUndefined();
    expect(readHtmlPageContentHeight({ method: 'ui/notifications/size-changed', params: { height: 3 } })).toBeUndefined();
    expect(isHtmlPageEscape({ jsonrpc: '2.0', method: 'sprout/notifications/keydown', params: { key: 'Escape' } })).toBe(true);
    expect(isHtmlPageEscape({ jsonrpc: '2.0', method: 'other' })).toBe(false);
  });

  test('names its file from its title', () => {
    expect(htmlPageFileName('Till / stock: weekly')).toBe('Till stock weekly.html');
    expect(htmlPageFileName('  ')).toBe('Page.html');
  });

  test('carries the theme in its address as it loads, and in a message as it changes', () => {
    const theme = { appearance: 'dark', variables: { '--background': '#101010' } } as const;
    expect(decodeURIComponent(pageThemeFragment(theme))).toBe('#sprout-theme={"appearance":"dark","variables":{"--background":"#101010"}}');
    expect(pageThemeMessage(theme)).toEqual({ jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { theme: 'dark', styles: { variables: { '--background': '#101010' } } } });
  });
});
