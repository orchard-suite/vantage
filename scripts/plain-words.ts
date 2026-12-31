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
