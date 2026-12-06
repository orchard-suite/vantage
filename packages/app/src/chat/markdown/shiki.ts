// upstream: t3code markdown.code@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * The highlighter itself. It is its own part of the built app, fetched when
 * the first code block draws, and each language's grammar is fetched the
 * first time an answer uses it. One theme names every color as a CSS
 * variable, so the stylesheet colors code from the tokens in light and dark.
 */
import { createCssVariablesTheme, createHighlighterCore, isSpecialLang, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { bundledLanguages } from 'shiki/langs';

let core: Promise<HighlighterCore> | undefined;

/** The highlighter, with `language` loaded. An unknown language throws. */
export async function highlighterFor(language: string, theme: string): Promise<HighlighterCore> {
  core ??= createHighlighterCore({
    themes: [createCssVariablesTheme({ name: theme })],
    langs: [],
    // A grammar pattern this engine cannot run is skipped, never thrown.
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
  const highlighter = await core;
  if (isSpecialLang(language) || highlighter.getLoadedLanguages().includes(language)) return highlighter;
  const grammar = Object.hasOwn(bundledLanguages, language) ? bundledLanguages[language as keyof typeof bundledLanguages] : undefined;
  if (!grammar) throw new Error(`No grammar for ${language}`);
  await highlighter.loadLanguage(grammar);
  return highlighter;
}
