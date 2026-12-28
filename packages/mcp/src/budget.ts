/**
 * Every budget the agent door is held to, in one place. A task's budget is
 * its disk cost by rule; these are the sizes that rule cannot give. A
 * change may lower a standing ceiling. Raising one is a decision, recorded
 * in VAN-0002.
 */
export const BUDGET = {
  /** The most characters one read answers, across every address in the call. Past it the answer stops at a line and names the call that reads on. */
  readChars: 24_000,
  /** The most characters one outline answers. */
  outlineChars: 8_000,
  /** The most characters a program's card answers (VAN-0003): every part, with as many rows as fit. Set inside the outline's limit, so the card is one outline. */
  programChars: 6_000,
  /** The most lines one find answers, and the most characters of one of them. */
  findLines: 40,
  findLineChars: 240,
  /** The most rows one list answers (comments, counts by thing); past it the answer names the call that reads on. */
  listRows: 30,
  /** The most characters any answer holds. A tool that lists keeps under it by its own paging; the door stops any answer past it at a line, as a last guard. */
  answerChars: 32_000,
  /** What one hub call may cost above the same task on a disk: the address, the answer line, and the URL of the thing it names (VAN-0005). */
  addressAllowance: 160,
  /** What an agent holds before it works. */
  standing: {
    /** The tool list a hub sends by default, as JSON. Measured 7,351 at the first release of the small core. */
    coreTools: 7_500,
    /** The same on a laptop, where the bridge adds paths, checkout, and sync. Measured 9,153. */
    laptopTools: 9_500,
    /** The connect instructions. Measured 1,474 on a hub and 1,641 on a laptop, with the rewrite, lease, and worktree rules (VAN-3066), the rule that work is tracked (VAN-3169), where an item's path is read (VAN-3182), and the rule that go means build, with what an agent asks and tells (VAN-3186): 1,666 and 1,833 with it; and the rule that advice is weighed as a fix (VAN-0026): 1,957 and 2,124 with it; and where Vantage's own guide is: 1,977 and 2,144. */
    instructions: 2_150,
    /** The first paragraph of the instructions. Codex asks that the first 512 characters stand alone. */
    instructionsLead: 512,
    /** The descriptions of every skill the plugin ships. Measured 2,419 with twelve skills. */
    skillDescriptions: 2_500,
    /** A person's whole stack of instructions, every layer's text (VAN-0027): the estate's, each domain's and program's, the persona, their facts, and their own. Measured 43,293 for a person at work who holds four domains, the largest on December 19, 2026. Their own layer gets the room the rest leaves. */
    stack: 44_000,
    /** The one line the session hook prints in a mapped repository: how many lines bind it, the copy's path, and the held check (VAN-5007). */
    sessionLine: 400,
  },
} as const;
