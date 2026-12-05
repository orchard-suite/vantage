/** The checks every site passes before it leaves; an estate adds its own as commands. */
import type { Check } from '../check.ts';
import { outsideCheck } from './outside.ts';
import { renderCheck } from './render.ts';
import { secretsCheck } from './secrets.ts';

export const SITE_CHECKS: readonly Check[] = [outsideCheck, secretsCheck, renderCheck];
export { outsideCheck, servedAt } from './outside.ts';
export { secretsCheck, SECRET_SHAPES } from './secrets.ts';
export { renderCheck } from './render.ts';
export { commandCheck, CommandCheckSpecSchema, CommandChecksSchema, type CommandCheckSpec } from './command.ts';
