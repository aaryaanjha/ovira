import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authConfigured, authSetupProblems, currentUser, sessionName } from "../../../lib/auth.mjs";
import { slugFor } from "../../../lib/my-space.mjs";
import { isOwner } from "../../../lib/roles.mjs";
import Dashboard from "../../../components/admin/Dashboard";
import StaffLogin from "../../../components/admin/StaffLogin";
import { staffMetadata } from "../../../components/admin/portals";
import "../../admin/admin.css";

export const metadata = staffMetadata;
export const dynamic = "force-dynamic";

// One person's own page. The address opens nothing without that person's (or the owner's) sign-in.
export default async function StaffPage({ params }) {
  const { name } = await params;
  const user = authConfigured() ? await currentUser((await cookies()).get(sessionName)?.value, { space: true }).catch(() => null) : null;
  if (!user) return <StaffLogin portal="staff" space hint="Sign in to open your page." configured={authConfigured()} problems={authConfigured() ? [] : authSetupProblems()} />;
  const own = await slugFor(user.id);
  if (name !== own && !isOwner(user)) redirect("/staff/" + own);
  return <Dashboard user={user} portal="staff" person={name} own={name === own} />;
}
