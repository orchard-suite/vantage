/**
 * The eval hub's names that the judge reads, apart from the hub itself, so
 * the judge and every eval run start without loading the hub's code.
 */
/** The variable that names the eval hub's port, to the hub and to each case's scaffold. */
export const EVAL_HUB_PORT_ENV = 'VANTAGE_EVAL_HUB_PORT';
/** The file in the cases' folder that names the eval hub's port to each case's scaffold. */
export const EVAL_HUB_PORT_FILE = '.port';
/** The file in a run's workspace that holds every reply the run sent, in order: the plugin's own stop hook keeps it there when the judge names it. It starts empty, so a run that never ended a turn is graded on no reply. */
export const REPLY_FILE = '.hub/reply.md';
/** The path that lists the runs whose hub stopped before its run was over, as a JSON list of `{ name, why }`. */
export const LOST_PATH = '/lost';
