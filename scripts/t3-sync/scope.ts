/**
 * What counts as T3 Code's chat, which Sprout clones exactly (VAN-5026).
 * `bun run t3-sync` compares every upstream file this scope takes with the
 * file in this repository that names it in an `upstream:` header line.
 *
 * `take` lists the upstream paths that are the chat. `skip` lists the ones
 * inside it that Sprout does not port, each with its reason; the report
 * shows them so a skip is always a choice someone can read. `registries`
 * are upstream files that list the chat's features by name; the report
 * compares each name with the ported file's.
 */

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
  /** Names Sprout does not port, each with its reason. */
  readonly skip: readonly { readonly match: RegExp; readonly reason: string }[];
}

export interface Scope {
  readonly repo: string;
  readonly branch: string;
  readonly take: readonly string[];
  readonly skip: readonly Skip[];
  readonly registries: readonly Registry[];
}

const NO_SHELL = 'Sprout has no shell, files, or repositories (ORC-0063)';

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
    'apps/web/src/promptStashStore.ts',
    'apps/web/src/threadSelectionStore.ts',
    'apps/web/src/timestampFormat.ts',
    'packages/client-runtime/src/work-log/**',
    'packages/client-runtime/src/userMessage.ts',
    'packages/client-runtime/src/turnFoldReplies.ts',
    'packages/client-runtime/src/modelTraits.ts',
    'packages/client-runtime/src/modelSearch.ts',
    'packages/client-runtime/src/textPaste.ts',
    'packages/client-runtime/src/markdownImages.ts',
    'packages/contracts/src/keybindings.ts',
  ],
  skip: [
    { glob: '**/*.test.*', reason: 'A test ports with the file it tests, beside it' },
    { glob: '**/*Terminal*', reason: NO_SHELL },
    { glob: '**/*terminal*', reason: NO_SHELL },
    { glob: '**/*Worktree*', reason: NO_SHELL },
    { glob: '**/*worktree*', reason: NO_SHELL },
    { glob: '**/*Branch*', reason: NO_SHELL },
    { glob: '**/OpenInPicker*', reason: 'Opens a file in a desktop editor; ' + NO_SHELL },
    { glob: '**/ThreadRepositorySections*', reason: NO_SHELL },
    { glob: '**/ThreadDetailsPrRow*', reason: 'Pull requests on a repository; ' + NO_SHELL },
    { glob: '**/ThreadDetailsMachineLoad*', reason: 'A desktop host machine; Sprout runs in the hub' },
  ],
  registries: [
    {
      name: 'Keyboard commands',
      upstream: 'packages/contracts/src/keybindings.ts',
      pattern: /"([a-z][A-Za-z]*(?:\.[A-Za-z0-9]+)+)"/g,
      skip: [
        { match: /^terminal\./, reason: NO_SHELL },
        { match: /^composer\.(workspace|previousWorktree|branch)$/, reason: NO_SHELL },
        { match: /^editor\./, reason: 'Opens a desktop editor; ' + NO_SHELL },
      ],
    },
    {
      name: 'Slash commands',
      upstream: 'apps/web/src/components/chat/useComposerMenuItems.ts',
      pattern: /command: "([\w-]+)"/g,
      skip: [],
    },
  ],
};
