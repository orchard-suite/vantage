/**
 * The Base UI parts the chat's controls import, one per control's
 * behaviour. The app may ship these to a browser (`purity.test.ts`), and
 * every test process loads them inside a browser's globals
 * (`react-preload.ts`).
 */
export const BASE_UI = ['alert-dialog', 'collapsible', 'combobox', 'dialog', 'input', 'menu', 'merge-props', 'popover', 'scroll-area', 'separator', 'toast', 'tooltip', 'use-render'].map((part) => `@base-ui/react/${part}`);
