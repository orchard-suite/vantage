/**
 * Secret shapes: a private key, or a token in a shape its issuer gives it.
 * Only shapes that name what they are, so the fonts and pictures a page
 * carries as long runs of letters never count.
 */
import type { Check, Finding } from '../check.ts';
import { textOf } from '../check.ts';

export const SECRET_SHAPES: readonly { readonly name: string; readonly re: RegExp }[] = [
  { name: 'a private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'an AWS access key', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'a GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/ },
  { name: 'a Slack token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/ },
  { name: 'a Stripe key', re: /\b[sr]k_live_[A-Za-z0-9]{16,}\b/ },
  { name: 'a Google API key', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'an Azure account key', re: /AccountKey=[A-Za-z0-9+/=]{40,}/ },
  { name: 'a shared access signature', re: /[?&]sig=[A-Za-z0-9%+/=]{30,}/ },
  { name: 'a password in a connection string', re: /\b(?:password|pwd)=[^;"'\s<]{4,}/i },
  { name: 'a signed token', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
];

export const secretsCheck: Check = {
  id: 'secrets',
  description: 'A private key or a token in a shape its issuer gives it',
  async run(files) {
    const out: Finding[] = [];
    for (const f of files) {
      const text = textOf(f);
      if (text === undefined) continue;
      for (const s of SECRET_SHAPES) if (s.re.test(text)) out.push({ check: 'secrets', path: f.filename, message: `holds ${s.name}` });
    }
    return out;
  },
};
