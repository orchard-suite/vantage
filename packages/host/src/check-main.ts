/** The suite as a file of its own: `bun build` makes it one script a host's repository runs with node. */
import { checkCommand } from './check.ts';

process.exit(await checkCommand(process.argv.slice(2)));
