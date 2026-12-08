// upstream: t3code apps/web/src/composer-text-direction.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { getSchemaByResolvedExtensions, resolveExtensions } from '@tiptap/core';
import { Node as ProseMirrorNode } from '@tiptap/pm/model';
import StarterKit from '@tiptap/starter-kit';
import { describe, expect, test } from 'bun:test';

import { ComposerBlockExtensions, ComposerCodeBlockExtension, ComposerListExtensions } from './rich-doc/blocks.ts';
import { buildDocJson } from './rich-doc/build.ts';
import { ComposerCodeExtension } from './rich-doc/marks.ts';
import { composerTextDirections } from './text-direction.ts';

const schema = getSchemaByResolvedExtensions(
  resolveExtensions([
    StarterKit.configure({
      blockquote: false,
      bulletList: false,
      codeBlock: false,
      heading: false,
      horizontalRule: false,
      listItem: false,
      orderedList: false,
      code: false,
    }),
    ComposerCodeExtension,
    ComposerCodeBlockExtension,
    ...ComposerListExtensions,
    ...ComposerBlockExtensions,
  ]),
);

function directions(value: string) {
  const doc = ProseMirrorNode.fromJSON(schema, buildDocJson(value));
  return composerTextDirections(doc).blocks;
}

describe('composerTextDirections', () => {
  test('keeps a code block left to right inside Arabic text', () => {
    expect(directions('اكتب الدالة\n```\n// احسب مجموع القيم هنا\n```\nثم اختبرها')).toEqual(['rtl', 'ltr', 'rtl']);
  });
});
