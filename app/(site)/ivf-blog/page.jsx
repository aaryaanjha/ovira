import JsonLd from "../../../components/JsonLd";
import Journal from "../../../components/Journal";
import { PopularGuides } from "../../../components/PublicContent";
import { publicArticles } from "../../../lib/store.mjs";
import { breadcrumbSchema, pageMetadata, siteUrl } from "../../../lib/seo.mjs";

export const metadata = pageMetadata({
  title: "IVF Blog: Fertility and IVF Guides and Advice",
  description: "The OVIRA IVF blog: plain-language guides to IVF treatment steps, IVF vs IUI, fertility tests, PCOS, ovulation, twins and emotional wellbeing.",
  path: "/ivf-blog",
  keywords: ["IVF blog", "fertility blog", "IVF articles", "IVF guide", "IVF process", "IVF vs IUI", "PCOS and fertility", "ovulation", "IVF India"],
});

// Topic guide shown under the article list. Each topic links to its starter article when that
// article is published (so links can never break); the text itself stays useful either way.
const topics = [
  {
    heading: "Understanding IVF",
    text: "IVF (in vitro fertilisation) joins eggs and sperm in a laboratory, then places an embryo in the uterus. Start here if you are new to treatment: what IVF is, who it may help, and what each stage of a cycle involves, from ovarian stimulation and egg collection to embryo transfer and the pregnancy test.",
    slugs: ["what-is-ivf", "ivf-treatment-process"],
  },
  {
    heading: "Choosing between treatments",
    text: "IVF is not the only option. Depending on test results, a fertility specialist may first discuss ovulation medicines or IUI (intrauterine insemination). Our comparison explains how IUI and IVF differ, and the questions worth asking before you decide.",
    slugs: ["ivf-vs-iui"],
  },
  {
    heading: "Causes of infertility",
    text: "Fertility problems can involve either partner, or both. These guides cover ovulation, PCOS, and how male and female factors are assessed, so the first consultation feels less unfamiliar.",
    slugs: ["understanding-ovulation", "pcos-and-infertility", "fertility-and-partners"],
  },
  {
    heading: "Myths, risks and wellbeing",
    text: "Many worries come from things heard from friends or online. Read how embryo transfer choices affect the chance of twins, how to look after your emotional wellbeing during treatment, and what to expect from a first fertility conversation.",
    slugs: ["ivf-and-twins", "supporting-wellbeing", "fertility-first-steps"],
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
        <p>Explore IVF treatment steps and procedures, IUI treatment, fertility evaluation, common fertility problems and causes of infertility, male and female infertility factors, PCOS treatment options and ovulation problems, and emotional wellbeing. Every article is general information to help you prepare questions for a qualified fertility specialist.</p>
      </section>
      <div className="wrap blogs-guides"><PopularGuides articles={articles} heading="Start with these guides" /></div>
      <Journal articles={articles} />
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
