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
    question: "Does IVF guarantee a pregnancy?",
    answer: "No. IVF helps many people, but no treatment can guarantee pregnancy. Outcomes depend on factors such as age, egg and sperm quality, embryo development and the cause of infertility. A specialist can explain what may apply to you.",
    guide: "what-is-ivf",
  },
];

// The contact answer uses the live contact details, so it is built at render time.
export function contactFaq(contact) {
  return {
    question: "How do I contact OVIRA?",
    answer: `Call ${contact.phone}, message us on WhatsApp, email ${contact.email}, or send the short enquiry form on our contact page. Our team will get back to you to talk through availability and next steps. Please do not include medical records in a first enquiry.`,
    href: "/appointment",
  };
}
