/** The one rule of markdown-it that its published types leave out. */
declare module 'markdown-it/lib/rules_block/html_block.mjs' {
  import type { RuleBlock } from 'markdown-it/lib/parser_block.mjs';
  const htmlBlock: RuleBlock;
  export default htmlBlock;
}
