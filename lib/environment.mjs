// Vercel gives test ("preview") versions of the site the same environment variables as the live
// site when a variable is shared between them. A test version must never read or change live
// enquiries, content or images, so there it only accepts the variable with PREVIEW_ in front,
// for example PREVIEW_DATABASE_URL pointing at a separate test database.
export const isPreview = () => process.env.VERCEL_ENV === "preview";

export function liveEnv(name) {
  return (process.env[isPreview() ? "PREVIEW_" + name : name] || "").trim();
}
