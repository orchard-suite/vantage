/**
 * The shape of the data each page is drawn from, as a short print of its
 * type. A page left open across a release keeps its own code; it goes on
 * drawing what a newer hub answers exactly while the print of that page's
 * shape is the one it was drawn with. The prints are worked out from the
 * types when the app is built, so they are never written or moved by hand.
 */
import { createHash } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import ts from '@typescript/typescript6';
import type { Shapes } from '../hub/src/web/shapes.ts';

/** Lines as a short name for exactly those lines. */
const short = (lines: readonly string[]): string => createHash('sha256').update(lines.join('\n')).digest('base64url').slice(0, 16);

const WEB = 'packages/hub/src/web';

/** An interface as text, and the interfaces its text names. */
interface Named {
  text: string;
  readonly names: Set<string>;
}

/** Writes types as text that is the same whenever the shape is: an interface once, by its name, and everything else where it stands. */
class Shape {
  private readonly named = new Map<string, Named>();
  /** The interfaces named by the text being written. */
  private names = new Set<string>();
  /** The types written in place that the text being written is inside of, so one that holds itself ends. */
  private open: ts.Type[] = [];

  constructor(
    private readonly checker: ts.TypeChecker,
    private readonly root: string,
  ) {}

  print(type: ts.Type): string {
    const top = this.apart(() => this.text(type));
    const reached = new Set<string>();
    const reach = (names: ReadonlySet<string>): void => {
      for (const n of names) {
        if (reached.has(n)) continue;
        reached.add(n);
        reach(this.named.get(n)!.names);
      }
    };
    reach(top.names);
    return short([top.text, ...[...reached].sort().map((n) => `${n}=${this.named.get(n)!.text}`)]);
  }

  /** Writes text on its own, whatever it is written from, and says which interfaces it names. */
  private apart(write: () => string): Named {
    const [names, open] = [this.names, this.open];
    this.names = new Set();
    this.open = [];
    const made = { text: write(), names: this.names };
    this.names = names;
    this.open = open;
    return made;
  }

  private text(type: ts.Type): string {
    if (type.isUnion()) return `(${type.types.map((t) => this.text(t)).sort().join('|')})`;
    if (!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection))) return this.checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation);
    if (this.checker.isArrayType(type) || this.checker.isTupleType(type)) return `${this.checker.isTupleType(type) ? 'tuple' : 'array'}[${this.checker.getTypeArguments(type as ts.TypeReference).map((t) => this.text(t)).join(',')}]`;
    const name = this.nameOf(type);
    if (name) {
      this.names.add(name);
      if (!this.named.has(name)) {
        // Held before it is written, so an interface that holds itself ends.
        this.named.set(name, { text: '', names: new Set() });
        this.named.set(name, this.apart(() => this.fields(type)));
      }
      return name;
    }
    const at = this.open.indexOf(type);
    if (at >= 0) return `^${this.open.length - at}`;
    this.open.push(type);
    const text = this.fields(type);
    this.open.pop();
    return text;
  }

  /** An interface's own name and file; none for a type written in place, or one made from another by its arguments. */
  private nameOf(type: ts.Type): string | undefined {
    const from = type.getSymbol();
    if (!from || !(from.flags & ts.SymbolFlags.Interface) || (type as ts.TypeReference).typeArguments?.length) return undefined;
    const file = from.declarations?.[0]?.getSourceFile().fileName;
    return file ? `${relative(this.root, file)}#${from.name}` : undefined;
  }

  private fields(type: ts.Type): string {
    const own = this.checker.getPropertiesOfType(type).map((p) => `${JSON.stringify(p.name)}${p.flags & ts.SymbolFlags.Optional ? '?' : ''}:${this.text(this.checker.getTypeOfSymbol(p))}`);
    const keyed = this.checker.getIndexInfosOfType(type).map((i) => `[${this.text(i.keyType)}]:${this.text(i.type)}`);
    return `{${[...own, ...keyed].sort().join(';')}}`;
  }
}

/** The exported type of a file, by name. */
function exported(program: ts.Program, file: string, name: string): ts.Type {
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(file);
  const module = source && checker.getSymbolAtLocation(source);
  const found = module && checker.getExportsOfModule(module).find((s) => s.name === name);
  if (!found) throw new Error(`${file} exports no type ${name}, so the app's pages have no shape to print`);
  return checker.getDeclaredTypeOfSymbol(found);
}

/** The prints of every page's shape and the frame's, from the repository at root. */
export function pageShapes(root: string): Shapes {
  const config = join(root, 'tsconfig.json');
  // Only the options are wanted: listing every file the config covers costs more than reading them.
  const { options } = ts.parseJsonConfigFileContent(ts.readConfigFile(config, ts.sys.readFile).config, { ...ts.sys, readDirectory: () => [] }, dirname(config));
  const page = join(root, WEB, 'app-page.ts');
  const frame = join(root, WEB, 'frame-model.ts');
  const program = ts.createProgram([page, frame], options);
  const checker = program.getTypeChecker();
  const shape = new Shape(checker, root);
  const model = exported(program, page, 'PageModel');
  const field = (t: ts.Type, name: string): ts.Type => {
    const p = checker.getPropertyOfType(t, name);
    if (!p) throw new Error(`a page's model has no ${name}, so its shape has no print`);
    return checker.getTypeOfSymbol(p);
  };
  // What every page answers around its view: a change there is a change to them all.
  const around = checker
    .getPropertiesOfType(model)
    .filter((p) => p.name !== 'view')
    .map((p) => `${p.name}${p.flags & ts.SymbolFlags.Optional ? '?' : ''}:${shape.print(checker.getTypeOfSymbol(p))}`)
    .sort()
    .join(';');
  const view = field(model, 'view');
  const kinds = new Map<string, string[]>();
  for (const v of view.isUnion() ? view.types : [view]) {
    const kind = field(v, 'kind');
    if (!kind.isStringLiteral()) throw new Error(`a view's kind is ${checker.typeToString(kind)}, not one name, so its shape has no print`);
    kinds.set(kind.value, [...(kinds.get(kind.value) ?? []), shape.print(v)]);
  }
  const pages = Object.fromEntries([...kinds].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, prints]) => [k, short([around, ...prints.sort()])]));
  return { pages, frame: shape.print(exported(program, frame, 'FrameModel')) };
}
