// Vercel gives test ("preview") versions of the site the same environment variables as the live
// site when a variable is shared between them. A test version must never read or change live
// enquiries, content or images, so there it only accepts the variable with PREVIEW_ in front,
// for example PREVIEW_DATABASE_URL pointing at a separate test database.
export const isPreview = () => process.env.VERCEL_ENV === "preview";

export function liveEnv(name) {
  return (process.env[isPreview() ? "PREVIEW_" + name : name] || "").trim();
}

// The region of the live Supabase database, for example "ap-south-1", or "" when it is not known.
// Only the region is taken from the address, so it is safe to show or log.
export function databaseRegion() {
  const address = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
  return /-([a-z]{2}-[a-z]+-\d)\.pooler\.supabase\.com(?::|\/|$)/i.exec(address)?.[1].toLowerCase() || "";
}
