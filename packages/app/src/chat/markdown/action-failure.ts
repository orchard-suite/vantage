// upstream: t3code apps/web/src/components/chat/markdownActionFailure.ts@67bcb9f534a8b47e70216b15a085c615296f94b3
export type TableCopyFormat = "markdown" | "csv" | "html" | "chat" | "png";

interface MarkdownActionFailureContext {
  readonly operation: string;
  readonly target?: string;
  readonly format?: TableCopyFormat;
  readonly language?: string;
  readonly fenceTitle?: string;
  readonly copyTarget?: string;
}

export function reportMarkdownActionFailure(
  context: MarkdownActionFailureContext,
  cause: unknown,
): void {
  console.error("[chat-markdown] action failed", context, cause);
}
