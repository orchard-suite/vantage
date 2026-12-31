/**
 * Who reads the whole hub's gauges (VAN-3107). A gauge that counts rows
 * says the same from every process, so one process reads them all at each
 * export and the others report only themselves. The process that reads
 * keeps the turn while it goes on asking, so each chart stays one series;
 * one that stops gives it up, and one that died loses it when its time is
 * out. Every process that serves or works may take the turn: the queue's
 * wait is still told when no worker runs.
 */
import type { BatchObservableCallback, Meter, ObservableCallback } from '@opentelemetry/api';
import type { Db } from '../db/db.ts';

/** How long a turn holds past its last export: two exports, so one late export never hands it over. */
export const TURN_MS = 60_000;

export interface GaugeTurn {
  /** Whether this process reads the hub's gauges now. The gauges of one export ask together, and the database is asked once. */
  mine(): Promise<boolean>;
  /** Gives the turn up, so the next process to export takes it. */
  end(): Promise<void>;
}

export function gaugeTurn(db: Db, holder: string): GaugeTurn {
  let asked: Promise<boolean> | undefined;
  const ask = async (): Promise<boolean> => {
    try {
      const rows = await db.query('update gauge_reader set holder = $1, until = now() + make_interval(secs => $2) where holder = $1 or until <= now() returning holder', [holder, TURN_MS / 1000]);
      return rows.length > 0;
    } catch {
      // The database is down or closed: nothing could be read either, and readiness reports the outage.
      return false;
    }
  };
  return {
    mine: () => (asked ??= ask().finally(() => (asked = undefined))),
    end: async () => {
      await db.query('update gauge_reader set until = now() where holder = $1', [holder]);
    },
  };
}

/** The meter for the hub's gauges: what is registered on it is read only while `mine` says this process has the turn. */
export function turnMeter(meter: Meter, mine: () => Promise<boolean>): Meter {
  const gauge: Meter['createObservableGauge'] = (name, options) => {
    const g = meter.createObservableGauge(name, options);
    const add = g.addCallback.bind(g);
    g.addCallback = (read: ObservableCallback) => add(async (r) => void ((await mine()) && (await read(r))));
    return g;
  };
  const batch: Meter['addBatchObservableCallback'] = (read: BatchObservableCallback, of) => meter.addBatchObservableCallback(async (r) => void ((await mine()) && (await read(r))), of);
  return new Proxy(meter, { get: (m, k) => (k === 'createObservableGauge' ? gauge : k === 'addBatchObservableCallback' ? batch : Reflect.get(m, k, m)) });
}
