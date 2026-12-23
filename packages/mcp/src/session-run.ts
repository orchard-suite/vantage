/** The run a laptop session is, by the id its agent runtime already holds (VAN-3167). */
const RUN_ID = /^[A-Za-z0-9._-]{1,100}$/;

/**
 * The run this session is: the agent runtime's own session id when it has
 * one, so the estate's meter knows the run by the id it already holds. A
 * session is one run for the life of its process (VAN-3167), so the run
 * the session's first hook kept (VANTAGE_SESSION_RUN, which the launcher
 * reads) comes before the id the runtime names now.
 */
export function sessionRun(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const id = (env.VANTAGE_SESSION_RUN?.trim() || env.CLAUDE_CODE_SESSION_ID)?.trim();
  return id && RUN_ID.test(id) ? id : undefined;
}
