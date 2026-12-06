/**
 * A browser's globals for a chat test. Base UI decides at load whether it
 * runs in a browser, as React DOM does, and a module loads once per
 * process. So its parts load here, inside a browser's globals, before the
 * first control imports one: a chat test imports this file first, and
 * calls `withDom()` as every component test does.
 */
import { GlobalRegistrator } from '@happy-dom/global-registrator';
import { OPTIONS, withDom } from '../../testing/dom.ts';
import { BASE_UI } from './base-ui.ts';

if (!GlobalRegistrator.isRegistered) GlobalRegistrator.register(OPTIONS);
await Promise.all(BASE_UI.map((part) => import(part)));

export { withDom };
