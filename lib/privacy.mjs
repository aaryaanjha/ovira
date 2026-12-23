// Keeps clients' phone numbers and email addresses out of text that staff read or write.
import { can } from "./roles.mjs";
import { InputError } from "./validation.mjs";

// Ten or more digits in a row, also when split by spaces, dots, dashes or brackets, and in
// Devanagari or full-width digits. A calendar date followed by a time is left alone.
const numberPattern = /(?:[+＋(]\s*)*\p{Nd}(?:[\s().\-_/,*]{0,3}\p{Nd}){9,}/gu;
const datePattern = /^(?:\d{4}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]\d{4})[ ,]+\d{2}$/;
const emailPattern = /[^\s@<>()"',;:]+\s?(?:@|\(at\)|\[at\])\s?[^\s@<>()"',;:]+\.[a-z]{2,}/giu;

export const hideContacts = text => String(text ?? "")
  .replace(emailPattern, "[email hidden]")
  .replace(numberPattern, match => datePattern.test(match) ? match : "[number hidden]");

export const hideContactsFor = (user, text) => can(user, "leads.seePhone") ? text : hideContacts(text);

// Stops someone from giving out, or asking around with, a private number or address.
export function refuseContacts(user, text) {
  if (!can(user, "leads.seePhone") && hideContacts(text) !== String(text)) {
    throw new InputError("Phone numbers and email addresses cannot be sent in messages. Use the Call button instead.");
  }
}
