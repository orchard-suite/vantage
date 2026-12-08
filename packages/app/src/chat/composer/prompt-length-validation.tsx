// upstream: t3code apps/web/src/components/chat/ComposerPromptLengthValidation.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/** The line under the box that says a message is too long to send, and by how much. */
export function ComposerPromptLengthValidation({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="px-3 pb-2 text-xs text-bad-ink sm:px-4" data-chat-composer-validation="prompt-length">
      {message}
    </p>
  );
}
