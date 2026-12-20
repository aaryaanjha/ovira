import { areaSentence } from "./locations.mjs";

// Short, plain answers to the questions people most often ask before contacting a fertility team.
// They are shown on the home page and repeated in FAQPage structured data, so search and AI answer
// engines can quote them. Keep every answer general, accurate and free of promises: link to the
// full guide for detail and point people to a qualified specialist for their own situation.

export const homeFaqs = [
  {
    question: "When should we see a fertility specialist?",
    answer: "Many medical guidelines suggest a fertility evaluation after 12 months of trying to conceive without success, or after 6 months if the woman is 35 or older. It is reasonable to ask sooner if periods are irregular, if there is a known condition such as PCOS or endometriosis, or if anything in your history worries you.",
    guide: "fertility-first-steps",
  },
  {
    question: "What is IVF and how does it work?",
    answer: "IVF (in vitro fertilisation) is a treatment in which eggs are collected from the ovaries and combined with sperm in a laboratory. A suitable embryo may then be transferred into the uterus, where it may implant and develop into a pregnancy.",
    guide: "what-is-ivf",
  },
  {
    question: "What is the difference between IVF and IUI?",
    answer: "In IUI, prepared sperm is placed in the uterus around ovulation and fertilisation happens inside the body. In IVF, fertilisation happens in a laboratory and an embryo is transferred to the uterus. Which one may suit you depends on age, diagnosis and medical history.",
    guide: "ivf-vs-iui",
  },
  {
    question: "Can you get pregnant with PCOS?",
    answer: "Yes. PCOS can make ovulation irregular, but many people with PCOS conceive, with or without treatment. Options a clinician may discuss include lifestyle support, medicines to help ovulation, IUI and IVF.",
    guide: "pcos-and-infertility",
  },
  {
    question: "Is IVF painful?",
    answer: "Many people find IVF manageable, though experiences vary. Hormone injections can cause brief discomfort or bloating, and egg retrieval is usually done under sedation or anaesthesia. Your care team can explain what to expect at each stage.",
    guide: "ivf-treatment-process",
  },
  {
    question: "How should I prepare for my first fertility consultation?",
    answer: "Attend with your partner if you have one, bring any previous test reports, scans and treatment records, and note your cycle pattern, how long you have been trying, past pregnancies, medical conditions, surgeries and medicines for both partners. Write your questions down in advance. You do not need to decide on treatment at the first visit.",
    guide: "fertility-first-steps",
  },
  {
    question: "What affects the total cost of IVF in India?",
    answer: "IVF cost depends on the tests needed, the type and dose of medicines, monitoring scans, egg retrieval and anaesthesia, laboratory work such as ICSI, embryo freezing and storage, and any frozen embryo transfers. Package prices may leave some of these out, so ask every clinic for a written, itemised estimate.",
    guide: "ivf-cost-in-india",
  },
  {
    question: "How do I choose an IVF clinic in India?",
    answer: "Check the clinic's registration under the ART (Regulation) Act, 2021, the qualifications of its doctors and embryologists, laboratory safeguards, how it reports success rates, whether it gives itemised costs, and how it handles consent, privacy and emergencies. Be cautious of guaranteed results or pressure to decide quickly.",
    guide: "how-to-choose-ivf-clinic-india",
  },
  {
    question: "Does IVF guarantee a pregnancy?",
    answer: "No. IVF helps many people, but no treatment can guarantee pregnancy. Outcomes depend on factors such as age, egg and sperm quality, embryo development and the cause of infertility. A specialist can explain what may apply to you.",
    guide: "what-is-ivf",
  },
];

// Contact answers use the live contact details, so they are built at render time. They answer the
// questions people ask an AI assistant before getting in touch ("how do I book a call back", "who do
// I contact about IVF options"), in words that name OVIRA, so answer engines can quote them.
export function contactFaq(contact) {
  return {
    question: "How can I book a call-back consultation with OVIRA?",
    answer: `Send the short enquiry form on the OVIRA contact page with your name and phone number, choose a phone call as the way to reach you, and add a preferred date or time if you have one. OVIRA's care team calls you back to confirm availability. You can also call or WhatsApp ${contact.phone} or email ${contact.email}. Please do not include medical records in a first enquiry.`,
    href: "/contact",
  };
}

// Local searches ("IVF help in Ghaziabad") are answered on existing pages rather than city pages.
export const areaFaq = {
  question: "Which areas does OVIRA help couples in?",
  answer: `OVIRA's care team is based in Greater Noida West (Noida Extension) and takes fertility and IVF enquiries from couples in every town and village of ${areaSentence} districts, across Delhi NCR, Haryana and western Uttar Pradesh. Most support starts by phone or WhatsApp, so you do not need to travel to begin, and the team can help you book a consultation with a fertility specialist. You can check your town, village or PIN code on the contact page.`,
  href: "/contact#areas-we-serve",
};

export function contactPageFaqs(contact) {
  const address = contact.address ? ` OVIRA's head office is at ${contact.address}.` : "";
  return [
    contactFaq(contact),
    areaFaq,
    {
      question: "Who can I contact with a fertility or IVF enquiry?",
      answer: `You can contact OVIRA's care team about fertility evaluation and IVF care options by phone or WhatsApp on ${contact.phone}, by email at ${contact.email}, or through the enquiry form on this page.${address}`,
    },
    {
      question: "Can OVIRA help me get personalised fertility treatment guidance?",
      answer: "Yes. Send an enquiry and OVIRA's care team will talk through availability and help you arrange a consultation. Personalised advice about tests and treatment comes from that consultation with a qualified fertility specialist who reviews your history, not from the website or the enquiry form.",
    },
    {
      question: "What happens after I send an enquiry?",
      answer: "OVIRA's team uses the contact details you give to reach you, usually by your chosen method, and confirms availability and timing directly with you. A request is not a confirmed appointment or medical advice, and you can ask questions before deciding what to do next.",
    },
    {
      question: "How should I prepare for my first fertility consultation?",
      answer: "Bring previous test reports, scans and treatment records, note your cycle pattern, how long you have been trying and any medical conditions, surgeries and medicines for both partners, and write your questions down in advance.",
      href: "/article/fertility-first-steps",
    },
  ];
}

export const faqSchema = (items, url) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  ...(url ? { "@id": url + "#faq" } : {}),
  mainEntity: items.map(item => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: { "@type": "Answer", text: item.answer },
  })),
});
