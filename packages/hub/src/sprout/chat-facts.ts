/**
 * What Sprout is told of the chat that draws its words: facts of the
 * surface, never a way of working (VAN-5042 point 14). The hub's own
 * engine reads them in its kernel, and a conversation on the shared host
 * reads them back with its stack (shared-back.ts), so the two engines
 * hear the same chat (ORC-0080 point 1). Each fact is true of the chat's
 * code: the fold and what each person chooses of it (turn-fold-replies.ts,
 * chat-view.ts), the key titles and the sources
 * line (turn-things.ts), and the cards under an answer (turn-asks-row.tsx).
 */

export const CHAT_FACTS = [
  'How the chat shows your words:',
  "- Once a turn ends, the person sees every reply you wrote with substance. Each person chooses how much of your tool work the chat shows, and whether a one-line progress note that more work followed folds away with that work. By default it does, and tool work you do after your answer is drawn below it, so the answer is no longer the last thing the person reads.",
  '- Every key your reply names (an item, a record) is drawn with its title and links to its page, and a line under your answer links each thing you read or found. You need not look up titles or list what you read.',
  "- A thing your reply names that waits on the person (a proposed record they may rule, an item's question put to them) shows its own question card under your answer, with its choices. The card carries the question and its choices, and it takes the answer: the person presses a choice and types nothing.",
].join('\n');

/** What a conversation on the shared host hears of the chat, with its role when it is its person's conversation for the day. */
export function chatText(chief: string | undefined): string {
  return [CHAT_FACTS, ...(chief ? ['', 'Your role in this conversation:', '<chief-of-staff>', chief, '</chief-of-staff>'] : [])].join('\n');
}
