/**
 * The certificates of a device's proof, read and checked the way the suite's
 * device door checks them: a chain to the estate's device authority, for
 * client authentication, and what a certificate says of the device and its
 * person.
 */
import { createPublicKey, verify, type KeyObject } from 'node:crypto';
import { AsnConvert } from '@peculiar/asn1-schema';
import {
  BasicConstraints,
  Certificate,
  CRLDistributionPoints,
  DirectoryString,
  ExtendedKeyUsage,
  KeyUsage,
  KeyUsageFlags,
  SubjectAlternativeName,
  id_ce_basicConstraints,
  id_ce_cRLDistributionPoints,
  id_ce_extKeyUsage,
  id_ce_keyUsage,
  id_ce_subjectAltName,
  type AlgorithmIdentifier,
  type Name,
} from '@peculiar/asn1-x509';

const COMMON_NAME = '2.5.4.3';
const UPN = '1.3.6.1.4.1.311.20.2.3';
const CLIENT_AUTH = '1.3.6.1.5.5.7.3.2';
const ANY_USE = '2.5.29.37.0';
/** The critical extensions this check acts on; a chain with any other is refused. */
const UNDERSTOOD: ReadonlySet<string> = new Set([id_ce_basicConstraints, id_ce_keyUsage, id_ce_extKeyUsage, id_ce_subjectAltName, id_ce_cRLDistributionPoints]);

/** The signatures an authority may use, by their object id, and the hash each is made over. */
const SIGNATURES: Readonly<Record<string, string>> = {
  '1.2.840.113549.1.1.11': 'sha256',
  '1.2.840.113549.1.1.12': 'sha384',
  '1.2.840.113549.1.1.13': 'sha512',
  '1.2.840.10045.4.3.2': 'sha256',
  '1.2.840.10045.4.3.3': 'sha384',
  '1.2.840.10045.4.3.4': 'sha512',
};

export interface Cert {
  readonly der: Buffer;
  readonly serial: string;
  /** Its names, as the bytes they are signed in, so two are one only when they are the same to the letter. */
  readonly subject: string;
  readonly issuer: string;
  readonly cn: string;
  readonly from: number;
  readonly until: number;
  readonly key: KeyObject;
  readonly ca: boolean;
  readonly pathLength: number | undefined;
  /** What its key may be used for; undefined where it does not say. */
  readonly keyUsage: number | undefined;
  readonly uses: readonly string[] | undefined;
  readonly unknown: readonly string[];
  readonly emails: readonly string[];
  readonly upns: readonly string[];
  readonly dns: readonly string[];
  readonly uris: readonly string[];
  /** Where its issuer's revocation list is. */
  readonly lists: readonly string[];
  readonly signed: { readonly over: Buffer; readonly by: AlgorithmIdentifier; readonly signature: Buffer };
}

export const nameKey = (n: Name): string => Buffer.from(AsnConvert.serialize(n)).toString('base64');
export const serialKey = (raw: ArrayBuffer): string => BigInt(`0x${Buffer.from(raw).toString('hex') || '0'}`).toString(16);

/** Whether `key` made a signature, by an algorithm the door takes. */
export function signedBy(key: KeyObject, s: Cert['signed']): boolean {
  const hash = SIGNATURES[s.by.algorithm];
  const kind = s.by.algorithm.startsWith('1.2.840.10045.') ? 'ec' : 'rsa';
  return hash !== undefined && key.asymmetricKeyType === kind && verify(hash, s.over, key, s.signature);
}

/** The text of an other name, which wraps its value in a tag of its own. */
function otherText(value: ArrayBuffer): string[] {
  const bytes = Buffer.from(value);
  const inner = bytes[0] === 0xa0 ? bytes.subarray(bytes[1]! < 0x80 ? 2 : 2 + (bytes[1]! & 0x7f)) : bytes;
  try {
    return [AsnConvert.parse(inner, DirectoryString).toString()];
  } catch {
    return [];
  }
}

/** One certificate, from its bytes; throws on bytes that are none. */
export function certOf(der: Buffer): Cert {
  const c = AsnConvert.parse(der, Certificate);
  const t = c.tbsCertificate;
  const all = [...(t.extensions ?? [])];
  const ext = (id: string): Buffer | undefined => {
    const found = all.find((e) => e.extnID === id);
    return found && Buffer.from(found.extnValue.buffer);
  };
  const [basic, usage, uses, names, points] = [ext(id_ce_basicConstraints), ext(id_ce_keyUsage), ext(id_ce_extKeyUsage), ext(id_ce_subjectAltName), ext(id_ce_cRLDistributionPoints)];
  const limits = basic && AsnConvert.parse(basic, BasicConstraints);
  const alt = names ? [...AsnConvert.parse(names, SubjectAlternativeName)] : [];
  if (!c.tbsCertificateRaw) throw new Error('a certificate with no signed part');
  return {
    der,
    serial: serialKey(t.serialNumber),
    subject: nameKey(t.subject),
    issuer: nameKey(t.issuer),
    cn: [...t.subject].flatMap((r) => [...r]).findLast((a) => a.type === COMMON_NAME)?.value.toString() ?? '',
    from: t.validity.notBefore.getTime().getTime(),
    until: t.validity.notAfter.getTime().getTime(),
    key: createPublicKey({ key: Buffer.from(AsnConvert.serialize(t.subjectPublicKeyInfo)), format: 'der', type: 'spki' }),
    ca: limits?.cA ?? false,
    pathLength: limits?.pathLenConstraint,
    keyUsage: usage && Number(AsnConvert.parse(usage, KeyUsage).toNumber()),
    uses: uses && [...AsnConvert.parse(uses, ExtendedKeyUsage)],
    unknown: all.filter((e) => e.critical && !UNDERSTOOD.has(e.extnID)).map((e) => e.extnID),
    emails: alt.flatMap((n) => n.rfc822Name ?? []),
    upns: alt.flatMap((n) => (n.otherName?.typeId === UPN ? otherText(n.otherName.value) : [])),
    dns: alt.flatMap((n) => n.dNSName ?? []),
    uris: alt.flatMap((n) => n.uniformResourceIdentifier ?? []),
    lists: points ? [...AsnConvert.parse(points, CRLDistributionPoints)].flatMap((p) => p.distributionPoint?.fullName?.flatMap((n) => n.uniformResourceIdentifier ?? []) ?? []) : [],
    signed: { over: Buffer.from(c.tbsCertificateRaw), by: c.signatureAlgorithm, signature: Buffer.from(c.signatureValue) },
  };
}

/** Every certificate in a PEM text. */
export const certsOf = (pem: string): Cert[] => [...pem.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g)].map((m) => certOf(Buffer.from(m[1]!, 'base64')));

const live = (c: Cert, now: number): boolean => now >= c.from && now <= c.until;
const may = (c: Cert, use: KeyUsageFlags): boolean => c.keyUsage === undefined || (c.keyUsage & use) !== 0;
const forClients = (c: Cert): boolean => c.uses === undefined || c.uses.includes(CLIENT_AUTH) || c.uses.includes(ANY_USE);
/** Whether `by` may sign for others, `under` authorities below it. */
const issues = (by: Cert, under: number): boolean => by.ca && may(by, KeyUsageFlags.keyCertSign) && (by.pathLength === undefined || by.pathLength >= under);
/** Whether `by` may sign, and signed, the list of what it took back. */
export const signsList = (by: Cert, signed: Cert['signed']): boolean => by.ca && may(by, KeyUsageFlags.cRLSign) && signedBy(by.key, signed);

/** The path from a device's certificate to one of the roots, the device's first; undefined where there is none that holds now. */
export function chainOf(sent: readonly Cert[], roots: readonly Cert[], now: number): readonly Cert[] | undefined {
  const up = (path: readonly Cert[]): readonly Cert[] | undefined => {
    const c = path.at(-1)!;
    const from = (by: Cert): boolean => by.subject === c.issuer && issues(by, path.length - 1) && signedBy(by.key, c.signed);
    const root = roots.find(from);
    if (root) return [...path, root];
    for (const by of sent.slice(1)) {
      const found = !path.includes(by) && from(by) ? up([...path, by]) : undefined;
      if (found) return found;
    }
    return undefined;
  };
  const chain = sent[0] && up([sent[0]]);
  return chain?.every((c) => live(c, now) && forClients(c) && !c.unknown.length) ? chain : undefined;
}

/** Where in a certificate a value is read from: `cn`, `email`, `upn`, `dns`, `uri`, or `uri:<scheme>`, tried in order. */
export function readerOf(spec: string): (c: Cert) => string {
  const from = spec.split(',').map((part): ((c: Cert) => string | undefined) => {
    const name = part.trim();
    if (name === 'cn') return (c) => c.cn;
    if (name === 'email') return (c) => c.emails[0];
    if (name === 'upn') return (c) => c.upns[0];
    if (name === 'dns') return (c) => c.dns[0];
    if (name === 'uri') return (c) => c.uris[0];
    const scheme = /^uri:(.+)$/.exec(name)?.[1]?.toLowerCase();
    if (!scheme) throw new Error(`${name || 'nothing'}: one of cn, email, upn, dns, uri, uri:<scheme>`);
    return (c) => c.uris.find((u) => u.toLowerCase().startsWith(`${scheme}:`))?.replace(/^[^:]+:(\/\/)?/, '');
  });
  return (c) => from.map((f) => f(c)?.trim()).find(Boolean) ?? '';
}
