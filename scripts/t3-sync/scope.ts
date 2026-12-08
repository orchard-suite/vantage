/**
 * What counts as T3 Code's chat, which Sprout rewrites and holds to a
 * feature list (VAN-5026). `bun run t3-sync` compares the features in
 * `features.ts` with the files in this repository that claim them.
 *
 * `take` lists the upstream paths that are the chat: the outer line, so an
 * upstream file no feature claims is seen. `skip` lists the files inside it
 * that are never evidence of a feature. `registries` are upstream files that
 * list things by name; the report compares each name with ours. `strings`
 * find the text upstream shows a person, so the report can say what text is
 * new since the last run.
 */
import { FEATURES, MCP_APPS, NO_SHELL, type Feature } from './features.ts';

export interface Skip {
  readonly glob: string;
  readonly reason: string;
}

export interface Registry {
  readonly name: string;
  /** The upstream file that lists the names. */
  readonly upstream: string;
  /** Captures one name in group 1; run over the whole file. */
  readonly pattern: RegExp;
  /** Names Sprout does not build, each with its reason. */
  readonly skip: readonly { readonly match: RegExp; readonly reason: string }[];
  /** Where our names are when the list is written anew here, not ported as it stands: the files, and what captures a name in them. */
  readonly ours?: { readonly files: readonly string[]; readonly pattern: RegExp };
}

export interface Scope {
  readonly repo: string;
  readonly branch: string;
  readonly take: readonly string[];
  readonly skip: readonly Skip[];
  readonly features: readonly Feature[];
  readonly registries: readonly Registry[];
  /** Each captures, in group 1, one piece of text a person reads. */
  readonly strings: readonly RegExp[];
}

export const SCOPE: Scope = {
  repo: 'https://github.com/pingdotgg/t3code.git',
  branch: 'main',
  take: [
    'apps/web/src/components/chat/**',
    'apps/web/src/components/sidebar/**',
    'apps/web/src/components/ui/**',
    'apps/web/src/components/ChatView*',
    'apps/web/src/components/ChatMarkdown*',
    'apps/web/src/components/Composer*',
    'apps/web/src/components/composer*',
    'apps/web/src/components/ContextChip*',
    'apps/web/src/components/contextChipParts*',
    'apps/web/src/components/contextPresentationRegistry*',
    'apps/web/src/components/Sidebar*',
    'apps/web/src/components/Thread*',
    'apps/web/src/components/RelativeTime*',
    'apps/web/src/components/RenderErrorBoundary*',
    'apps/web/src/components/Animated*',
    'apps/web/src/composer*',
    'apps/web/src/composer-*',
    'apps/web/src/markdown/**',
    'apps/web/src/markdown-*',
    'apps/web/src/session-logic.ts',
    'apps/web/src/proposedPlan.ts',
    'apps/web/src/pendingUserInput.ts',
    'apps/web/src/questionAttachments.ts',
    'apps/web/src/keybindings.ts',
    'apps/web/src/modelOrdering.ts',
    'apps/web/src/modelPickerVisibility.ts',
    'apps/web/src/promptStashStore*',
    'apps/web/src/threadSelectionStore.ts',
    'apps/web/src/timestampFormat.ts',
    'apps/web/src/textDirection*',
    'apps/web/src/lib/safePolygon*',
    'apps/web/src/lib/lruCache*',
    'apps/web/src/lib/syntaxHighlighting*',
    'apps/web/src/lib/incrementalHighlighting*',
    'apps/web/src/lib/observeResize*',
    'apps/web/src/lib/preserveReadingPosition*',
    'apps/web/src/lib/surfaceShortcutKey*',
    'apps/web/src/lib/threadContextAttachment*',
    'apps/web/src/lib/assistantTextSelection*',
    'apps/web/src/lib/assistantCitationNavigation*',
    'apps/web/src/lib/selectionActions*',
    'packages/shared/src/assistantCitations*',
    'apps/web/src/lib/annotationStroke*',
    'apps/web/src/lib/imageCanvas*',
    'apps/web/src/hooks/useMediaQuery*',
    'apps/web/src/hooks/useStableCallback*',
    'packages/shared/src/textDirection*',
    'packages/shared/src/markdownFrontmatter*',
    'packages/shared/src/markdownMath*',
    'packages/shared/src/searchRanking*',
    'patches/micromark-extension-llm-math*',
    'packages/client-runtime/src/work-log/**',
    'packages/client-runtime/src/userMessage.ts',
    'packages/client-runtime/src/turnFoldReplies.ts',
    'packages/client-runtime/src/modelTraits.ts',
    'packages/client-runtime/src/state/subagentDisplay*',
    'packages/shared/src/htmlRender*',
    'packages/shared/src/String.*',
    'packages/shared/src/toolOutput*',
    'apps/web/src/hooks/useHtmlRenderTheme*',
    'packages/client-runtime/src/modelSearch*',
    'packages/client-runtime/src/textPaste.ts',
    'packages/client-runtime/src/markdownImages.ts',
    'packages/contracts/src/keybindings.ts',
  ],
  skip: [{ glob: '**/*.test.*', reason: 'A test is ported with the feature it proves, beside the file that builds it' }],
  features: FEATURES,
  registries: [
    {
      name: 'Keyboard commands',
      upstream: 'packages/contracts/src/keybindings.ts',
      pattern: /"([a-z][A-Za-z]*(?:\.[A-Za-z0-9]+)+)"/g,
      skip: [
        { match: /^terminal\./, reason: NO_SHELL },
        { match: /^composer\.(workspace|previousWorktree|branch)$/, reason: NO_SHELL },
        { match: /^editor\./, reason: 'Opens a desktop editor; ' + NO_SHELL },
        { match: /^(preview\.|diff\.toggle$|filePicker\.toggle$|projectSearch\.toggle$|pullRequest\.copyNumber$|chat\.newLocal$|chat\.newWithoutProject$)/, reason: NO_SHELL },
        { match: /^composer\.(host|cycleHost)$/, reason: 'Sprout runs on the hub alone, so there is no host to pick' },
        { match: /^usage\./, reason: 'Moves around T3\'s usage page, which Sprout does not have' },
        { match: /^(theme\.select|appearance\.cycle|themeEditor\.toggle)$/, reason: 'The hub sets the look for every page, not the chat' },
        { match: /^navigation\.(back|forward)$/, reason: 'In a browser these keys already go back and forward' },
        { match: /^(view\.reopenClosed|rightPanel\.new|rightPanel\.close)$/, reason: 'A browser keeps these keys for its own tabs' },
        { match: /^(thread|modelPicker)\.jump\.\d$/, reason: 'T3 binds these on its desktop app only; in a browser the keys switch tabs' },
        { match: /^modelPicker\.(previousProvider|nextProvider)$/, reason: 'Sprout has one provider' },
        { match: /^composer\.dictation$/, reason: 'Sprout takes no voice' },
        { match: /^thread\.regenerateTitle$/, reason: 'The hub titles a conversation once and has no act that titles it again' },
      ],
      ours: { files: ['packages/app/src/chat/keys/bindings.ts'], pattern: /^ {2}'([a-z][A-Za-z]*(?:\.[A-Za-z0-9]+)+)',$/gm },
    },
    {
      name: 'Slash commands',
      upstream: 'apps/web/src/components/chat/useComposerMenuItems.ts',
      pattern: /command: "([\w-]+)"/g,
      skip: [],
      ours: { files: ['packages/app/src/chat/composer/menu-items.ts'], pattern: /command: '([\w-]+)'/g },
    },
    {
      name: 'Timeline rows',
      upstream: 'apps/web/src/components/chat/MessagesTimeline.logic.ts',
      pattern: /^ {6}kind: "([a-z-]+)";$/gm,
      skip: [{ match: /^worktree-setup$/, reason: NO_SHELL }, { match: /^mcp-app$/, reason: MCP_APPS }],
      ours: { files: ['packages/app/src/chat/timeline/rows.ts', 'packages/app/src/chat/timeline/work-rows.ts', 'packages/app/src/chat/timeline/shown.ts'], pattern: /readonly kind: '([a-z-]+)'/g },
    },
  ],
  strings: [/\b(?:gt|msg)(?:\(\{[^}]*\}\))?`([^`]+)`/g, /\bmsg\(\s*"([^"]+)"\s*\)/g, /<T(?:\s[^>]*)?>([\s\S]*?)<\/T>/g],
};
