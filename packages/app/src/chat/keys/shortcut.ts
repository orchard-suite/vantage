// upstream: t3code thread.keys@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * A key binding as text and as the matcher reads it, from T3's shared
 * keybindings: a shortcut such as `mod+shift+s`, where `mod` is Command on a
 * Mac and Control elsewhere, and a `when` condition over the page's state,
 * such as `composerFocus && !turnRunning`. Matching reads the key a person
 * meant, on any keyboard layout. A rule that does not parse is dropped.
 */
import { createKeybindingShortcutMatcher, isMacPlatform, type ShortcutEventLike, type ShortcutKeyboardLayoutMap } from './matching.ts';

export interface KeybindingShortcut {
  readonly key: string;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly modKey: boolean;
}

export type KeybindingWhenNode =
  | { readonly type: 'identifier'; readonly name: string }
  | { readonly type: 'not'; readonly node: KeybindingWhenNode }
  | { readonly type: 'and'; readonly left: KeybindingWhenNode; readonly right: KeybindingWhenNode }
  | { readonly type: 'or'; readonly left: KeybindingWhenNode; readonly right: KeybindingWhenNode };

export interface KeybindingRule<C extends string = string> {
  readonly key: string;
  readonly command: C;
  readonly when?: string;
}

export interface ResolvedKeybindingRule<C extends string = string> {
  readonly command: C;
  readonly shortcut: KeybindingShortcut;
  readonly whenAst?: KeybindingWhenNode;
}

export const MAX_WHEN_EXPRESSION_DEPTH = 64;
export const MAX_KEYBINDINGS_COUNT = 256;

function normalizeKeyToken(token: string): string {
  if (token === 'space') return ' ';
  if (token === 'esc') return 'escape';
  return token;
}

export function parseKeybindingShortcut(value: string): KeybindingShortcut | null {
  const tokens = value
    .toLowerCase()
    .split('+')
    .map((token) => token.trim());
  let trailingEmptyCount = 0;
  while (tokens[tokens.length - 1] === '') {
    trailingEmptyCount += 1;
    tokens.pop();
  }
  if (trailingEmptyCount === 2) tokens.push('+');
  else if (trailingEmptyCount !== 0) return null;
  if (tokens.length === 0 || tokens.some((token) => token.length === 0)) return null;

  let key: string | null = null;
  let metaKey = false;
  let ctrlKey = false;
  let shiftKey = false;
  let altKey = false;
  let modKey = false;
  for (const token of tokens) {
    switch (token) {
      case 'cmd':
      case 'meta':
        metaKey = true;
        break;
      case 'ctrl':
      case 'control':
        ctrlKey = true;
        break;
      case 'shift':
        shiftKey = true;
        break;
      case 'alt':
      case 'option':
        altKey = true;
        break;
      case 'mod':
        modKey = true;
        break;
      default:
        if (key !== null || /\s/.test(token)) return null;
        key = normalizeKeyToken(token);
    }
  }
  return key === null ? null : { key, metaKey, ctrlKey, shiftKey, altKey, modKey };
}

type WhenToken = { readonly type: 'identifier'; readonly value: string } | { readonly type: 'not' | 'and' | 'or' | 'lparen' | 'rparen' };

function tokenizeWhenExpression(expression: string): WhenToken[] | null {
  const tokens: WhenToken[] = [];
  let index = 0;
  while (index < expression.length) {
    const current = expression[index]!;
    if (/\s/.test(current)) {
      index += 1;
      continue;
    }
    const two = expression.slice(index, index + 2);
    if (two === '&&' || two === '||') {
      tokens.push({ type: two === '&&' ? 'and' : 'or' });
      index += 2;
      continue;
    }
    const single = current === '!' ? 'not' : current === '(' ? 'lparen' : current === ')' ? 'rparen' : null;
    if (single) {
      tokens.push({ type: single });
      index += 1;
      continue;
    }
    const identifier = /^[A-Za-z_][A-Za-z0-9_.-]*/.exec(expression.slice(index));
    if (!identifier) return null;
    tokens.push({ type: 'identifier', value: identifier[0] });
    index += identifier[0].length;
  }
  return tokens;
}

export function parseKeybindingWhenExpression(expression: string): KeybindingWhenNode | null {
  const tokens = tokenizeWhenExpression(expression);
  if (!tokens || tokens.length === 0) return null;
  let index = 0;

  const parsePrimary = (depth: number): KeybindingWhenNode | null => {
    if (depth > MAX_WHEN_EXPRESSION_DEPTH) return null;
    const token = tokens[index];
    if (!token) return null;
    if (token.type === 'identifier') {
      index += 1;
      return { type: 'identifier', name: token.value };
    }
    if (token.type !== 'lparen') return null;
    index += 1;
    const inner = parseOr(depth + 1);
    if (!inner || tokens[index]?.type !== 'rparen') return null;
    index += 1;
    return inner;
  };
  const parseUnary = (depth: number): KeybindingWhenNode | null => {
    let notCount = 0;
    while (tokens[index]?.type === 'not') {
      index += 1;
      notCount += 1;
      if (notCount > MAX_WHEN_EXPRESSION_DEPTH) return null;
    }
    let node = parsePrimary(depth);
    if (!node) return null;
    for (; notCount > 0; notCount -= 1) node = { type: 'not', node };
    return node;
  };
  const parseBinary = (op: 'and' | 'or', next: (depth: number) => KeybindingWhenNode | null) => (depth: number) => {
    const first = next(depth);
    if (!first) return null;
    let left: KeybindingWhenNode = first;
    while (tokens[index]?.type === op) {
      index += 1;
      const right = next(depth);
      if (!right) return null;
      left = { type: op, left, right };
    }
    return left;
  };
  const parseAnd = parseBinary('and', parseUnary);
  const parseOr: (depth: number) => KeybindingWhenNode | null = parseBinary('or', parseAnd);

  const ast = parseOr(0);
  return ast && index === tokens.length ? ast : null;
}

export function compileResolvedKeybindingRule<C extends string>(rule: KeybindingRule<C>): ResolvedKeybindingRule<C> | null {
  const shortcut = parseKeybindingShortcut(rule.key);
  if (!shortcut) return null;
  if (rule.when === undefined) return { command: rule.command, shortcut };
  const whenAst = parseKeybindingWhenExpression(rule.when);
  return whenAst ? { command: rule.command, shortcut, whenAst } : null;
}

export function compileResolvedKeybindingsConfig<C extends string>(config: ReadonlyArray<KeybindingRule<C>>): ReadonlyArray<ResolvedKeybindingRule<C>> {
  return config.flatMap((rule) => compileResolvedKeybindingRule(rule) ?? []).slice(-MAX_KEYBINDINGS_COUNT);
}

/** The page's state a `when` condition reads. A name it does not hold is false. */
export type ShortcutContext = Readonly<Record<string, boolean>>;

export function evaluateWhenNode(node: KeybindingWhenNode, context: ShortcutContext): boolean {
  switch (node.type) {
    case 'identifier':
      if (node.name === 'true') return true;
      if (node.name === 'false') return false;
      return Object.hasOwn(context, node.name) && Boolean(context[node.name]);
    case 'not':
      return !evaluateWhenNode(node.node, context);
    case 'and':
      return evaluateWhenNode(node.left, context) && evaluateWhenNode(node.right, context);
    case 'or':
      return evaluateWhenNode(node.left, context) || evaluateWhenNode(node.right, context);
  }
}

/** Options for reading a press: the machine, the keyboard's layout, and the page's state. */
export interface ShortcutResolveOptions<C extends string> {
  readonly platform: string;
  readonly keyboardLayoutMap?: ShortcutKeyboardLayoutMap | undefined;
  /** The page's state, read only once a binding's key matches the press. */
  readonly readContext: () => ShortcutContext;
  /** The commands the caller handles; when no binding for the key is one, the state is never read. */
  readonly matchCommand?: ((command: C) => boolean) | undefined;
}

function matchShortcutCommand<C extends string>(event: ShortcutEventLike, keybindings: ReadonlyArray<ResolvedKeybindingRule<C>>, options: ShortcutResolveOptions<C>, allowDottedIFallback: boolean, filterCommands: boolean): C | null {
  const { keys, matches } = createKeybindingShortcutMatcher(event, options.platform, options.keyboardLayoutMap, allowDottedIFallback);
  const candidates: number[] = [];
  keybindings.forEach((binding, index) => {
    if (keys.has(binding.shortcut.key)) candidates.push(index);
  });
  if (candidates.length === 0) return null;
  candidates.reverse();
  const matchCommand = filterCommands ? options.matchCommand : undefined;
  if (matchCommand && !candidates.some((index) => matchCommand(keybindings[index]!.command) && matches(keybindings[index]!.shortcut))) return null;
  // Most presses match no shortcut, so the state is read only once one does.
  let context: ShortcutContext | undefined;
  for (const index of candidates) {
    const binding = keybindings[index]!;
    if (!matches(binding.shortcut)) continue;
    if (binding.whenAst && !evaluateWhenNode(binding.whenAst, (context ??= { isMac: isMacPlatform(options.platform), editableFocus: false, ...options.readContext() }))) continue;
    return binding.command;
  }
  return null;
}

/** The command a key press is: the last rule whose shortcut matches and whose condition holds. */
export function resolveShortcutCommand<C extends string>(event: ShortcutEventLike, keybindings: ReadonlyArray<ResolvedKeybindingRule<C>>, options: ShortcutResolveOptions<C>): C | null {
  const isDottedI = event.key.toLowerCase() === 'i\u0307';
  // An exact match the caller does not handle must still block the dotted-I fallback.
  const match = (fallback: boolean, filter: boolean) => matchShortcutCommand(event, keybindings, options, fallback, filter);
  return match(false, !isDottedI) ?? (isDottedI ? match(true, true) : null);
}

export function formatShortcutKeyLabel(key: string): string {
  if (key === ' ') return 'Space';
  if (key.length === 1) return key.toUpperCase();
  if (key === 'escape') return 'Esc';
  if (key === 'arrowup') return 'Up';
  if (key === 'arrowdown') return 'Down';
  if (key === 'arrowleft') return 'Left';
  if (key === 'arrowright') return 'Right';
  if (key === 'pageup') return 'PageUp';
  if (key === 'pagedown') return 'PageDown';
  return key.slice(0, 1).toUpperCase() + key.slice(1);
}

export function formatShortcutKeyParts(shortcut: KeybindingShortcut, platform: string): readonly string[] {
  const useMetaForMod = isMacPlatform(platform);
  const parts: string[] = [];
  if (shortcut.ctrlKey || (shortcut.modKey && !useMetaForMod)) parts.push(useMetaForMod ? '\u2303' : 'Ctrl');
  if (shortcut.altKey) parts.push(useMetaForMod ? '\u2325' : 'Alt');
  if (shortcut.shiftKey) parts.push(useMetaForMod ? '\u21e7' : 'Shift');
  if (shortcut.metaKey || (shortcut.modKey && useMetaForMod)) parts.push(useMetaForMod ? '\u2318' : 'Meta');
  parts.push(formatShortcutKeyLabel(shortcut.key));
  return parts;
}

export function formatShortcutLabel(shortcut: KeybindingShortcut, platform: string): string {
  const parts = formatShortcutKeyParts(shortcut, platform);
  return isMacPlatform(platform) ? parts.join('') : parts.join('+');
}

export function shortcutConflictKey(shortcut: KeybindingShortcut, platform: string): string {
  const useMetaForMod = isMacPlatform(platform);
  const metaKey = shortcut.metaKey || (shortcut.modKey && useMetaForMod);
  const ctrlKey = shortcut.ctrlKey || (shortcut.modKey && !useMetaForMod);
  return [shortcut.key, metaKey ? 'meta' : '', ctrlKey ? 'ctrl' : '', shortcut.shiftKey ? 'shift' : '', shortcut.altKey ? 'alt' : ''].join('|');
}

/** The shortcuts that run a command in this state: its own rules that no later rule for the same keys takes. */
export function effectiveShortcutsForCommand<C extends string>(keybindings: ReadonlyArray<ResolvedKeybindingRule<C>>, command: C, platform: string, context: ShortcutContext): KeybindingShortcut[] {
  // Only bindings for the same key at or after the command's first rule can claim or shadow it.
  let singleKey: string | null = null;
  let boundKeys: Set<string> | null = null;
  let firstCommandIndex = -1;
  for (let index = 0; index < keybindings.length; index += 1) {
    const binding = keybindings[index];
    if (!binding || binding.command !== command) continue;
    if (firstCommandIndex === -1) firstCommandIndex = index;
    const key = binding.shortcut.key;
    if (singleKey === null) singleKey = key;
    else if (singleKey !== key) {
      boundKeys ??= new Set([singleKey]);
      boundKeys.add(key);
    }
  }
  if (singleKey === null) return [];
  const claimed = new Set<string>();
  const effective: KeybindingShortcut[] = [];
  for (let index = keybindings.length - 1; index >= firstCommandIndex; index -= 1) {
    const binding = keybindings[index];
    if (!binding) continue;
    const key = binding.shortcut.key;
    if (boundKeys === null ? key !== singleKey : !boundKeys.has(key)) continue;
    if (binding.whenAst && !evaluateWhenNode(binding.whenAst, context)) continue;
    const conflict = shortcutConflictKey(binding.shortcut, platform);
    if (claimed.has(conflict)) continue;
    claimed.add(conflict);
    if (binding.command === command) effective.push(binding.shortcut);
  }
  return effective;
}

/** The key a command runs on in this state, as a hint shows it; none when it has none. */
export function shortcutLabelForCommand<C extends string>(keybindings: ReadonlyArray<ResolvedKeybindingRule<C>>, command: C | null, platform: string, context: ShortcutContext): string | null {
  if (command === null) return null;
  const shortcut = effectiveShortcutsForCommand(keybindings, command, platform, context)[0];
  return shortcut ? formatShortcutLabel(shortcut, platform) : null;
}
