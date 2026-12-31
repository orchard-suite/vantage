/**
 * The host contract (ORC-0077): the one way the hub talks to anything
 * that runs an agent conversation. `contract.ts` is the frames,
 * `suite.ts` the cases every host passes, and `reference.ts` the
 * smallest host that keeps them. `carrier.ts` carries the frames between a
 * hub and a host on a machine the hub cannot call.
 */
export * from './contract.ts';
export { ASKS, QUESTION_ASKED, scripted, type Script } from './test-agent.ts';
export { Lines, commandWire, splitter, type Wire } from './wire.ts';
export { Bench, Failed, expect, type Ask } from './bench.ts';
export { CASES, runSuite, type SuiteOptions, type SuiteReport } from './suite.ts';
export { PART_STOPPED, ReferenceHost, type Act, type Flaw, type ReferenceOptions } from './reference.ts';
export { CHECK_HELP, checkCommand } from './check.ts';
export { olderRunner, RUNNER, runnerFile, runnerUrl, type Platform, type Runner } from './runner.ts';
export { carry, eventData, hubLine, LineRefused, type Carried, type CarrierOptions, type Fetch, type Line } from './carrier.ts';
