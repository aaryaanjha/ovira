// Time-based one-time codes (RFC 6238), as used by Google Authenticator, Microsoft Authenticator
// and similar apps: 6 digits, 30-second steps, SHA-1.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buffer) {
  let bits = 0, value = 0, output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}

export function base32Decode(text) {
  const clean = String(text).toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0, value = 0;
  const bytes = [];
  for (const character of clean) {
    value = (value << 5) | alphabet.indexOf(character);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export const newTotpSecret = () => base32Encode(randomBytes(20));

export function totpCode(secret, time = Date.now(), step = 0) {
  const counter = Math.floor(time / 30000) + step;
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac("sha1", base32Decode(secret)).update(message).digest();
  const offset = digest[digest.length - 1] & 15;
  const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 1000000;
  return String(number).padStart(6, "0");
}

// Accepts the current code and the ones either side, to allow for a phone clock that is a little off.
export function verifyTotp(secret, code, time = Date.now()) {
  const given = String(code || "").replace(/\s/g, "");
  if (!secret || !/^\d{6}$/.test(given)) return false;
  return [-1, 0, 1].some(step => timingSafeEqual(Buffer.from(totpCode(secret, time, step)), Buffer.from(given)));
}

export function totpUri(secret, username) {
  return "otpauth://totp/" + encodeURIComponent("OVIRA Admin:" + username) + "?secret=" + secret + "&issuer=OVIRA%20Admin";
}
