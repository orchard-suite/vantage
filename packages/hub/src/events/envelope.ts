/**
 * The CloudEvents 1.0 envelope every event on the estate's broker wears
 * (Orchard decision 1008), in its structured JSON form. The suite's own
 * fields ride twice: as extension attributes a broker's filter can match
 * (actor, authority, cause, and effects as one space-separated string),
 * and whole in the data, where a receiver reads them. The suite publishes
 * no TypeScript envelope of its own, so this module is the hub's.
 */
import { z } from 'zod';

export const SPEC_VERSION = '1.0';
/** The media type of one event in structured mode (the CloudEvents JSON format). */
export const CLOUDEVENTS_JSON = 'application/cloudevents+json; charset=utf-8';

/** Who made a change, under what authority, why, and what it changed. */
export interface SuiteAttributes {
  /** `person:<id>`, `agent:<id>`, `app:<client>`, or `system:hub`. */
  readonly actor: string;
  /** What let the actor make it: `person:<id>`, `delegation:<n>`, `proposal:<key>`, `app:<client>`, or `proof`. */
  readonly authority: string;
  /** What started it: a write's key, a proposal, proof, or another event. */
  readonly cause: string;
  /** The addresses it changed: item keys, `status/<scope>@<n>`, `delegations/<n>`. */
  readonly effects: readonly string[];
}

/** One event in the structured JSON form. */
export interface CloudEvent<D = unknown> {
  readonly specversion: typeof SPEC_VERSION;
  readonly id: string;
  /** A URI reference naming where it happened. */
  readonly source: string;
  readonly type: string;
  readonly subject?: string;
  /** RFC 3339. */
  readonly time?: string;
  readonly datacontenttype?: string;
  readonly data?: D;
  readonly actor?: string;
  readonly authority?: string;
  readonly cause?: string;
  readonly effects?: string;
}

/** What the hub puts in an event's data besides its suite fields. */
export type EventData = Readonly<Record<string, unknown>>;

export interface EnvelopeInput {
  readonly id: string;
  readonly source: string;
  readonly type: string;
  readonly subject: string;
  readonly time: string;
  readonly suite: SuiteAttributes;
  readonly data: EventData;
}

/** The envelope of one event, with the suite's fields as extensions and in its data. */
export function envelope(e: EnvelopeInput): CloudEvent<EventData & { readonly suite: SuiteAttributes }> {
  return {
    specversion: SPEC_VERSION,
    id: e.id,
    source: e.source,
    type: e.type,
    subject: e.subject,
    time: e.time,
    datacontenttype: 'application/json',
    actor: e.suite.actor,
    authority: e.suite.authority,
    cause: e.suite.cause,
    effects: e.suite.effects.join(' '),
    data: { ...e.data, suite: e.suite },
  };
}

/** An extension's name: lower-case letters and digits, at most 20 (the spec's advice). */
const EXTENSION = /^[a-z0-9]{1,20}$/;
const CORE = new Set(['specversion', 'id', 'source', 'type', 'subject', 'time', 'datacontenttype', 'dataschema', 'data', 'data_base64']);

const Structured = z
  .object({
    specversion: z.literal(SPEC_VERSION),
    id: z.string().min(1).max(200),
    source: z.string().min(1).max(500),
    type: z.string().min(1).max(200),
    subject: z.string().min(1).max(500).optional(),
    time: z.iso.datetime({ offset: true }).optional(),
    datacontenttype: z.string().optional(),
    dataschema: z.string().optional(),
    data: z.unknown().optional(),
  })
  .catchall(z.union([z.string(), z.number().int(), z.boolean()]));

/** Reads one structured event, or throws with what is wrong in words a sender can fix. */
export function parseCloudEvent(raw: unknown): CloudEvent<unknown> {
  const r = Structured.safeParse(raw);
  if (!r.success) {
    const i = r.error.issues[0]!;
    throw new Error(`not a CloudEvents ${SPEC_VERSION} event in structured JSON: ${i.path.join('.') || 'the event'} ${i.message}`);
  }
  for (const k of Object.keys(r.data)) if (!CORE.has(k) && !EXTENSION.test(k)) throw new Error(`not a CloudEvents ${SPEC_VERSION} event: the extension ${k} is not lower-case letters and digits`);
  if (r.data.datacontenttype && !/json/i.test(r.data.datacontenttype)) throw new Error(`the event's data must be JSON, not ${r.data.datacontenttype}`);
  return r.data as CloudEvent<unknown>;
}
