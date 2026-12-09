/** A page links every stylesheet its entry needs, including those of the chunk two entries share (the hub's pages and the Office pane). */
import { describe, expect, test } from 'bun:test';
import { stylesOf } from './app-shell.ts';

describe("an entry's stylesheets", () => {
  test('come from the entry and every chunk it imports, once each, the imported first', () => {
    const manifest = {
      'src/main.tsx': { file: 'main.js', imports: ['_app.js'] },
      'src/office/main.tsx': { file: 'pane.js', css: ['pane.css'], imports: ['_app.js'] },
      '_app.js': { file: 'app.js', css: ['app.css'], imports: ['_kit.js'] },
      '_kit.js': { file: 'kit.js', css: ['kit.css'], imports: ['_app.js'] },
    };
    expect(stylesOf(manifest, 'src/main.tsx')).toEqual(['kit.css', 'app.css']);
    expect(stylesOf(manifest, 'src/office/main.tsx')).toEqual(['kit.css', 'app.css', 'pane.css']);
  });
});
