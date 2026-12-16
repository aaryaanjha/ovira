import "./globals.css";
import "./design.css";
import "./handcrafted.css";
import { Figtree, Fraunces } from "next/font/google";
import { siteUrl } from "../lib/seo.mjs";
import { siteKeywords } from "../lib/seo-content.mjs";
import { Analytics } from "@vercel/analytics/next";

// Fraunces gives headings a warm serif (only the optical-size axis is loaded, to keep the font small); Figtree keeps body copy warm and
// easy to read. Only upright styles are loaded: the site uses no italic or script text.
const fraunces = Fraunces({
  subsets: ["latin"],
  axes: ["opsz"],
  display: "swap",
  // The automatic fallback is sized for Fraunces' default width, but headings use the narrower
  // display optical size, so headings re-wrapped when the font arrived (layout shift). A fallback
  // tuned to the display width is defined in handcrafted.css instead.
  adjustFontFallback: false,
  fallback: ["Fraunces Display Fallback", "Georgia", "serif"],
  variable: "--font-fraunces",
});
const figtree = Figtree({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-figtree",
});

export const metadata = {
  metadataBase: new URL(siteUrl("/")),
  verification: {
    google: (process.env.GOOGLE_SITE_VERIFICATION || "").trim() || undefined,
  },
  title: { default: "IVF & Fertility Guidance in India and Delhi NCR | OVIRA", template: "%s | OVIRA" },
  description: "Clear, compassionate fertility and IVF information from OVIRA: how IVF works, IVF vs IUI, PCOS and fertility, common myths, and how to reach our team.",
  keywords: siteKeywords,
  applicationName: "OVIRA",
  publisher: "OVIRA",
  category: "Fertility care",
  alternates: { canonical: "/" },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
  },
  openGraph: {
    type: "website",
    locale: "en_IN",
    siteName: "OVIRA",
    title: "IVF & Fertility Guidance in India and Delhi NCR | OVIRA",
    description: "Clear, compassionate fertility and IVF information from OVIRA: how IVF works, IVF vs IUI, PCOS and fertility, common myths, and how to reach our team.",
    url: "/",
    images: [{ url: "/assets/ovira-share.jpg", width: 1200, height: 630, alt: "OVIRA fertility care and IVF information" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "IVF & Fertility Guidance in India and Delhi NCR | OVIRA",
    description: "Clear, compassionate fertility and IVF information from OVIRA: how IVF works, IVF vs IUI, PCOS, common myths, and how to reach our team.",
    images: ["/assets/ovira-share.jpg"],
  },
};
export const viewport = { themeColor: "#2C3E42" };

export default function RootLayout({ children }) {
  return <html lang="en-IN"><body className={`${fraunces.variable} ${figtree.variable} site-fonts`}>{children}<Analytics /></body></html>;
}
