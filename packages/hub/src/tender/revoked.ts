/** What each authority took back, read from the lists its certificates name and kept until each says it is old. */
import { AsnConvert } from '@peculiar/asn1-schema';
import { CertificateList } from '@peculiar/asn1-x509';
import { limitedBody } from './limited.ts';
import { nameKey, serialKey, signsList, type Cert } from './certificates.ts';

const MAX_LIST = 32 * 1024 * 1024;
const FETCH_MS = 10_000;
/** How long after a failed read the same list is not asked for again. */
const RETRY_MS = 30_000;
/** How long past its next update a list is still trusted. */
const GRACE_MS = 3_600_000;

interface List {
  readonly next: number;
  readonly serials: ReadonlySet<string>;
}
interface Kept {
  list?: List;
  failed?: { readonly at: number; readonly why: string };
  reading?: Promise<void>;
}

/** A list from its bytes, held to the authority that must have signed it. */
function listOf(raw: Buffer, issuer: Cert): List {
  const pem = /-----BEGIN X509 CRL-----([\s\S]*?)-----END X509 CRL-----/.exec(raw.subarray(0, 64).toString('latin1').includes('-----BEGIN') ? raw.toString('latin1') : '');
  const l = AsnConvert.parse(pem ? Buffer.from(pem[1]!, 'base64') : raw, CertificateList);
  const t = l.tbsCertList;
  if (nameKey(t.issuer) !== issuer.subject) throw new Error('issued by another authority');
  if (!l.tbsCertListRaw || !signsList(issuer, { over: Buffer.from(l.tbsCertListRaw), by: l.signatureAlgorithm, signature: Buffer.from(l.signature) })) throw new Error('not signed by its authority');
  if (!t.nextUpdate) throw new Error('names no next update');
  return { next: t.nextUpdate.getTime().getTime(), serials: new Set((t.revokedCertificates ?? []).map((r) => serialKey(r.userCertificate))) };
}

export interface Revoked {
  /** Why a chain is refused, the device's certificate first and the root last; undefined where every one below the root still stands. */
  check(chain: readonly Cert[], now: number): Promise<{ readonly revoked: boolean; readonly why: string } | undefined>;
}

export function revokedLists(get: typeof fetch): Revoked {
  const kept = new Map<string, Kept>();
  const read = async (k: Kept, at: string, issuer: Cert, now: number): Promise<void> => {
    try {
      const res = await get(at, { signal: AbortSignal.timeout(FETCH_MS) });
      if (!res.ok) throw new Error(`answered ${res.status}`);
      const raw = await limitedBody(res.body, MAX_LIST);
      if (!raw) throw new Error('is too large');
      const list = listOf(raw, issuer);
      if (now >= list.next + GRACE_MS) throw new Error('is out of date');
      k.list = list;
      delete k.failed;
    } catch (err) {
      k.failed = { at: now, why: `${at} ${(err as Error).message}` };
    }
  };
  const current = async (at: string, issuer: Cert, now: number): Promise<List | string> => {
    const key = `${at} ${issuer.der.toString('base64')}`;
    const k = kept.get(key) ?? {};
    kept.set(key, k);
    if (k.list && now < k.list.next) return k.list;
    if (!k.failed || now - k.failed.at >= RETRY_MS) await (k.reading ??= read(k, at, issuer, now).finally(() => delete k.reading));
    return k.list && now < k.list.next + GRACE_MS ? k.list : (k.failed?.why ?? `${at} is out of date`);
  };
  return {
    async check(chain, now) {
      for (const [i, cert] of chain.slice(0, -1).entries()) {
        const whys: string[] = [];
        let list: List | undefined;
        for (const at of cert.lists.filter((u) => /^https?:\/\//.test(u))) {
          const got = await current(at, chain[i + 1]!, now);
          if (typeof got !== 'string') {
            list = got;
            break;
          }
          whys.push(got);
        }
        if (!list) return { revoked: false, why: `${cert.cn}: ${whys.join('; ') || 'names no list'}` };
        if (list.serials.has(cert.serial)) return { revoked: true, why: `${cert.cn}: ${cert.serial}` };
      }
      return undefined;
    },
  };
}
