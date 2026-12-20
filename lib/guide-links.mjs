// Contextual in-body links between guides. The first mention of a topic in an article links to the
// guide that covers it, once per guide, never to the article itself and only to published guides
// (so links can never break). Longer phrases are listed first so they win over shorter ones.
const rules = [
  ["frozen embryo transfer", "frozen-embryo-transfer-fet-process"],
  ["single embryo transfer", "single-embryo-transfer-benefits-risks"],
  ["recurrent pregnancy loss", "recurrent-pregnancy-loss-causes-tests-support"],
  ["sperm DNA fragmentation", "sperm-dna-fragmentation-test-meaning"],
  ["ovarian hyperstimulation syndrome", "ovarian-hyperstimulation-syndrome-ohss"],
  ["antral follicle count", "ovarian-reserve-testing-amh-antral-follicle-count"],
  ["unexplained infertility", "unexplained-infertility"],
  ["blocked fallopian tubes?", "blocked-fallopian-tubes-causes-tests-treatment"],
  ["fertility preservation", "fertility-preservation-egg-sperm-freezing"],
  ["fertility counselling", "fertility-counselling-emotional-support-ivf"],
  ["male infertility", "male-infertility-causes-diagnosis-treatment"],
  ["female infertility", "female-infertility-causes-tests-treatment"],
  ["low sperm count", "low-sperm-count-causes-treatment"],
  ["semen analysis", "semen-analysis-test-results"],
  ["ovarian reserve", "ovarian-reserve-testing-amh-antral-follicle-count"],
  ["embryo transfer", "embryo-transfer-process"],
  ["egg retrieval", "egg-retrieval-ivf-procedure-recovery"],
  ["egg collection", "egg-retrieval-ivf-procedure-recovery"],
  ["embryo grad(?:ing|es?)", "embryo-grading-in-ivf-explained"],
  ["blastocysts?", "blastocyst-vs-day-3-embryo-transfer"],
  ["donor eggs?", "ivf-with-donor-eggs-process-considerations"],
  ["donor sperm", "ivf-with-donor-sperm-process-screening"],
  ["egg freezing", "fertility-preservation-egg-sperm-freezing"],
  ["egg quality", "egg-quality-and-fertility"],
  ["fertile window", "fertile-window-signs-timing"],
  ["ovulation tracking", "what-is-ovulation-tracking"],
  ["irregular (?:periods|cycles)", "irregular-periods-and-ovulation"],
  ["two-week wait", "two-week-wait-after-ivf"],
  ["beta hCG", "ivf-pregnancy-test-beta-hcg"],
  ["endometriosis", "endometriosis-and-fertility"],
  ["miscarriage", "ivf-and-miscarriage-risk-signs-support"],
  ["IVF injections", "ivf-injections-types-timing-side-effects"],
  ["IVF (?:medicines|medication)", "ivf-medication-guide-common-fertility-medicines"],
  ["IVF success rates? by age|success rates? by age", "ivf-success-rate-by-age"],
  ["IVF success rates?|success rates?", "ivf-success-rates-factors"],
  ["IVF costs? in Delhi(?: NCR)?", "ivf-cost-in-delhi-ncr"],
  ["IVF costs?|cost of IVF", "ivf-cost-in-india"],
  ["fertility treatment options", "fertility-treatment-options"],
  ["symptoms of infertility|signs of infertility", "symptoms-of-infertility"],
  ["improve fertility naturally", "how-to-improve-fertility-naturally"],
  ["what IVF treatment involves|what is IVF", "what-is-ivf"],
  ["intrauterine insemination", "iui-treatment-procedure-timing-success"],
  ["polycystic ovary syndrome", "pcos-and-infertility"],
  ["fertility tests?", "fertility-tests-for-couples"],
].map(([phrase, slug]) => ({ pattern: new RegExp("\\b(?:" + phrase + ")\\b", "i"), slug }));

// Acronyms only match in capitals, so "OHSS" links but ordinary words never do.
const acronyms = [
  ["OHSS", "ovarian-hyperstimulation-syndrome-ohss"],
  ["ICSI", "icsi-treatment-process-who-needs-it"],
  ["AMH", "amh-test-for-fertility"],
  ["PCOS", "pcos-and-infertility"],
  ["IUI", "iui-treatment-procedure-timing-success"],
  ["HSG", "blocked-fallopian-tubes-causes-tests-treatment"],
].map(([word, slug]) => ({ pattern: new RegExp("\\b" + word + "\\b"), slug }));

const allRules = [...rules, ...acronyms];
export const maxGuideLinks = 10;

// Splits text into plain strings and { text, href } links. `state` is shared across one article
// so each guide is linked once and the total stays modest.
export function linkParts(text, state) {
  // Links written into the article text ("[label](/article/slug)") come first; the plain text
  // around them gets the automatic topic links.
  const source = String(text || "");
  const written = /\[([^\]]+)\]\(\/article\/([a-z0-9-]+)\)/g;
  if (written.test(source)) {
    written.lastIndex = 0;
    const parts = [];
    let last = 0;
    for (const match of source.matchAll(written)) {
      parts.push(...topicLinks(source.slice(last, match.index), state));
      const [, label, slug] = match;
      if (state.published.has(slug) && slug !== state.self) {
        parts.push({ text: label, href: "/article/" + slug });
        state.used.add(slug);
      } else parts.push(label);
      last = match.index + match[0].length;
    }
    parts.push(...topicLinks(source.slice(last), state));
    return parts;
  }
  return topicLinks(source, state);
}

function topicLinks(text, state) {
  const parts = [];
  let rest = String(text || "");
  while (rest && state.count < maxGuideLinks) {
    let best = null;
    for (const rule of allRules) {
      if (state.used.has(rule.slug) || !state.published.has(rule.slug) || rule.slug === state.self) continue;
      const match = rule.pattern.exec(rest);
      if (match && (!best || match.index < best.match.index)) best = { match, rule };
    }
    if (!best) break;
    const { match, rule } = best;
    if (match.index) parts.push(rest.slice(0, match.index));
    parts.push({ text: match[0], href: "/article/" + rule.slug });
    state.used.add(rule.slug);
    state.count++;
    rest = rest.slice(match.index + match[0].length);
  }
  if (rest) parts.push(rest);
  return parts;
}
