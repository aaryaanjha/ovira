import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authConfigured, authSetupProblems, currentUser, sessionName } from "../../lib/auth.mjs";
import { slugFor } from "../../lib/my-space.mjs";
import StaffLogin from "../../components/admin/StaffLogin";
import { staffMetadata } from "../../components/admin/portals";
import "../admin/admin.css";

export const metadata = staffMetadata;
export const dynamic = "force-dynamic";

// The front door of the staff portal: everyone, care executives too, is sent on to their own page,
// and the owner to the admin portal.
export default async function Staff() {
  const user = authConfigured() ? await currentUser((await cookies()).get(sessionName)?.value, { space: true }).catch(() => null) : null;
  if (!user) return <StaffLogin portal="staff" space configured={authConfigured()} problems={authConfigured() ? [] : authSetupProblems()} />;
  const slug = await slugFor(user.id);
  redirect(slug ? "/staff/" + slug : "/admin");
}
