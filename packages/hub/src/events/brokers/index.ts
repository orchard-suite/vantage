/** The brokers the hub ships, by id; a new one is one file and a line here. */
import type { Broker } from '../broker.ts';
import { httpBroker } from './http.ts';
import { serviceBusBroker } from './service-bus.ts';

export const BROKERS: ReadonlyMap<string, Broker> = new Map<string, Broker>([
  [serviceBusBroker.id, serviceBusBroker as Broker],
  [httpBroker.id, httpBroker as Broker],
]);
