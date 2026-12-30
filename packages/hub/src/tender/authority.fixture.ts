/** A device authority made up for a test: a root, the authority under it, the list of what each took back, and a device's side of the door. */
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';
import { AsnConvert, OctetString } from '@peculiar/asn1-schema';
import {
  AlgorithmIdentifier,
  AttributeTypeAndValue,
  AttributeValue,
  BasicConstraints,
  Certificate,
  CertificateList,
  CRLDistributionPoints,
  DistributionPoint,
  DistributionPointName,
  ExtendedKeyUsage,
  Extension,
  Extensions,
  GeneralName,
  Name,
  RelativeDistinguishedName,
  RevokedCertificate,
  SubjectAlternativeName,
  SubjectPublicKeyInfo,
  TBSCertificate,
  TBSCertList,
  Time,
  Validity,
} from '@peculiar/asn1-x509';

const ECDSA = new AlgorithmIdentifier({ algorithm: '1.2.840.10045.4.3.2' });
const HOUR = 3_600_000;
const nameOf = (cn: string): Name => new Name([new RelativeDistinguishedName([new AttributeTypeAndValue({ type: '2.5.4.3', value: new AttributeValue({ utf8String: cn }) })])]);
const ext = (extnID: string, value: object, critical = false): Extension => new Extension({ extnID, critical, extnValue: new OctetString(AsnConvert.serialize(value)) });
const signOver = (key: KeyObject, tbs: object): ArrayBuffer => new Uint8Array(sign('sha256', Buffer.from(AsnConvert.serialize(tbs)), key)).buffer;

interface Made {
  readonly cn: string;
  readonly key: KeyObject;
  readonly der: Buffer;
  readonly serial: number;
}

let serial = 1;
/** One certificate, signed by `by` or by itself. */
function make(cn: string, by: Made | undefined, o: { readonly ca?: boolean; readonly email?: string; readonly list?: string }): Made {
  const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const id = serial++;
  const tbs = new TBSCertificate({
    version: 2,
    serialNumber: new Uint8Array([id]).buffer,
    signature: ECDSA,
    issuer: nameOf(by?.cn ?? cn),
    subject: nameOf(cn),
    validity: new Validity({ notBefore: new Date(Date.now() - HOUR), notAfter: new Date(Date.now() + 24 * HOUR) }),
    subjectPublicKeyInfo: AsnConvert.parse(pair.publicKey.export({ format: 'der', type: 'spki' }), SubjectPublicKeyInfo),
    extensions: new Extensions([
      ext('2.5.29.19', new BasicConstraints({ cA: o.ca ?? false }), true),
      ...(o.ca ? [] : [ext('2.5.29.37', new ExtendedKeyUsage(['1.3.6.1.5.5.7.3.2']))]),
      ...(o.email ? [ext('2.5.29.17', new SubjectAlternativeName([new GeneralName({ rfc822Name: o.email })]))] : []),
      ...(o.list ? [ext('2.5.29.31', new CRLDistributionPoints([new DistributionPoint({ distributionPoint: new DistributionPointName({ fullName: [new GeneralName({ uniformResourceIdentifier: o.list })] }) })]))] : []),
    ]),
  });
  const der = Buffer.from(AsnConvert.serialize(new Certificate({ tbsCertificate: tbs, signatureAlgorithm: ECDSA, signatureValue: signOver((by?.key ?? pair.privateKey), tbs) })));
  return { cn, key: pair.privateKey, der, serial: id };
}

export interface TestDevice extends Made {
  readonly chain: readonly Buffer[];
}

export function testAuthority() {
  const back = new Set<number>();
  const listOf = (by: Made): Buffer => {
    const tbs = new TBSCertList({
      version: 1,
      signature: ECDSA,
      issuer: nameOf(by.cn),
      thisUpdate: new Time(new Date(Date.now() - HOUR)),
      nextUpdate: new Time(new Date(Date.now() + HOUR)),
      ...(back.size ? { revokedCertificates: [...back].map((n) => new RevokedCertificate({ userCertificate: new Uint8Array([n]).buffer, revocationDate: new Time(new Date()) })) } : {}),
    });
    return Buffer.from(AsnConvert.serialize(new CertificateList({ tbsCertList: tbs, signatureAlgorithm: ECDSA, signature: signOver(by.key, tbs) })));
  };
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (q) => new Response(new Uint8Array(listOf(new URL(q.url).pathname === '/root.crl' ? root : under))) });
  const at = `http://127.0.0.1:${server.port}`;
  const root = make('Example Devices Root', undefined, { ca: true });
  const under = make('Example Devices Issuing', root, { ca: true, list: `${at}/root.crl` });
  return {
    pem: `-----BEGIN CERTIFICATE-----\n${root.der.toString('base64')}\n-----END CERTIFICATE-----\n`,
    /** A person's computer with a certificate of its own. */
    device(cn: string, email: string): TestDevice {
      const d = make(cn, under, { email, list: `${at}/issuing.crl` });
      return { ...d, chain: [d.der, under.der] };
    },
    takeBack: (d: TestDevice): unknown => back.add(d.serial),
    close: (): Promise<void> => server.stop(true),
  };
}

/** The proof a device sends with one request. */
export function proof(d: TestDevice, q: { readonly origin: string; readonly path: string; readonly method: string; readonly body?: string }): string {
  const now = Math.floor(Date.now() / 1000);
  const part = (o: object): string => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = part({ alg: 'ES256', typ: 'tender+jwt', x5c: d.chain.map((c) => c.toString('base64')) });
  const claims = part({ aud: q.origin, htm: q.method, htu: q.origin + q.path, bh: createHash('sha256').update(q.body ?? '').digest('base64url'), iat: now, exp: now + 300, jti: randomBytes(16).toString('base64url') });
  return `Device ${head}.${claims}.${sign('sha256', Buffer.from(`${head}.${claims}`), { key: d.key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}
