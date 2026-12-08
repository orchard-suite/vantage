/**
 * Upstream test cases Sprout's chat does not port, each with why. A
 * feature's tests are ported beside the file that builds it (VAN-5026);
 * a case here is a choice, so the next audit starts from it instead of
 * finding it again. A case that tests a feature Sprout skips needs no
 * line: its feature's skip says why.
 */

export interface CaseSkip {
  /** The feature in `features.ts` whose upstream file holds the case. */
  readonly feature: string;
  /** The upstream test file, by name. */
  readonly file: string;
  /** The case's name as upstream writes it, or the group of cases. */
  readonly cases: string;
  readonly why: string;
}

const HTML_AS_TEXT = "Sprout's engine shows HTML written in an answer as its text and never runs it";
const NO_BROWSER = "The case reads a real browser's canvas pixels; Sprout's tests run in a test DOM with no layout or canvas";
const NOT_SENT = "The hub never sends this: Sprout's events (packages/hub/src/sprout/contract.ts) have no such field or kind";

export const CASE_SKIPS: readonly CaseSkip[] = [
  { feature: 'timeline.messages', file: 'MessagesTimeline.browser.test.tsx', cases: 'renders sanitized raw HTML in assistant messages (the <details> disclosure)', why: HTML_AS_TEXT },
  { feature: 'markdown.render', file: 'wordsHast.test.ts', cases: 'the footnote case in CASES', why: 'Sprout builds no footnotes: one dialect with the hub pages, which have none' },
  { feature: 'markdown.render', file: 'wordsHast.test.ts', cases: 'the raw HTML <pre>, directives, and math-SVG element cases', why: HTML_AS_TEXT },
  { feature: 'markdown.render', file: 'wordsHast.test.ts', cases: 'saved files, change requests, and user-message Markdown', why: 'Sprout has no saved files, forge change requests, or Markdown in what a person sends' },
  { feature: 'markdown.tables', file: 'tablePng.browser.test.ts', cases: 'both cases', why: NO_BROWSER },
  { feature: 'timeline.messages', file: 'MessagesTimeline.logic.test.ts', cases: 'keeps historical failures visible', why: 'A newer turn clears an older failure on purpose: Sprout shows only the failure of the turn that last ran' },
  { feature: 'timeline.messages', file: 'MessagesTimeline.logic.test.ts', cases: 'hides tool calls or everything but the final answer, and the deferredTurn cases', why: `${NOT_SENT}: a tool-call visibility setting` },
  { feature: 'timeline.work', file: 'threadFeed.test.ts', cases: 'the tool-call visibility and deferred-turn cases', why: `${NOT_SENT}: a tool-call visibility setting` },
  { feature: 'timeline.work', file: 'threadFeed.test.ts', cases: 'run attempts and steers (8 cases)', why: `${NOT_SENT}: run attempts, and a steer into a running turn` },
  { feature: 'timeline.status', file: 'threadFeed.test.ts', cases: 'system notices (2 cases)', why: `${NOT_SENT}: system notices` },
  { feature: 'timeline.compaction', file: 'threadFeed.test.ts', cases: 'live, idle, and skipped compaction (6 cases)', why: `${NOT_SENT}: compaction is one event when it is done` },
  { feature: 'timeline.work', file: 'itemDetail.test.ts', cases: 'detail the server omits and fetches later (about 9 cases, 5 of them the copy coordinator)', why: `${NOT_SENT}: every event carries its whole detail` },
  { feature: 'timeline.messages', file: 'MessagesTimeline.logic.test.ts', cases: 'incremental projection parity (4 cases)', why: 'Sprout rebuilds the rows from the events each time, so there is no second path to hold equal' },
  { feature: 'composer.attachments', file: 'composerAttachmentFiles.test.ts', cases: 'SVG, DNG, and TIFF kept on the file path', why: 'The hub keeps only what the model reads; such a picture is refused by name, never sent as a file' },
  { feature: 'composer.attachments', file: 'composerAttachmentInsertion.test.ts', cases: 'all cases', why: 'Sprout writes no reference to a file into the words: the files go beside them' },
  { feature: 'composer.attachments', file: 'composerAttachmentReferences.test.ts', cases: 'all cases', why: 'Sprout writes no reference to a file into the words: the files go beside them' },
  { feature: 'composer.attachments', file: 'preparingComposerImages.test.ts', cases: 'all cases', why: 'Sprout sends a picture as it is, up to the model limit; nothing is compressed in the browser' },
  { feature: 'composer.attachments', file: 'preparingComposerImages.browser.test.tsx', cases: 'all cases', why: 'Sprout sends a picture as it is, up to the model limit; nothing is compressed in the browser' },
  { feature: 'composer.attachments', file: 'useComposerAttachmentIntake.browser.test.tsx', cases: 'compression of a repeated paste, and the local path fallback', why: 'Nothing is compressed in the browser, and Sprout has no disk to name a local path on; a repeat is dropped and a large file refused by name' },
  { feature: 'composer.attachments', file: 'questionAttachments.test.ts', cases: 'all cases', why: "An answer to Sprout's question is words: AskUserQuestion takes no files" },
  { feature: 'composer.context', file: 'composerContextUndo.test.ts', cases: 'all cases', why: 'Sprout puts no context chip in the words: a conversation comes in as a file beside them, taken away by its own button, so no undo of the words removes it or brings it back' },
  { feature: 'composer.context', file: 'composerContextPresentation.test.ts', cases: 'all cases', why: "Sprout's messages carry no context ids: a queued message names its files by their attachment records" },
  { feature: 'composer.context', file: 'useComposerContextImport.browser.test.tsx', cases: 'pasting copied context chips (17 cases)', why: 'Sprout copies no context chips: a copied message is its words, and a conversation is added again from the menu or a link' },
  { feature: 'composer.context', file: 'threadContextAttachment.test.ts', cases: 'each timeline item kept as a JSON line', why: 'Sprout writes the transcript as Markdown the model reads as prose; its header case is ported in packages/hub/src/sprout/transcript.test.ts' },
];
