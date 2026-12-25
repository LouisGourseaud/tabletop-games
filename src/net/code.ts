// No 0/O or 1/I/L, because codes get read out loud.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const CODE_LENGTH = 6;

export function randomCode(): string {
  let out = '';
  while (out.length < CODE_LENGTH) {
    const n = crypto.getRandomValues(new Uint8Array(1))[0] & 31;
    if (n < ALPHABET.length) out += ALPHABET[n];
  }
  return out;
}

export const cleanCode = (raw: string) => raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LENGTH);

/** The code sits in the fragment, which browsers never send to the web server. */
export const inviteLink = (code: string) => `${location.origin}${location.pathname}#join=${code}`;
