import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import JsonLd from "../../../../components/JsonLd";
import { ArticleView } from "../../../../components/PublicContent";
import { reviewerSchema } from "../../../../lib/reviewer.mjs";
import GuideArticle, { guideWords } from "../../../../components/GuideArticle";
import { articleRedirect, articlesIncomplete, publicArticles, publicContact } from "../../../../lib/store.mjs";
import { articleSummary } from "../../../../lib/content.mjs";
import { fullTitle, pageMetadata, shortDescription, siteUrl } from "../../../../lib/seo.mjs";
import { tidyPath } from "../../../../lib/paths.mjs";

const loadArticles = cache(publicArticles);

export const dynamicParams = true;

// Pre-build the published articles; new ones are built on first visit and then cached.
export async function generateStaticParams() {
  return (await loadArticles()).map(article => ({ id: article.slug || article.id }));
}

export async function generateMetadata({ params }) {
  const { id } = await params;
  const article = (await loadArticles()).find(item => item.id === id || item.slug === id);
  if (!article) return {};
  const slug = article.slug || article.id;
  const title = fullTitle(article.seoTitle || article.title);
  const description = shortDescription(article.metaDescription || articleSummary(article));
  const url = "/article/" + encodeURIComponent(slug);
  const image = article.featuredImage || "/assets/ovira-share.jpg";
  const imageMeta = article.library ? { width: 1600, height: 900 } : {};
  return {
    ...pageMetadata({
      title: article.seoTitle || article.title,
      description,
      path: url,
      keywords: article.keywords,
    }),
    openGraph: {
      type: "article",
      title,
      description,
      url,
      publishedTime: article.publishedAt || undefined,
      modifiedTime: article.updatedAt || article.publishedAt || undefined,
      authors: [article.author || "OVIRA"],
      tags: [article.category, ...article.keywords.slice(0, 4)],
      images: [{ url: image, alt: article.imageAlt || article.title, ...imageMeta }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function Article({ params }) {
  const { id } = await params;
  const articles = await loadArticles();
  const index = articles.findIndex(item => item.id === id || item.slug === id);
  if (index === -1) {
    // An article whose address was changed in the admin panel keeps its old links working.
    const moved = await articleRedirect(id);
    if (moved) permanentRedirect("/article/" + encodeURIComponent(moved));
    // "/article/IVF-Cost-In-India" or a link pasted with a full stop after it.
    let tidy = id;
    try { tidy = tidyPath(decodeURIComponent(id)); } catch { tidy = tidyPath(id); }
    if (tidy !== id && articles.some(item => item.id === tidy || item.slug === tidy)) permanentRedirect("/article/" + encodeURIComponent(tidy));
    // During a database outage a published article can be missing from the list. An error keeps the
    // last good copy of the page in the cache; a 404 would replace it.
    if (articlesIncomplete()) throw new Error("Article list is incomplete: database unavailable.");
    notFound();
  }
  const article = articles[index];
  const slug = article.slug || article.id;
  const url = siteUrl("/article/" + encodeURIComponent(slug));
  const organizationId = siteUrl("/#organization");
  const articleSchema = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        "@id": url + "#article",
        // Google truncates headlines over 110 characters in Article results.
        headline: article.title.length > 110 ? article.title.slice(0, 109).trimEnd() + "…" : article.title,
        description: shortDescription(article.metaDescription || articleSummary(article)),
        // The page's sharing image is used when the article has no featured image of its own.
        image: [siteUrl(article.featuredImage || "/assets/ovira-share.jpg")],
        datePublished: article.publishedAt || undefined,
        dateModified: article.updatedAt || article.publishedAt || undefined,
        author: { "@type": "Organization", "@id": organizationId, name: "OVIRA", url: siteUrl("/about") },
        publisher: { "@id": organizationId },
        mainEntityOfPage: { "@type": "WebPage", "@id": url },
        inLanguage: "en-IN",
        articleSection: article.category || undefined,
        keywords: article.keywords.join(", "),
        wordCount: article.library ? guideWords(article) : [article.intro, ...article.sections.flat()].join(" ").trim().split(/\s+/).length,
        ...(article.library ? {
          image: [{ "@type": "ImageObject", url: siteUrl(article.featuredImage || "/assets/ovira-share.jpg"), width: 1600, height: 900, caption: article.imageAlt || article.title }],
          about: article.primaryKeyword ? { "@type": "Thing", name: article.primaryKeyword } : undefined,
          citation: article.references.filter(ref => ref.url).map(ref => ({ "@type": "CreativeWork", name: ref.label, url: ref.url })),
          author: { "@type": "Organization", "@id": organizationId, name: "OVIRA", url: siteUrl("/about") },
        } : {}),
      },
      ...(article.library ? [{
        // Health information page: what it is about, who it is for and when it was last updated.
        "@type": "MedicalWebPage",
        "@id": url,
        url,
        name: article.seoTitle || article.title,
        description: shortDescription(article.metaDescription || articleSummary(article)),
        inLanguage: "en-IN",
        isPartOf: { "@id": siteUrl("/#website") },
        primaryImageOfPage: { "@type": "ImageObject", url: siteUrl(article.featuredImage || "/assets/ovira-share.jpg"), width: 1600, height: 900 },
        lastReviewed: article.updatedAt.slice(0, 10),
        reviewedBy: reviewerSchema(),
        audience: { "@type": "PeopleAudience", audienceType: "Patients and couples trying to conceive" },
        // Answer engines and voice assistants read the direct answer first.
        speakable: { "@type": "SpeakableSpecification", cssSelector: [".gd-answer", "h1"] },
        breadcrumb: { "@id": url + "#breadcrumb" },
      }] : []),
      ...(article.library && article.faqs.length ? [{
        "@type": "FAQPage",
        "@id": url + "#faq",
        mainEntity: article.faqs.map(item => ({
          "@type": "Question", name: item.q, acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      }] : []),
      {
        "@type": "BreadcrumbList",
        "@id": url + "#breadcrumb",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: siteUrl("/") },
          { "@type": "ListItem", position: 2, name: "Fertility Articles", item: siteUrl("/ivf-blog") },
          { "@type": "ListItem", position: 3, name: article.title, item: url },
        ],
      },
    ],
  };
  // In-body links to related guides (only published ones, so they can never be broken links).
  const bySlug = new Map(articles.map(item => [item.slug || item.id, item]));
  const guides = article.relatedIds.map(slug => bySlug.get(slug)).filter(item => item && item.id !== article.id);
  const related = articles
    .filter(item => item.id !== article.id)
    .sort((a, b) => Number(b.category === article.category) - Number(a.category === article.category))
    .slice(0, 3);
  if (article.library) {
    const contact = await publicContact();
    const published = new Set(bySlug.keys());
    const ranked = [...guides, ...related.filter(item => !guides.includes(item))];
    return <><JsonLd data={articleSchema} />
      <GuideArticle article={article} related={ranked.slice(0, 3)} guides={guides} published={published} contact={contact} /></>;
  }
  return <><JsonLd data={articleSchema} /><ArticleView article={article} related={related} guides={guides} index={index} /></>;
}
