/**
 * The viewer of a bundle's static site (VAN-3089): a page carries its own
 * bundle, and this script shows it read only. No editor, no comments, no
 * presence, and no call back to the hub; the one thing it fetches is the
 * site's own search index, and the layout engine beside it.
 */
import { App } from './app.ts';
import { movedHref } from './bundle.ts';
import { reportError, reportReady } from './report.ts';
import type { EngineSource } from './engine.ts';
import { SITE_SEARCH_STYLES, wireHomeSearch } from './site-search.ts';
import { LIGHT } from '../../render/src/tokens.ts';

/** Read while this script first runs: its own address, beside which the engine sits. */
const siteSrc = document.currentScript instanceof HTMLScriptElement ? document.currentScript.src : '';

function engineSource(): EngineSource | undefined {
  if (!siteSrc) return undefined;
  const url = new URL(siteSrc);
  url.pathname = url.pathname.replace(/site\.js$/, 'engine.js');
  return { url: url.toString() };
}

function boot(): void {
  const mount = document.getElementById('vantage') ?? document.body;
  const bundle = window.__VANTAGE__;
  // A home of the site lists documents and carries a search box, not a document.
  const home = document.querySelector<HTMLElement>('.s-search');
  if (!bundle && home) return wireHomeSearch(home);
  if (!bundle) throw new Error('this page carries no document');
  const elsewhere = movedHref(bundle, location.hash);
  if (elsewhere !== undefined) return location.replace(elsewhere);
  const style = document.createElement('style');
  style.textContent = SITE_SEARCH_STYLES;
  document.head.appendChild(style);
  new App(bundle, mount, engineSource());
  reportReady();
}

try {
  boot();
} catch (err) {
  reportError(err, 'boot');
  const mount = document.getElementById('vantage') ?? document.body;
  const pre = document.createElement('pre');
  pre.style.cssText = `padding:16px;font:13px/1.5 ui-monospace,Menlo,monospace;color:var(--bad-ink,${LIGHT.bad.ink});white-space:pre-wrap`;
  pre.textContent = `This page could not start.\n${err instanceof Error ? `${err.name}: ${err.message}` : String(err)}`;
  mount.replaceChildren(pre);
}
