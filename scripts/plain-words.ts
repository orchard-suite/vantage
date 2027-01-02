/**
 * The words a person reads in the app (VAN-0010). Every piece of text a
 * page shows, pulled from the source: JSX text, a string or template in a
 * JSX expression or a visible attribute, and any other string that reads
 * as a sentence. `plain-words.test.ts` holds each to the plain-word list.
 */
import ts from '@typescript/typescript6';

/** One piece of text a person may read, where it sits in the source. */
export interface Shown {
  readonly line: number;
  readonly text: string;
}

/** Attributes whose value a person reads. */
const VISIBLE_ATTRS = new Set(['title', 'placeholder', 'aria-label', 'alt', 'label', 'hint', 'empty', 'description', 'heading', 'caption', 'tip', 'help', 'confirm']);

/** Attributes that never reach the reader, though they hold words. */
const HIDDEN_ATTRS = new Set(['className', 'class', 'style', 'key', 'id', 'href', 'src', 'role', 'type', 'name', 'data-testid', 'htmlFor', 'd', 'viewBox', 'fill', 'stroke']);

/** A string that reads as words: two words or more, not code, CSS, or a path. */
function prose(s: string): boolean {
  const t = s.trim();
  if (!/[a-z]{2,}\s+[a-z]{2,}/i.test(t)) return false;
  return !(/[{}<>=;]|=>|\$\{|^[\w.-]+\/[\w./-]+$|^[a-z-]+(\s+[a-z-]+)*:\s/.test(t) && !/[.?!]$/.test(t));
}

function literalText(n: ts.Node): string | undefined {
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) return n.text;
  if (ts.isTemplateExpression(n)) return [n.head.text, ...n.templateSpans.map((s) => s.literal.text)].join(' … ');
  return undefined;
}

function inJsx(n: ts.Node): 'shown' | 'hidden' | undefined {
  for (let p = n.parent; p; p = p.parent) {
    if (ts.isJsxAttribute(p)) {
      const name = p.name.getText();
      if (HIDDEN_ATTRS.has(name)) return 'hidden';
      return VISIBLE_ATTRS.has(name) ? 'shown' : undefined;
    }
    if (ts.isJsxExpression(p) && !ts.isJsxAttribute(p.parent)) return 'shown';
    if (ts.isCallExpression(p) || ts.isFunctionLike(p) || ts.isBinaryExpression(p) && p.operatorToken.kind !== ts.SyntaxKind.QuestionQuestionToken && p.operatorToken.kind !== ts.SyntaxKind.BarBarToken && p.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return undefined;
  }
  return undefined;
}

/** Whether a literal is code, not words: an import, a type, a property name, or a comparison. */
function code(n: ts.Node): boolean {
  const p = n.parent;
  if (!p) return true;
  if (ts.isImportDeclaration(p) || ts.isExportDeclaration(p) || ts.isLiteralTypeNode(p) || ts.isExternalModuleReference(p)) return true;
  if (ts.isPropertyAssignment(p) && p.name === n) return true;
  if (ts.isElementAccessExpression(p) && p.argumentExpression === n) return true;
  if (ts.isBinaryExpression(p) && [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(p.operatorToken.kind)) return true;
  if (ts.isCaseClause(p)) return true;
  return false;
}

/** One node whose text a person may read, and the spans of its source that hold words, never a template's code. */
export interface ShownNode extends Shown {
  readonly spans: readonly (readonly [number, number])[];
}

function wordSpans(n: ts.Node, sf: ts.SourceFile): (readonly [number, number])[] {
  if (ts.isTemplateExpression(n)) return [n.head, ...n.templateSpans.map((s) => s.literal)].map((l) => [l.getStart(sf), l.getEnd()] as const);
  return [[n.getStart(sf), n.getEnd()]];
}

/** Styles, never words. */
const CSS = /[.#][\w-]+[^{]*\{[^}]*:[^}]*;/;

/** A query to the database, never words. */
const SQL = /\bselect\b[\s\S]*\bfrom\b|\binsert into\b|\bdelete from\b|\bupdate\s+(?:\w+|…)(\s+\w+)?\s+set\b|\bjoin\s+\w+\b[\s\S]*\bon\b|\breturning\b|\bon conflict\b|\b(create|alter) (table|index|view)\b|\b\w\.\w+ as \w+,/i;

/**
 * Every node whose text a person may read in one source file, with its place in the source.
 * `wide` takes every string with a space in it that is not code, SQL, or a hidden attribute:
 * a line an agent reads often mixes words with a call's shape.
 */
export function shownNodes(file: string, source: string, wide = false): ShownNode[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: ShownNode[] = [];
  const add = (n: ts.Node, text: string): void => {
    const t = text.replace(/\s+/g, ' ').trim();
    if (t) out.push({ line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, text: t, spans: wordSpans(n, sf) });
  };
  const visit = (n: ts.Node): void => {
    if (ts.isJsxText(n)) add(n, n.text);
    else {
      const text = literalText(n);
      if (text !== undefined && !code(n)) {
        const where = inJsx(n);
        const shown = where === 'shown' ? /[a-z]{2,}/i.test(text) && !/^[\w-]+$/.test(text.trim()) || /^[A-Z][a-z]+$/.test(text.trim()) : where !== 'hidden' && prose(text);
        if (wide ? where !== 'hidden' && (shown || /[a-z]{2,}\s+[a-z]{2,}/i.test(text)) && !SQL.test(text) && !CSS.test(text) : shown) add(n, text);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** Every piece of text a person may read in one source file. */
export function shownText(file: string, source: string): Shown[] {
  return shownNodes(file, source).map(({ line, text }) => ({ line, text }));
}

/**
 * The shapes a page takes when it talks about itself (VAN-0006): it tells a
 * reader that admins can see a thing, that looking is logged, or what
 * Vantage keeps about them, swears who is not counted or who alone sees a thing, or defends how Vantage
 * is built. Who a thing is shared with is a fact a person acts on, and passes. Each is a shape that was
 * taken out once. An opinion in other words is the writer's to catch
 * (guide#the-apps-own-words).
 */
export const NARRATION: readonly { readonly shape: RegExp; readonly is: string }[] = [
  { shape: /\badmins?\b[^.]{0,40}\b(can|may) (also |still )?(see|read|open|view|look at) (your|you|these|this|every(one|body)('s)?)\b|\band (the |an )?admins? can (see|read|open|view)\b/i, is: 'tells a reader what admins can see' },
  { shape: /\b(also|and|even|is) not (to )?an admin\b|\bnot an admin, not\b|\badmins included\b|\bincludes\b[^.]*\badmins?\b|\bno admin can\b/i, is: 'tells a reader what admins cannot see' },
  { shape: /\bonly (an? |the )?((platform|system) )?admins? (can )?sees? (this|these|it|them)\b/i, is: 'tells an admin that only admins see the page' },
  { shape: /\b(each|every|any) (look|opening|search|read|reading|view)\b[^.]*\b(logged|written down|recorded|goes in)\b|\beach time (you|one|an admin|somebody|someone) (do(es)?|look|read|open)\w*\b[^.]*\b(logged|recorded|written(?! down here))\b|\bin changes,? with your name\b/i, is: 'says that looking is logged' },
  { shape: /(?<!how long )\b(vantage|sprout|(this|your|the) (organization|hub)) (also )?(keeps?|saves?|stores?)\b[^.]*\b(conversations?|chats?|messages?|sentence|learned|style)\b|\bno (message|chat|conversation) is (ever )?kept\b|\b(chats?|conversations?) (tells?|says?|shows?) you (so|how)\b|\beach person (sees|gets|is shown) a (note|notice)\b|\bevery(one|body) (is told|sees a note)\b/i, is: 'announces what Vantage keeps about a person' },
  { shape: /\b(your|all|deleted) (chats?|conversations?) (are|is|stay) private\b|\bonly you can (read|see|open) your (own )?(chats?|conversations?)\b|\bnobody else (in the space )?(can )?reads? (them|the (chat|conversation)|your (chats?|conversations?))\b|\ba delete is final\b/i, is: 'swears that a chat is private, which an organization that keeps records makes false' },
  { shape: /\bonly they (?:can )?(?:sees?|reads?|opens?)\b(?! \w+ again)|\bonly the person (?:themselves|whose [^.,]{1,30}) (?:can )?(?:sees?|reads?)\b|\bonly you(?:,? (?:and|or) [^.]{1,60}?)? (?:can |may |will |should |now )?(?:sees?|reads?|opens?|finds?) (?!only\b)|\bonly (?:(?:the|your|its|their|a) )?(?:own )?(?:team|manager|owner|person|people|asker|agent|members?)\b(?:(?!\bonly\b)[^.,;:]){0,40}?(?<!\b(?:who|that|whom) )(?<!\b(?:who|that|whom) (?:can|may) )\b(?:sees?|reads?) (?:it|them|this|these|that|your)\b/i, is: 'swears who sees a thing: say who it is shared with, or leave it out' },
  { shape: /\b(?:nobody|no one) else (?:here |there )?(?:can |may |will |ever )?(?:sees?|reads?|opens?|finds?|joins?) (?:it|them|this|these|that|your|what)\b|\b(?:nobody|no one) (?:can |may |will |ever )?(?:sees?|reads?) (?:it|them|this|your \w+)(?=[.,;'’]|$)|\bsees?, and nobody else\b|\band nobody else (?:(?:can|may) )?(?:reads?|sees?|opens?)\b|\bread by [^.]{1,60}, and nobody else\b/i, is: 'swears that nobody else sees a thing: say who it is shared with, or leave it out' },
  { shape: /\b(?:read|seen|visible|shown|shared|opens?) only (?:by|to|with)\b|\b(?:read|seen|visible|shown|shared|opens?)\b[^.]{0,30}\b(?:for|to|by|with) (?:you|them|(?:its|the) (?:owner|person)) alone\b|\b(?:they|others|people|other people|the asker) (?:do not|don't|never|cannot|can't) see who\b|\b(?:asker|person who asked) (?:never sees?\b|sees none of\b)|\bprivate to you\b/i, is: 'swears who a thing is closed to: say who it is shared with, or leave it out' },
  { shape: /\bnever\b[^.]{0,20}\bwho(se)?\b|\bwho \w+ is never\b|\byou (do not|don't|never) (see|get|learn) (who|what|the chats?)\b/i, is: 'swears who is not counted or seen' },
  { shape: /\b(VAN|ORC)-\d{4}\b/, is: 'cites the decision behind it' },
  { shape: /\bby design\b|\bwe (chose|believe|think|built|designed)\b|\bso (that )?(it|they|this|nobody|no one|no \w+|an? \w+) never\b|\bnobody types\b|\b(never|not) (typed|by a (click|status))\b|\bbecause it was sure\b|\byour eyes open\b/i, is: 'defends how Vantage is built' },
];

/** What a piece of text does wrong, or nothing. */
export const narrates = (text: string): string | undefined => NARRATION.find((n) => n.shape.test(text))?.is;
