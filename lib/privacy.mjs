// Keeps clients' phone numbers and email addresses out of text that staff read or write.
import { can } from "./roles.mjs";
import { InputError } from "./validation.mjs";

// Ten or more digits in a row, in any script, with up to five signs or spaces between them: dashes of
// every kind, colons, emoji digits, invisible characters. Dates and times of day do not count as digits.
const numberPattern = /(?:[+＋(]\s?){0,3}\p{Nd}(?:[^\p{L}\p{Nd}]{0,5}\p{Nd}){9,}/gu;
const datesAndTimes = /\b(?:\d{4}-\d{2}-\d{2}|\d{2}[-/]\d{2}[-/]\d{4})\b|\b(?:[01]?\d|2[0-3]):[0-5]\d\b/g;
const holdsNumber = text => (text.replace(datesAndTimes, " ").match(/\p{Nd}/gu) || []).length >= 10;
const part = "[^\\s@＠<>()\\[\\]{}\"',;:]";
const at = "\\s{0,2}(?:[@＠]|[([{]\\s?at\\s?[)\\]}])\\s{0,2}", dot = "(?:\\s?[([{]\\s?dot\\s?[)\\]}]\\s?|\\s?\\.|\\s\\.\\s|\\sdot\\s)";
const emailPattern = new RegExp(part + "{1,64}\"?" + at + part + "{1,255}" + dot + "\\p{L}{2,}|" + part + "{1,64}\\sat\\s" + part + "{1,64}\\sdot\\s\\p{L}{2,}", "giu");

export const hideContacts = text => String(text ?? "")
  .replace(emailPattern, "[email hidden]")
  .replace(numberPattern, match => holdsNumber(match) ? "[number hidden]" : match);

export const hideContactsFor = (user, text) => can(user, "leads.seePhone") ? text : hideContacts(text);

// Stops someone from giving out, or asking around with, a private number or address.
export function refuseContacts(user, text) {
  if (!can(user, "leads.seePhone") && hideContacts(text) !== String(text)) {
    throw new InputError("Phone numbers and email addresses cannot be sent in messages. Use the Call button instead.");
  }
}
