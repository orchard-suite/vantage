/**
 * A person's file as the hub answers it and the app draws it (VAN-5028).
 * Pure: the app reads these shapes and names.
 */
const OFFICE = 'application/vnd.openxmlformats-officedocument';
/** The office files Sprout works on, by their name's end. */
export const OFFICE_TYPES = {
  word: { ext: 'docx', type: `${OFFICE}.wordprocessingml.document` },
  excel: { ext: 'xlsx', type: `${OFFICE}.spreadsheetml.sheet` },
  powerpoint: { ext: 'pptx', type: `${OFFICE}.presentationml.presentation` },
} as const;
export type OfficeKind = keyof typeof OFFICE_TYPES;
export const KIND_WORDS: Readonly<Record<OfficeKind, string>> = { word: 'Word', excel: 'Excel', powerpoint: 'PowerPoint' };

export const officeKind = (name: string): OfficeKind | undefined => (Object.keys(OFFICE_TYPES) as OfficeKind[]).find((k) => name.toLowerCase().endsWith(`.${OFFICE_TYPES[k].ext}`));

export type FileHome = 'onedrive' | 'sharepoint';

/** A file as the person sees it in a list or on its card. */
export interface FileRow {
  readonly id: string;
  readonly address: string;
  readonly name: string;
  readonly kind?: OfficeKind;
  /** Where it lives, and that place's name as a person says it: "Your OneDrive", or a site's name. */
  readonly home: FileHome;
  readonly place: string;
  readonly folder?: string;
  /** The version stamp it holds now. */
  readonly version: string;
  readonly modified?: string;
  readonly size?: number;
  /** Where the file opens in its own app. */
  readonly open?: string;
  /** A link anyone in the person's organization opens it with, on a deck made to share (VAN-3187 point 2). */
  readonly share?: string;
  /** Why a file made to share has no such link: the fix, in words its reader acts on. */
  readonly unshared?: string;
}

/** One version the store keeps, newest first. */
export interface FileVersion {
  readonly id: string;
  readonly modified?: string;
}

/** What a file is, in a word: Word, Excel, PDF, or File. */
export function kindWord(name: string): string {
  const kind = officeKind(name);
  return kind ? KIND_WORDS[kind] : (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase() ?? 'File');
}

/** The store by its product's name, as a sentence says it. */
export const HOME_WORDS: Readonly<Record<FileHome, string>> = { onedrive: 'OneDrive', sharepoint: 'SharePoint' };

/** Where the file is, on one line. */
export const placeLine = (f: Pick<FileRow, 'place' | 'folder'>): string => (f.folder ? `${f.place}, ${f.folder}` : f.place);

/** Where a change's Undo stands: it may be pressed, it runs, it is done, or it was refused and why. */
export type UndoState = { readonly state: 'ready' } | { readonly state: 'asked' } | { readonly state: 'done'; readonly at: string } | { readonly state: 'refused'; readonly why: string };

/** One change Sprout made to a file. */
export interface FileChange {
  readonly id: string;
  readonly file: FileRow;
  readonly verb: 'made' | 'changed';
  /** What changed in a few words: "4 cells set". */
  readonly what: string;
  readonly at: string;
  /** The version stamp the change left, by which its card in the chat finds it. */
  readonly stamp?: string;
  /** The conversation it was made in, while there is one. */
  readonly chat?: { readonly title: string; readonly href: string };
  /** The page or deck here it was made from. */
  readonly from?: { readonly title: string; readonly href: string };
  /** None for a file made new: there is no version before it. */
  readonly undo?: UndoState;
}

/** A thing here whose text names a file. */
export interface NamedIn {
  readonly key?: string;
  readonly title: string;
  readonly href: string;
}

/** A file the person's work names, and the first thing that names it. */
export interface NamedFile {
  readonly file: FileRow;
  readonly in: NamedIn;
}

/** How the name list stands: still being added, or whole; and what keeps it from the store: tools switched off, a sign-in, no answer, or tools that offer no change feed to keep a list by. */
export interface ListState {
  readonly state: 'adding' | 'whole';
  readonly gap?: 'off' | 'sign-in' | 'failed' | 'no-feed';
  /** Where the person signs in, when that is the gap and the hub has such a page. */
  readonly signIn?: string;
}

/** One page of a person's own files, newest first, and where the next begins. */
export interface FilePage {
  readonly files: readonly FileRow[];
  readonly next?: string;
}

/** The files tab of the Library, from the hub's own rows alone. */
export interface FilesHome {
  readonly changed: readonly FileChange[];
  readonly named: readonly NamedFile[];
  readonly opened: readonly FileRow[];
  readonly all: FilePage;
  readonly list: ListState;
  /** The person views as someone else: their files are not shown. */
  readonly hidden?: true;
}

/** What one file's page holds before its store has said a word. */
export interface FileHere {
  readonly file?: FileRow;
  readonly changes: readonly FileChange[];
  readonly namedIn: readonly NamedIn[];
}

/** A deck's PowerPoint copy, as its page shows it. */
export interface DeckCopy {
  readonly id: string;
  readonly file: FileRow;
  readonly savedAt: string;
  /** It matches the deck, the deck changed since, it was changed where it is kept, or it is not where it was. */
  readonly state: 'matches' | 'behind' | 'changed' | 'gone';
  /** How many slides changed since, when the deck did. */
  readonly slides?: number;
  readonly changedAt?: string;
  /** An update runs. */
  readonly updating?: true;
  readonly why?: string;
  readonly keep: boolean;
}

/** What a document's page says of the files made from it for this person: a deck's copy, or the last Word or PDF file. */
export interface CopiesHere {
  readonly deck?: DeckCopy;
  readonly file?: { readonly file: FileRow; readonly savedAt: string };
}
