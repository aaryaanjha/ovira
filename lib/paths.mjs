// Tidies an address from a typed, printed or pasted link: lower case, without the trailing
// punctuation or spaces that chat apps pick up from the sentence around a link
// ("ovirascience.com/contact." or "(ovirascience.com/About)"). Running it twice changes nothing.
export function tidyPath(path) {
  return path.replace(/[\s.,;:!?'"`)\]}>*]+$/u, "").replace(/(.)\/+$/, "$1").toLowerCase();
}
