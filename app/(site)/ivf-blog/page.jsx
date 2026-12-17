import JsonLd from "../../../components/JsonLd";
import Journal from "../../../components/Journal";
import { PopularGuides } from "../../../components/PublicContent";
import { publicArticles } from "../../../lib/store.mjs";
import { articleSummary } from "../../../lib/content.mjs";
import { breadcrumbSchema, pageMetadata, siteUrl } from "../../../lib/seo.mjs";

export const metadata = pageMetadata({
  title: "IVF Blog: Fertility and IVF Guides and Advice",
  description: "Over 50 plain-language IVF and fertility guides: IVF steps and cost in India, IUI vs IVF, AMH and fertility tests, PCOS, male infertility, embryo transfer and more.",
  path: "/ivf-blog",
  keywords: ["IVF blog", "fertility blog", "IVF guide", "IVF process", "IVF cost in India", "IVF vs IUI", "AMH test", "fertility tests", "PCOS and fertility", "male infertility", "embryo transfer", "IVF India"],
});

// Topic guide shown under the article list. Each topic links to its starter article when that
// article is published (so links can never break); the text itself stays useful either way.
const topics = [
  {
    heading: "Fertility tests and diagnosis",
    text: "Before any treatment, a good evaluation looks at both partners. These guides explain what common tests measure, what they cannot tell you, and how to read results such as AMH, antral follicle count and semen analysis.",
    slugs: ["fertility-tests-for-couples", "fertility-tests-for-women", "amh-test-for-fertility", "low-amh-meaning-fertility", "ovarian-reserve-testing-amh-antral-follicle-count", "semen-analysis-test-results", "sperm-dna-fragmentation-test-meaning"],
  },
  {
    heading: "Causes of infertility",
    text: "Fertility problems can involve ovulation, the tubes, the uterus, sperm or no single clear cause. Start with the condition that matches your situation.",
    slugs: ["female-infertility-causes-tests-treatment", "male-infertility-causes-diagnosis-treatment", "pcos-and-infertility", "get-pregnant-with-pcos-without-ivf", "endometriosis-and-fertility", "blocked-fallopian-tubes-causes-tests-treatment", "irregular-periods-and-ovulation", "unexplained-infertility", "low-sperm-count-causes-treatment", "egg-quality-and-fertility", "recurrent-pregnancy-loss-causes-tests-support"],
  },
  {
    heading: "Understanding IVF",
    text: "IVF joins eggs and sperm in a laboratory, then places an embryo in the uterus. Follow a cycle stage by stage, from injections and egg retrieval to embryo grading and transfer.",
    slugs: ["what-is-ivf", "ivf-treatment-process", "ivf-injections-types-timing-side-effects", "ivf-medication-guide-common-fertility-medicines", "egg-retrieval-ivf-procedure-recovery", "icsi-treatment-process-who-needs-it", "embryo-grading-in-ivf-explained", "embryo-transfer-process", "blastocyst-vs-day-3-embryo-transfer", "single-embryo-transfer-benefits-risks", "frozen-embryo-transfer-fet-process", "ovarian-hyperstimulation-syndrome-ohss"],
  },
  {
    heading: "Choosing a treatment",
    text: "IVF is not the only option. Compare IUI and IVF, donor options and fertility preservation, and see what affects success rates and cost in India before you decide.",
    slugs: ["ivf-vs-iui", "iui-treatment-procedure-timing-success", "ivf-success-rates-factors", "ivf-after-35-fertility-treatment-planning", "ivf-for-unexplained-infertility", "ivf-with-donor-eggs-process-considerations", "ivf-with-donor-sperm-process-screening", "fertility-preservation-egg-sperm-freezing", "fertility-preservation-before-cancer-treatment", "ivf-cost-in-india", "how-to-choose-ivf-clinic-india"],
  },
  {
    heading: "After embryo transfer",
    text: "The wait, the pregnancy test and what comes next, including support if a cycle does not work or a pregnancy ends.",
    slugs: ["two-week-wait-after-ivf", "ivf-pregnancy-test-beta-hcg", "pregnancy-after-ivf-symptoms-scans-care", "ivf-and-miscarriage-risk-signs-support", "failed-ivf-cycle-reasons-next-steps"],
  },
  {
    heading: "Everyday fertility and wellbeing",
    text: "Cycle tracking, the fertile window, food, lifestyle and emotional support while you try to conceive.",
    slugs: ["understanding-ovulation", "what-is-ovulation-tracking", "fertile-window-signs-timing", "fertility-diet-foods-and-nutrition", "lifestyle-and-male-fertility-sperm-health", "fertility-counselling-emotional-support-ivf", "supporting-wellbeing", "ivf-and-twins", "fertility-and-partners", "fertility-first-steps"],
  },
];

export default async function Page() {
  const articles = await publicArticles();
  const bySlug = new Map(articles.map(article => [article.slug || article.id, article]));
  const collectionSchema = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: "OVIRA IVF Blog",
    url: siteUrl("/ivf-blog"),
    mainEntity: {
      "@type": "ItemList",
      itemListElement: articles.map((article, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: article.title,
        url: siteUrl("/article/" + encodeURIComponent(article.slug || article.id)),
      })),
    },
  };
  return (
    <main>
      <JsonLd data={breadcrumbSchema("IVF Blog", "/ivf-blog")} />
      {articles.length > 0 && <JsonLd data={collectionSchema} />}
      <section className="page-hero wrap">
        <p className="eyebrow">The OVIRA IVF blog</p>
        <h1>IVF and fertility guides <br />for your <em>journey.</em></h1>
        <p>{articles.length} guides to IVF treatment steps and procedures, IUI treatment, fertility evaluation, common fertility problems and causes of infertility, male and female infertility factors, PCOS treatment options and ovulation problems, and emotional wellbeing. Every article is general information to help you prepare questions for a qualified fertility specialist.</p>
      </section>
      <div className="wrap blogs-guides"><PopularGuides articles={articles} heading="Start with these guides" /></div>
      {/* Only what the list needs goes to the browser, not every full article. */}
      <Journal articles={articles.map(article => ({
        id: article.id, slug: article.slug, title: article.title, category: article.category,
        description: articleSummary(article), publishedAt: article.publishedAt, keywords: article.keywords || [],
        featuredImage: article.featuredImage || "", cardImage: article.cardImage || "", imageAlt: article.imageAlt || "",
      }))} />
      <section className="wrap blog-topics" aria-labelledby="blog-topics-title">
        <h2 id="blog-topics-title">Find the right IVF guide for where you are</h2>
        <p>Whether you are just starting to ask questions or are already planning treatment, these topics group our articles by the stage of your fertility journey.</p>
        <div className="blog-topics-grid">
          {topics.map(topic => {
            const links = topic.slugs.map(slug => bySlug.get(slug)).filter(Boolean);
            return (
              <article key={topic.heading}>
                <h3>{topic.heading}</h3>
                <p>{topic.text}</p>
                {links.length > 0 && <ul>{links.map(article => (
                  <li key={article.id}><a href={"/article/" + encodeURIComponent(article.slug || article.id)}>{article.title}</a></li>
                ))}</ul>}
              </article>
            );
          })}
        </div>
        <p className="blog-topics-note">These articles are general education, not medical advice. For questions about your own situation, <a href="/contact">contact the OVIRA care team</a> or read our <a href="/myths">IVF myths and facts</a>.</p>
      </section>
    </main>
  );
}
