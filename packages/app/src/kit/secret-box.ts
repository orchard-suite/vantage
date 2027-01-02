/**
 * What makes a box safe to type a secret in. It is a plain text box drawn
 * as dots, never a password box: a browser offers to save whatever goes in
 * a password box, and pays no heed to `autocomplete="off"` there. The dots
 * come from `data-secret` in `packages/render/src/kit.ts`. `shown` draws
 * the characters instead, when its person asks to see them.
 */
export const secretBox = (shown = false) =>
  ({
    type: 'text',
    'data-secret': shown ? 'shown' : 'masked',
    autoComplete: 'off',
    autoCorrect: 'off',
    autoCapitalize: 'off',
    spellCheck: false,
    'data-1p-ignore': true,
    'data-lpignore': 'true',
    'data-bwignore': true,
  }) as const;
