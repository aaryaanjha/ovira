// Where an enquiry came from: the page, the referring site and any campaign tags in the address.
// Only these markers are sent; nothing about the visitor's browsing is stored.
export function leadSource() {
  if (typeof window === "undefined") return {};
  const params = new URLSearchParams(window.location.search);
  for (const name of ["utm_source", "utm_medium", "utm_campaign"]) {
    if (params.get(name)) try { sessionStorage.setItem("ovira_" + name, params.get(name).slice(0, 100)); } catch {}
  }
  const tag = name => {
    try { return (params.get(name) || sessionStorage.getItem("ovira_" + name) || "").slice(0, 100); } catch { return ""; }
  };
  let referrer = "";
  try {
    if (document.referrer && new URL(document.referrer).host !== window.location.host) referrer = document.referrer;
  } catch {}
  return {
    page: window.location.pathname.slice(0, 200), referrer,
    utmSource: tag("utm_source"), utmMedium: tag("utm_medium"), utmCampaign: tag("utm_campaign"),
  };
}
