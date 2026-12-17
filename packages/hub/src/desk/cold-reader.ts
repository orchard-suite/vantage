/**
 * The one reader every card, question, page, and title of the hub is
 * written for and judged as (VAN-0014 point 1): its instructions, read
 * once. Explain writes by them, the cold reader judges by them, and the
 * title judge reads every title an agent writes by them (VAN-0023).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const COLD_READER = readFileSync(join(import.meta.dir, 'cold-reader.md'), 'utf8');
