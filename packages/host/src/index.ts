/**
 * The host contract (ORC-0077): the one way the hub talks to anything
 * that runs an agent conversation. `contract.ts` is the frames,
 * `suite.ts` the cases every host passes, and `reference.ts` the
 * smallest host that keeps them.
 */
export * from './contract.ts';
export { ASKS, scripted, type Script } from './test-agent.ts';
export { Lines, commandWire, splitter, type Wire } from './wire.ts';
export { Bench, Failed, expect, type Ask } from './bench.ts';
export { CASES, runSuite, type SuiteOptions, type SuiteReport } from './suite.ts';
export { ReferenceHost, type Flaw, type ReferenceOptions } from './reference.ts';
export { CHECK_HELP, checkCommand } from './check.ts';
