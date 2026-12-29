/**
 * Sprout's chat, feature by feature (VAN-5026, VAN-5042 point 20): what a
 * person sees or does, with the T3 Code files that are its evidence. The
 * list is Sprout's own. T3 Code is a tool for people who write code, and
 * Sprout is for people who run a business, so T3 is read for fixes to the
 * features Sprout has and for ideas, never held to. A feature with a `skip`
 * is one Sprout does not build, and says why. A feature with `coders` is
 * kept, but only people who write code use it, so its upstream changes are
 * rarely ours. Features with no upstream at all are Sprout's own, in
 * `own.ts`: each names its record in place of upstream files.
 *
 * A file in this repository claims a feature in a header line, with the
 * upstream commit its behaviour matched:
 *
 *     // upstream: t3code composer.stash@<commit>
 *
 * `bun run t3-sync` names every upstream chat file no feature here claims,
 * and every feature whose evidence matches nothing upstream. Fix either one
 * here: add the file to the feature it belongs to, or add the feature.
 */

export interface Feature {
  /** What a file here writes in its header to claim the feature. Never holds a slash. */
  readonly id: string;
  readonly area: string;
  /** What a person sees or does. */
  readonly name: string;
  /** Upstream globs: a change to a file one matches may change the feature. */
  readonly evidence: readonly string[];
  /** Why Sprout does not build it. */
  readonly skip?: string;
  /** Why it is kept, when only people who write code use it. */
  readonly coders?: string;
}

export const NO_SHELL = 'Sprout has no shell, files, or repositories (ORC-0063)';
export const MCP_APPS = 'No tool Sprout calls returns an MCP app: the hub\'s tools and the live gate return text';
const NO_HOST = 'A desktop app on a person\'s own machine; Sprout runs in the hub';

/** Features Sprout keeps that only people who write code use, and why each stays. */
const FOR_CODERS: Readonly<Record<string, string>> = {
  'composer.code-blocks': 'A person pastes a query or a diagram\'s YAML now and then, so the block stays; its language picker and colours serve people who write code',
};

/** One area's features. Evidence is written as file names, found anywhere in the scope. */
function area(name: string, rows: readonly (readonly [id: string, name: string, files: readonly string[], skip?: string])[]): Feature[] {
  return rows.map(([id, label, files, skip]) => {
    const coders = FOR_CODERS[id];
    return { id, area: name, name: label, evidence: files.map((f) => `**/${f}`), ...(skip ? { skip } : {}), ...(coders ? { coders } : {}) };
  });
}

export const FEATURES: readonly Feature[] = [
  ...area('Conversation', [
    ['timeline.messages', 'Your messages and the answers, in order, with their times', ['MessagesTimeline*', 'ThreadTimeline*', 'TimelineRowParts*', 'timelineRowContext*', 'useTimelineRows*', 'TimelineUserMessageRow*', 'TimelineAssistantRows*', 'TimelineSystemDivider*', 'UserMessageContextChips*', 'optimisticUserMessages*', 'session-logic.ts', 'userMessage.ts', 'timestampFormat.ts', 'RelativeTime*', 'AgentElapsed*']],
    ['timeline.follow', 'The view follows new text, holds its place when you scroll up, and comes back where you left', ['useTimelineFollow*', 'timelineScrollAnchoring*', 'timelineScrollTarget*', 'timelineViewport*', 'pageScrollController*', 'useTimelinePositionRestore*', 'work-log/scrollAnchor*']],
    ['timeline.minimap', 'A minimap of the conversation to jump by', ['TimelineMinimap*', 'timelineMinimap*']],
    ['timeline.work', 'What the agent is doing: its tool calls, grouped by turn and folded', ['TimelineWorkGroupRows*', 'TimelineWorkEntryRow*', 'TimelineToolActivityIcon*', 'WorkLog*', 'work-log/itemDetail*', 'work-log/presentation*', 'work-log/t3ToolSentences*', 'work-log/threadFeed*', 'work-log/toolPresentation*', 'McpServerIconsContext*']],
    ['timeline.status', 'A line at the end says what the thread is doing now', ['ThreadStatusLine*', 'ThreadNow*']],
    ['timeline.folds', 'Earlier turns and attempts fold away, and long messages fold', ['turnFoldReplies*', 'useTallEnoughToFold*']],
    ['timeline.tool-visibility', "Pick how many of the agent's steps show: all, the failed ones, none, or only the answers", ['MessagesTimeline.logic.ts']],
    ['timeline.compaction', 'The conversation shows when its context was compacted', ['compaction.logic*']],
    ['timeline.events', 'Run events in the conversation, and an inspector for one item', ['TimelineV2EventRow*', 'V2LifecycleRow*', 'V2ItemInspector*']],
    ['timeline.rewind', 'Go back to an earlier message and carry on from there', ['useTimelineRewind*']],
    ['timeline.copy', 'Copy a message', ['MessageCopyButton*']],
    ['timeline.read-aloud', 'An answer can be read aloud, with a bar to pause and stop', ['ReadAloudBar*', 'ReadAloudButton*']],
    ['timeline.quote', 'Select part of an answer, comment on it, and send it back as a quote', ['AssistantSelectionToolbar*', 'AssistantCitation*', 'assistantCitation*', 'assistantCitations*', 'assistantTextSelection*', 'selectionActions*', 'citationProcedure*', 'useAssistantCitationTarget*']],
    ['timeline.images', 'Images in a message open large, zoom, take marks, and copy with where they came from', ['ExpandedImage*', 'ZoomableImage*', 'markdownImageGallery*', 'ImageAnnotationOverlay*', 'hostImageUrl*', 'copySnapshot*', 'annotationStroke*', 'imageCanvas*']],
    ['timeline.announce', 'A screen reader hears what the agent does', ['ThreadActivityAnnouncer*', 'turnDetailAnnouncement*']],
    ['timeline.subagents', 'Subagents and background work show under the turn that started them', ['ProviderSubagentBar*', 'SubagentTooltipContent*', 'BackgroundWorkDetails*', 'NativeChildWorkDialog*', 'ChildThreadApprovals*', 'ThreadSubagentsPanel*', 'threadSubagentsPanel*', 'state/subagentDisplay*', 'shared/src/String.*']],
    ['timeline.html', 'A page the agent drew shows in the conversation, and words it sent mid-turn', ['HtmlRender*', 'shared/src/htmlRender*', 'useHtmlRenderTheme*', 'toolOutput*']],
    ['timeline.mcp-apps', 'An MCP app shows in the conversation, with its sign-in', ['McpAppFrame*', 'mcpAppDocumentLink*', 'McpSignInAction*'], MCP_APPS],
    ['timeline.plan', 'A plan the agent proposes shows as a card to accept', ['ProposedPlanCard*', 'proposedPlan.ts']],
    ['timeline.commands', 'A shell command the agent ran, with its output', ['ShellCommandBlock*', 'CommandOutputPanel*', 'work-log/commandLabel*', 'work-log/embeddedScripts*'], NO_SHELL],
    ['timeline.files', 'A file the agent read or changed, with its lines highlighted', ['FileReadResult*', 'FileToolResult*', 'useFileReadHighlighting*'], NO_SHELL],
  ]),
  ...area('Markdown', [
    ['markdown.render', 'Answers read as formatted text while they stream', ['ChatMarkdown.tsx', 'markdownRenderer*', 'markdownHast.logic*', 'markdownFragments*', 'markdownIslands*', 'markdownStreamBlocks*', 'markdownTextDirection*', 'markdownChipPunctuation*', 'markdownActionFailure*', 'MarkdownDetails*', 'markdown/markdownText*', 'markdown/wordsHast*', 'markdown/wordsWasm*', 'textDirection*', 'markdownFrontmatter*', 'markdownMath*', 'micromark-extension-llm-math*']],
    ['markdown.code', 'Code blocks with colour, a language, and copy', ['MarkdownCodeBlock*', 'HighlightedCodeLines*', 'HighlightedTokens*', 'syntaxHighlighting*', 'incrementalHighlighting*', 'lruCache*']],
    ['markdown.mermaid', 'A mermaid block draws as a diagram', ['MarkdownMermaidCodeBlock*', 'MermaidDiagram*']],
    ['markdown.tables', 'Tables, with copy as a picture', ['MarkdownTable*', 'tablePng*']],
    ['markdown.links', 'Links open outside, and a link to a thread opens it', ['MarkdownExternalLink*', 'externalLinkContextMenu*', 'MarkdownThreadLink*']],
    ['markdown.media', 'Pictures, video, and sound in an answer', ['ChatMarkdownMedia*', 'markdownImages*']],
    ['markdown.clipboard', 'Copied text keeps its Markdown', ['markdown-clipboard*']],
    ['markdown.file-links', 'A link to a file in the workspace opens it', ['MarkdownFileLink*', 'markdown-links*'], NO_SHELL],
  ]),
  ...area('Composer', [
    ['composer.editor', 'The message box: rich text as you type, lists, undo, paste, and focus', ['ChatComposer*', 'ComposerSurface*', 'ComposerPromptEditorTiptap*', 'composer-rich-text*', 'composer-logic*', 'composer-markdown-source*', 'composer-list-continuation*', 'composer-undo-grouping*', 'composer-text-direction*', 'composerPlaceholder*', 'composerHandleContext*', 'composerSelection*', 'useComposerSelection*', 'useComposerFocus*', 'composerFocusRedirect*', 'useFocusComposerOnThreadOpen*', 'usePasteToFocusComposer*', 'composerEventScope*', 'composerTypingGuard*', 'useComposerTypingGuard*', 'useComposerMultilinePrompt*', 'ComposerPromptLengthValidation*', 'textPaste*', 'composerInlineTokenPaste*', 'composerShortcuts*', 'preserveReadingPosition*', 'surfaceShortcutKey*', 'useMediaQuery*']],
    ['composer.code-blocks', 'Code blocks in the message box, with a language picker', ['composer-code-block*', 'composer-code-languages*', 'ComposerCodeBlock*', 'composerCodeBlockHighlight*']],
    ['composer.drafts', 'A draft is kept for each thread and survives leaving and coming back', ['composerDraftStore*', 'composerImagePersistence*', 'pendingDraftWork*']],
    ['composer.send', 'Send, send another way, and see it at once', ['useComposerSend*', 'composerSend.logic*', 'composerSubmission*', 'chatViewSend*', 'ComposerPrimaryActions*', 'useLocalDispatchState*', 'ComposerHeldSendBanner*']],
    ['composer.stop', 'Stop the agent', ['useForceStopThread*']],
    ['composer.queue', 'Messages sent while the agent works wait in a queue you can edit or steer', ['QueuedRunsControl*', 'queuedMessageEdit*', 'useQueuedRunEdit*']],
    ['composer.attachments', 'Attach pictures and files by paste, drop, or pick', ['ComposerAttachmentStrip*', 'composerAttachment*', 'useComposerAttachmentIntake*', 'ComposerImageThumbnail*', 'preparingComposerImages*', 'useComposerImageGroups*', 'useAttachmentPreviewHandoff*', 'SnapShotAttachmentDetails*', 'questionAttachments*']],
    ['composer.menu', 'A menu opens on / and @ with commands and things to mention', ['ComposerCommandMenu*', 'useComposerMenuItems*', 'useComposerMenuState*', 'composerMenuHighlight*', 'composerCommandKey*', 'composerSlashCommandSearch*', 'useComposerTriggerState*']],
    ['composer.mentions', 'A mention sits in the text as a chip', ['composer-editor-mentions*', 'composerInlineChip*', 'composerMentionDrag*', 'SkillInlineText*']],
    ['composer.context', 'Context chips: add a thread or a selection to the message, and undo it', ['ContextChip*', 'contextChipParts*', 'contextPresentationRegistry*', 'ComposerContextLabel*', 'ComposerContextPermissions*', 'composerContextActions*', 'composerContextPresentation*', 'composerContextUndo*', 'useComposerContextImport*', 'composerThreadImport*', 'threadContextAttachment*', 'ThreadContextChip*', 'ThreadChipHoverCard*', 'threadContextDrag*', 'threadContextDrop*', 'ThreadContextDragGhost*']],
    ['composer.history', 'Arrow up brings back earlier messages', ['composerPromptHistory*']],
    ['composer.stash', 'Set a draft aside and bring it back', ['ComposerStash*', 'useComposerStash*', 'promptStashStore*']],
    ['composer.voice', 'Speak a message', ['ComposerSpeechButton*', 'VoiceInput*', 'GlobalVoiceInputIndicator*'], "The owner chose to skip voice: a person types, or dictates with their own tool or keyboard, and the hub runs no speech service"],
    ['composer.suggestion', 'A suggested next message shows as ghost text', ['usePromptSuggestion*']],
    ['composer.controls', 'The controls under the message box, which fold into one menu when it is narrow', ['ComposerControl.tsx', 'ComposerControlsBar*', 'ComposerFooterControls*', 'CompactComposerControlsMenu*', 'composerFooterLayout*', 'composerControlsOwnership*', 'restingComposerControlsMeasurement*', 'useRestingComposerControlsLayout*', 'useComposerRestingTransition*', 'CollapsedComposerPromptPreview*']],
    ['composer.mode', 'Pick how much the agent may do alone, and plan mode', ['runtimeModeConfig*'], 'Sprout dropped plan mode (VAN-5092): nobody used it, T3 took the button out, and the model plans well enough on its own'],
    ['composer.banners', 'Notices above the message box: errors, activity, and what the next send does', ['ComposerBanner*', 'ChatBannerLane*', 'useSystemComposerBanners*', 'ThreadActivityBanners*', 'ThreadErrorBanner*']],
    ['composer.usage', 'Usage and limits, and what to do when a limit is hit', ['ComposerUsageLimits*', 'UsageLimitRecoveryBanner*', 'useUsageLimitsPanel*', 'ThreadDetailsUsage*']],
    ['composer.fresh-session', 'Clear the conversation and start a fresh session, or resume one', ['ComposerFreshSession*', 'freshSessionArms*', 'useComposerResume*']],
    ['composer.feedback', 'Send feedback on an answer', ['ComposerFeedback*', 'FeedbackRequestCard*'], "The owner chose to skip feedback: T3's goes to the T3 team, and Sprout has no team inbox"],
    ['composer.read-only', 'A thread you may only read says so where the message box would be', ['ReadOnlyComposerBar*', 'ReadOnlyThreadTimeline*']],
    ['composer.file-mentions', 'Mention or drop a file or folder from the workspace', ['FileSearchResults*', 'FileTagChip*', 'PierreEntryIcon*', 'WorkspaceEntryIcon*', 'folderDrop*', 'workspaceFileDrop*'], NO_SHELL],
    ['composer.many-models', 'Send one message to several models at once', ['useMultipleModelSend*', 'composerModelMentions*', 'ModelMentionChip*'], 'Sprout has one provider; a second answer to the same message doubles the spend for little gain'],
  ]),
  ...area('Asks', [
    ['asks.approvals', 'The agent asks before it acts, and you allow or deny', ['TimelinePendingApprovalRow*', 'ComposerPendingApprovalActions*', 'ApprovalText*', 'usePendingThreadRequests*'], "Sprout never stops to ask before a tool call: its tools are its grant, and approval lives where the act lands (ORC-0063 point 10). The one act a person approves, one that reaches other people, waits on the chat's own Send card, which no turn stops for and which T3 has no row for (ORC-0068)"],
    ['asks.questions', 'The agent asks a question with choices, and you answer in place', ['ComposerPendingUserInputPanel*', 'pendingUserInput*', 'work-log/userInput*']],
    ['asks.secrets', 'The agent asks for a secret in a private card', ['SecretRequestCard*']],
    ['asks.tool-sign-in', 'A tool server asks you to sign in before the agent can use it', ['McpSignInCard*', 'McpSignInDialog*'], 'Sprout holds no tool credential: Graft\'s gate calls its tools as the person (ORC-0063 point 3)'],
    ['asks.push-hooks', 'Approve a push that runs hooks', ['PushHooksApprovalDetails*'], NO_SHELL],
    ['asks.machines', 'Link another machine, or hand a thread to one', ['LinkRequestCard*', 'HandoffRequestCard*', 'ThreadHandoff*', 'useHandoffProject*'], NO_HOST],
  ]),
  ...area('Model', [
    ['model.picker', 'Pick the model, with search and keys', ['ProviderModelPicker*', 'ModelPickerContent*', 'ModelPickerSidebar*', 'ModelListRow*', 'modelPickerKeys*', 'modelOrdering*', 'modelPickerVisibility*', 'modelSearch*', 'searchRanking*', 'useComposerProviderModel*', 'useApplyThreadModelPick*', 'composerProviderState*']],
    ['model.effort', 'Pick how hard the model thinks, and its speed', ['ComposerModelEffort*', 'EffortGlyph*', 'TraitsPicker*', 'TraitsSpeed*', 'modelTraits*']],
    ['model.providers', 'A banner when the model is out: here, when Sprout\'s key is spent or unreachable', ['ProviderInstanceIcon*', 'ProviderPackageIcon*', 'ProviderStartingIcon*', 'providerIconUtils*', 'ProviderStatusBanner*', 'ChatGptSharingControl*', 'ComposerAddProviderDialog*']],
  ]),
  ...area('Thread', [
    ['thread.view', 'The chat page: the conversation over the message box, and its overlays', ['ChatView*', 'ThreadRouteView*', 'ChatCanvas*', 'ChatOverlayHosts*', 'TimelineOverlays*', 'threadOverlayRetention*', 'useThreadLifecycle*']],
    ['thread.header', 'The header: the thread\'s title and its actions', ['ChatHeader*']],
    ['thread.new', 'The empty new chat, with its heading over the message box', ['DraftHeroHeadline*', 'draftHeroTransition*', 'useDraftHeroLayoutTransition*', 'TriageDraftHero*']],
    ['thread.find', 'Find text in a thread, with marks and next and previous', ['ThreadFind*', 'threadFind*', 'useThreadFind*', 'markdownFindContext*']],
    ['thread.keys', 'Keyboard commands, which a person can rebind', ['keybindings.ts', 'useChatShortcuts*']],
    ['thread.right-panel', 'A panel beside the chat that opens, closes, and fills the page', ['ChatRightPanel*', 'RightPanelSurfaceContent*', 'useRightPanelActions*', 'PanelLayoutControls*', 'rightPanelSurfacePreload*']],
    ['thread.side-chat', 'A side chat beside the thread, for a question off to one side', ['SideThreadPane*', 'useSideChat*']],
    ['thread.details', 'The thread\'s details: the agent\'s task list and what the thread holds, in a card the chat makes room for', ['ThreadDetails{Blocks,Card,Control,ItemsMenu,Panel,Section,Tasks}*', 'threadDetails*', 'chatCanvasLayout*', 'canvasStore*']],
    ['thread.linked', 'Threads link to each other: a parent, its forks, its agents, and its side chats', ['ThreadRelationship*']],
    ['thread.link-picker', 'Link a thread to an issue or a pull request, from a picker', ['ThreadLinkPicker*'], 'A conversation is private to its person (VAN-5027); what others need is written on the thing it changed'],
    ['thread.linked-machines', 'A linked thread that runs on another machine', ['LinkedThread*'], NO_HOST],
    ['thread.workflows', 'A workflow\'s opening and its runs in the thread\'s lineage', ['ThreadLineageWorkflowRow*', 'WorkflowOpeningBlock*'], 'Sprout runs no workflows: a conversation is one agent and its side chats'],
    ['thread.share', 'Share a thread with a guest by link', ['GuestShareControls*', 'GuestMessageAttachments*', 'guestMessageStyle*', 'guestShare*'], 'A conversation is private to its person (VAN-5027); what others need is written on the thing it changed'],
    ['thread.notifications', 'A notice when a thread you are not looking at needs you', ['ThreadNotificationCoordinator*', 'BackgroundThreadAnnouncer*', 'backgroundThread*']],
    ['thread.automations', 'A prompt scheduled at a clock time, once or repeating, that runs as you while you are away (ORC-0066)', ['ThreadAutomationsPanel*']],
    ['thread.issues', 'The items the conversation changed, in its details', ['ThreadDetailsIssueRows*']],
    ['thread.pull-requests', 'Pull requests on a repository, in the thread\'s details', ['ThreadDetailsPrRow*', 'usePullRequestDraftThread*'], NO_SHELL],
    ['thread.repository', 'The thread\'s repository, branch, and changes', ['ThreadRepositorySections*', '*Branch*', 'DiffStatLabel*', 'UserMessageReviewCommentCard*'], NO_SHELL],
    ['thread.workspace', 'The thread\'s project folder: its name, moving it, cloning it, and its scripts', ['ThreadWorkspaceDialog*', 'useProjectCloneBanner*', 'useProjectScriptEditing*', 'useProviderWorkspaceSnapshotRefresh*', 'useDraftEnvironmentRouting*', 'DraftHeroProjectHeading*', 'DraftProjectName*', 'ThreadCommandSubtitle*'], NO_SHELL],
    ['thread.worktrees', 'A git worktree for each thread', ['*Worktree*', '*worktree*'], NO_SHELL],
    ['thread.terminal', 'A terminal under the chat', ['*Terminal*', '*terminal*'], NO_SHELL],
    ['thread.servers', 'Local servers the agent started', ['ThreadServersPanel*'], NO_SHELL],
    ['thread.open-in', 'Open a file in a desktop editor', ['OpenInPicker*'], NO_SHELL],
    ['thread.popout', 'A thread pops out into its own desktop window', ['ThreadPopoutHost*'], NO_HOST],
    ['thread.machine-load', 'How loaded the host machine is', ['ThreadDetailsMachineLoad*'], NO_HOST],
    ['thread.app-updates', 'The app and its providers update themselves', ['ComposerServerUpdateStatus*', 'useAutoBalanceUpdateBanner*'], NO_HOST],
  ]),
  ...area('Sidebar', [
    ['sidebar.list', 'The list of threads, with each one\'s state', ['Sidebar.tsx', 'Sidebar.logic*', 'Sidebar.motion*', 'SidebarStageBackdrop*', 'sidebar/SidebarThreadRow*', 'sidebar/SidebarThreadHeader*', 'sidebar/sidebarRowLayout*', 'sidebar/SidebarListMarkers*', 'sidebar/SidebarChrome*', 'sidebar/mainAppLocation*', 'sidebar/routeReveal*', 'sidebar/useThreadIntentPrefetch*', 'ThreadStatusIndicators*', 'ThreadVisitWatermark*']],
    ['sidebar.select', 'Select several threads, and drag to reorder', ['Sidebar.drag*', 'Sidebar.pointer*', 'Sidebar.shiftGuard*', 'threadSelectionStore*']],
    ['sidebar.snooze', 'Snooze a thread until later', ['Sidebar.snooze*']],
    ['sidebar.hover', 'Hover a thread to see what it is about', ['ThreadHoverCard*']],
    ['sidebar.search', 'Search threads, with the matching words marked', ['ThreadSearchMatch*']],
    ['sidebar.undo', 'Undo after you archive or delete a thread', ['sidebar/SidebarThreadUndoNotice*']],
    ['sidebar.drafts', 'Unsent drafts show in the list', ['sidebar/SidebarDraftBlock*']],
    ['sidebar.groups', 'Threads gathered into a named group, made from a dialog', ['ThreadGroupDialog*', 'sidebar/SidebarThreadGroup*'], 'Experimental upstream, behind Labs, and it groups threads across projects and machines; Sprout has one hub and no projects. Look again when T3 takes it out of Labs'],
    ['sidebar.projects', 'Threads grouped under project folders, which are Sprout\'s spaces', ['sidebar/SidebarProjectFolderHeader*', 'sidebar/SidebarFolderDrop*']],
    ['sidebar.host', 'A warning when the host machine is short of memory', ['sidebar/SidebarHostPressureWarning*', 'sidebar/SidebarThreadHostPressure*'], NO_HOST],
    ['sidebar.app-updates', 'Update the app and everything it runs', ['sidebar/DesktopUpdateStatusIcon*', 'sidebar/SidebarProviderUpdatePill*', 'sidebar/SidebarUpdate*', 'sidebar/UpdateEverythingDialog*', 'sidebar/updateEverything*', 'sidebar/useUpdateEverything*'], NO_HOST],
  ]),
  ...area('Foundation', [
    ['kit.controls', 'The controls the chat is drawn with: buttons, menus, dialogs, tooltips, and toasts', ['ui/*', 'safePolygon*', 'useStableCallback*', 'RenderErrorBoundary*']],
    ['kit.motion', 'Height and width that ease when content changes', ['AnimatedHeight*', 'AnimatedWidth*', 'observeResize*']],
  ]),
];
