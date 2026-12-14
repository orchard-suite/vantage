/** `vantage host`: the host contract's commands (ORC-0077). */
import { CHECK_HELP, checkCommand } from '@vantage/host';

export const HOST_HELP = `  ${CHECK_HELP}`;

export async function hostCommand(argv: readonly string[]): Promise<number> {
  if (argv[0] === 'check') return checkCommand(argv.slice(1));
  console.log(HOST_HELP);
  return 2;
}
