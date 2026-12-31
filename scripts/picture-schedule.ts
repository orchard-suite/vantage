/**
 * The daily retake of the guide's films and pictures (picture-run.ts), kept
 * by the machine that keeps the eval run's schedule.
 *
 *   bun scripts/picture-schedule.ts            install or refresh the schedule on this machine
 *   bun scripts/picture-schedule.ts --now      install it, and take them now
 *   bun scripts/picture-schedule.ts --remove   take it off this machine
 */
import { HOME } from './picture-run.ts';
import { schedule, type Job } from './schedule.ts';

export const PICTURE_JOB: Job = { label: 'org.orchard-suite.vantage.guide-pictures', run: ['picture-run.ts'], when: { hour: 5 }, home: HOME };

if (import.meta.main) schedule(PICTURE_JOB, process.argv.slice(2), 'each day at 5:00 it takes the guide\'s films and pictures again, and lands the ones whose screen changed');
