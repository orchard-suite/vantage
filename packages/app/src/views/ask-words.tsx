/** The words a card asks or tells its reader in, with each place in Vantage they name as a link to it (VAN-0005). */
import { linkPlaces, placePieces } from '../../../hub/src/web/places.ts';
import { ChatMarkdown } from '../chat/markdown/chat-markdown.tsx';

export const AskWords = ({ text }: { readonly text: string }) => <ChatMarkdown text={linkPlaces(text)} lineBreaks />;

/** Plain words, which are no Markdown, with each place in Vantage they name as a link. */
export const PlaceWords = ({ text }: { readonly text: string }) => placePieces(text).map((p, i) => ('href' in p ? <a key={i} href={p.href}>{p.text}</a> : p.text));
