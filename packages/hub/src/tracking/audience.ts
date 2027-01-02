/**
 * Who a note on a request is for, and who may read a request (VAN-3155).
 * A note is for the team unless its writer makes it public, and a request
 * is open to everyone who may file in its space only when its type and its
 * asker both say so. Both change by an event of their own, so the history
 * shows who opened what.
 */

/** The team reads the item whole; everyone a request is open to reads what is public. */
export type Audience = 'team' | 'public';

/** An event that changes who reads something, and nothing else. */
export type AudienceEvent =
  /** A note, by its event's position, is for these people from now on. */
  | {
      readonly type: 'note-audience';
      readonly note: number;
      readonly audience: Audience;
      /** A person pressed Send on a draft (VAN-3163 point 4): its words as the agent last wrote them, or changed since. */
      readonly sent?: 'as-written' | 'changed';
      /** The draft it sent is the hub's own answer, from the help pages. */
      readonly helped?: true;
    }
  /** The request is open to everyone who may file in its space, or private again. */
  | { readonly type: 'opened'; readonly open: boolean };

/** A file a note names, by its id on the item: it is read by whoever reads the note. */
export interface NoteFile {
  readonly id: string;
  readonly name: string;
}

/** Where a body's words for the team begin: the heading the agent's own section stands under, and all that follows it. */
const FOR_AGENT = /(^|\n)[ \t]*#{1,6}[ \t]*(notes )?for the agent[\s\S]*$/i;

/** The part of a request's body everyone who reads it sees: what stands above its section for the agent. */
export const publicBody = (body: string): string => body.replace(/\r\n/g, '\n').replace(FOR_AGENT, '').trimEnd();

/** The part of a body only the team reads: its section for the agent, heading and all; empty where it has none. */
export const teamBody = (body: string): string => FOR_AGENT.exec(body.replace(/\r\n/g, '\n'))?.[0].replace(/^\n/, '') ?? '';

/** SQL: `publicBody` of a text column, for a search that must find no team word. */
export const PUBLIC_BODY = (text: string): string => `regexp_replace(replace(${text}, E'\\r\\n', E'\\n'), '(^|\\n)[ \\t]*#{1,6}[ \\t]*(notes )?for the agent.*$', '', 'i')`;
