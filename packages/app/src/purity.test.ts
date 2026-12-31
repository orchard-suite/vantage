/**
 * The app runs in a browser: from its entry, every module it reaches,
 * the hub's shared ones included, imports only the packages a page may
 * ship. A hub module the app needs is a pure one (VAN-5026); a type it
 * reads is imported as a type, which the bundle never holds.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { BASE_UI } from './testing/base-ui.ts';

/** What draws an answer's formatted text: the Markdown reader and its CJK emphasis rule, the tree it hands React, the HTML parser and the sanitizer for tags written in an answer, and the highlighter with its grammars. */
const MARKDOWN = ['markdown-it', 'markdown-it/lib/rules_block/html_block.mjs', 'markdown-it-cjk-friendly', 'hast-util-raw', 'hast-util-sanitize', 'hast-util-to-jsx-runtime', 'hast-util-to-html', 'html-url-attributes', 'property-information', 'shiki/core', 'shiki/engine/javascript', 'shiki/langs'];
/** What draws a mermaid block: the renderer, one part per kind of diagram, and the guard its picture passes through. */
const DIAGRAMS = ['pele/lazy', 'dompurify'];
/** What sets a formula in type. Its styles and fonts are files the build serves beside the app. */
const MATH = ['katex'];
/** What the message box writes with: the rich text editor, its parts, and the document model under it. */
const EDITOR = ['@tiptap/core', '@tiptap/react', '@tiptap/starter-kit', '@tiptap/extension-blockquote', '@tiptap/extension-bold', '@tiptap/extension-code', '@tiptap/extension-code-block', '@tiptap/extension-heading', '@tiptap/extension-horizontal-rule', '@tiptap/extension-italic', '@tiptap/extension-list', '@tiptap/extension-paragraph', '@tiptap/extension-strike', '@tiptap/extension-task-item', '@tiptap/extension-task-list', '@tiptap/pm/commands', '@tiptap/pm/history', '@tiptap/pm/model', '@tiptap/pm/state', '@tiptap/pm/transform', '@tiptap/pm/view'];
const SHIPS = new Set(['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime', '@tanstack/react-query', 'class-variance-authority', 'tailwind-merge', '@orchard-suite/ui', '@orchard-suite/ui/sprout', ...BASE_UI, ...MARKDOWN, ...DIAGRAMS, ...MATH, ...EDITOR]);
const ENTRY = resolve(import.meta.dir, 'main.tsx');
/** Files the build serves beside the app, which import nothing: styles and sounds. */
const ASSET = /\.(css|mp3)$/;

/** The file behind one part of a package of this repository, such as `@vantage/model/keys`: a page may run it when everything it reaches may ship too. A whole package is never one: its front door reaches everything. */
function ownModule(path: string): string | undefined {
  const [, name, part] = /^@vantage\/([a-z-]+)\/(.+)$/.exec(path) ?? [];
  if (!name) return undefined;
  const root = resolve(import.meta.dir, '../..', name);
  const { exports } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as { exports: Record<string, string> };
  const file = exports[`./${part}`];
  return file === undefined ? undefined : resolve(root, file);
}

/** Every module the entry reaches, each with the packages it imports. */
function reach(): Map<string, string[]> {
  const seen = new Map<string, string[]>();
  const todo = [ENTRY];
  while (todo.length) {
    const file = todo.pop()!;
    if (seen.has(file)) continue;
    const loader = file.endsWith('.tsx') ? 'tsx' : 'ts';
    const imports = new Bun.Transpiler({ loader }).scanImports(readFileSync(file, 'utf8'));
    const packages: string[] = [];
    for (const i of imports) {
      if (ASSET.test(i.path)) continue;
      if (i.path.startsWith('.')) todo.push(resolve(dirname(file), i.path));
      else {
        const own = ownModule(i.path);
        if (own) todo.push(own);
        else packages.push(i.path);
      }
    }
    seen.set(file, packages);
  }
  return seen;
}

describe('the app', () => {
  test('reaches no module that imports a package a browser cannot run', () => {
    const wrong = [...reach()].flatMap(([file, packages]) => packages.filter((p) => !SHIPS.has(p)).map((p) => `${file.replace(/^.*\/packages\//, '')} imports ${p}`));
    expect(wrong).toEqual([]);
  });
});
