/**
 * The door a device proves itself at, the same one every member of the suite
 * holds (platformkit's `device`): `Authorization: Device <compact JWS>`, a
 * short proof signed with the device's own key for this one request, its
 * certificates beside it. The door holds it to five things: the
 * certificates chain to the estate's device authority, each holds now, none
 * was taken back, the proof is of this very request, and it is used once.
 */
import { constants, createHash, verify } from 'node:crypto';
import { certOf, certsOf, chainOf, readerOf, type Cert } from './certificates.ts';
import { revokedLists } from './revoked.ts';

/** The largest body a device may send. */
export const MAX_BODY = 256 * 1024;
const MAX_CHAIN = 5;
/** Seconds a proof may live, and may be off by, since no two clocks agree. */
const MAX_LIFE = 300;
const SKEW = 30;

export interface Device {
  readonly id: string;
  readonly person: string;
  readonly fingerprint: string;
}
export interface Asked {
  readonly method: string;
  /** The path as it was sent, with no query. */
  readonly path: string;
  readonly authorization: string | undefined;
  readonly body: Buffer;
}
/** Why a device is refused: the check it failed, the words it is told, and what the log keeps. */
export interface Refused {
  readonly check: 'assertion' | 'chain' | 'validity' | 'revocation' | 'request' | 'replay' | 'identity';
  readonly reason: string;
  readonly why?: string;
}
export interface DeviceDoor {
  check(asked: Asked): Promise<{ readonly device: Device } | { readonly refused: Refused }>;
}

interface Proof {
  readonly alg: 'ES256' | 'PS256';
  readonly over: Buffer;
  readonly signature: Buffer;
  readonly sent: readonly Cert[];
  readonly claims: Readonly<Record<string, unknown>>;
}

const record = (v: unknown): Record<string, unknown> => {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('not an object');
  return v as Record<string, unknown>;
};

function proofOf(token: string): Proof {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('not a compact JWS');
  const [head, claims] = parts.slice(0, 2).map((p) => record(JSON.parse(Buffer.from(p, 'base64url').toString('utf8')))) as [Record<string, unknown>, Record<string, unknown>];
  const { alg, typ, x5c, crit } = head;
  if (alg !== 'ES256' && alg !== 'PS256') throw new Error('an algorithm the door does not take');
  if (typ !== 'tender+jwt') throw new Error('another type');
  if (crit !== undefined) throw new Error('crit is not understood');
  if (!Array.isArray(x5c) || !x5c.length || x5c.length > MAX_CHAIN || !x5c.every((x) => typeof x === 'string')) throw new Error('no certificates, or too many');
  return { alg, over: Buffer.from(`${parts[0]}.${parts[1]}`), signature: Buffer.from(parts[2]!, 'base64url'), sent: x5c.map((x) => certOf(Buffer.from(x, 'base64'))), claims };
}

/** Whether the device's own key signed the proof, by the one algorithm its kind of key uses. */
function signed(p: Proof): boolean {
  const { key } = p.sent[0]!;
  const d = key.asymmetricKeyDetails;
  if (p.alg === 'ES256') return key.asymmetricKeyType === 'ec' && d?.namedCurve === 'prime256v1' && p.signature.length === 64 && verify('sha256', p.over, { key, dsaEncoding: 'ieee-p1363' }, p.signature);
  // Any salt length: some security chips sign with the longest there is.
  return key.asymmetricKeyType === 'rsa' && (d?.modulusLength ?? 0) >= 2048 && verify('sha256', p.over, { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: constants.RSA_PSS_SALTLEN_AUTO }, p.signature);
}

/** What is wrong with a proof's claims for the request it came with, by the second. */
function wrongFor(c: Proof['claims'], asked: Asked, audience: string, now: number): string | undefined {
  const { aud, htm, htu, bh, iat, exp, jti } = c;
  if (aud !== audience) return 'the device assertion is for another member';
  if (htm !== asked.method) return 'the device assertion is for another method';
  if (htu !== audience + asked.path) return 'the device assertion is for another address';
  if (typeof iat !== 'number' || typeof exp !== 'number' || !Number.isInteger(iat) || !Number.isInteger(exp) || iat <= 0 || exp < iat || exp - iat > MAX_LIFE) return 'the device assertion lives too long';
  if (iat > now + SKEW) return 'the device assertion is from the future';
  if (now > exp + SKEW) return 'the device assertion has expired';
  if (typeof jti !== 'string' || Buffer.from(jti, 'base64url').length < 16) return 'the device assertion has no proper jti';
  if (bh !== createHash('sha256').update(asked.body).digest('base64url')) return 'the body does not match the device assertion';
  return undefined;
}

export interface DoorOptions {
  /** The hub's own origin. */
  readonly audience: string;
  /** The device authority's certificates, as PEM. */
  readonly roots: string;
  readonly deviceFrom: string;
  readonly personFrom: string;
  readonly fetch?: typeof fetch;
  readonly now?: () => number;
}

export function deviceDoor(o: DoorOptions): DeviceDoor {
  const roots = certsOf(o.roots);
  if (!roots.length) throw new Error('the device authority holds no certificate');
  const [deviceIn, personIn] = [readerOf(o.deviceFrom), readerOf(o.personFrom)];
  const lists = revokedLists(o.fetch ?? fetch);
  // Each process holds its own: a proof sent again to another one changes nothing, since a report no newer than the one kept is left out.
  const seen = new Map<string, number>();
  const refuse = (check: Refused['check'], reason: string, why?: string): { refused: Refused } => ({ refused: { check, reason, ...(why ? { why } : {}) } });

  return {
    async check(asked) {
      const token = /^device +(\S+)$/i.exec(asked.authorization?.trim() ?? '')?.[1];
      if (!token) return refuse('assertion', 'no device assertion');
      let proof: Proof;
      try {
        proof = proofOf(token);
      } catch (err) {
        return refuse('assertion', 'the device assertion is malformed', (err as Error).message);
      }
      const ms = (o.now ?? Date.now)();
      const now = Math.floor(ms / 1000);
      const leaf = proof.sent[0]!;
      if (proof.sent.some((c) => ms < c.from || ms > c.until)) return refuse('validity', 'the device certificate is not valid now', leaf.cn);
      const chain = chainOf(proof.sent, roots, ms);
      if (!chain) return refuse('chain', 'the device certificate is not from the device authority', leaf.cn);
      if (!signed(proof)) return refuse('chain', 'the device assertion is not signed by its certificate', leaf.cn);
      const [id, person] = [deviceIn(leaf), personIn(leaf)];
      if (!id) return refuse('identity', 'the device certificate names no device');
      if (!person) return refuse('identity', 'the device certificate names no person', id);
      const wrong = wrongFor(proof.claims, asked, o.audience, now);
      if (wrong) return refuse('request', wrong, id);
      const back = await lists.check(chain, ms);
      if (back) return refuse('revocation', back.revoked ? 'the device certificate is revoked' : 'no current revocation list for the device certificate', back.why);
      const fingerprint = createHash('sha256').update(leaf.der).digest('hex');
      const once = `${fingerprint} ${String(proof.claims['jti'])}`;
      for (const [k, until] of seen) if (now > until) seen.delete(k);
      if (seen.has(once)) return refuse('replay', 'the device assertion was already used', id);
      seen.set(once, (proof.claims['exp'] as number) + SKEW);
      return { device: { id, person, fingerprint } };
    },
  };
}
