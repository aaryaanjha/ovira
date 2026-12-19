import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { authConfigured, authSetupProblems, currentUser, sessionName } from "../../lib/auth.mjs";
import { can } from "../../lib/roles.mjs";
import StaffLogin from "../../components/admin/StaffLogin";
import AnalyticsDashboard from "../../components/analytics/AnalyticsDashboard";
import "../admin/admin.css";

export const metadata = {
  // Generic title so the browser tab does not reveal the page to people without access.
  title: "Staff sign-in",
  robots: { index: false, follow: false, nocache: true },
};
export const dynamic = "force-dynamic";

// Private website analytics. Sign-in uses the same staff accounts as /admin. The owner always has
// access; other staff only when the owner turns it on for them (Staff & partners). Everyone else
// gets "Page not found", so the page's existence is not revealed to signed-in staff without access.
export default async function Analytics() {
  const user = authConfigured() ? await currentUser((await cookies()).get(sessionName)?.value).catch(() => null) : null;
  if (!user) {
    return <StaffLogin configured={authConfigured()} problems={authConfigured() ? [] : authSetupProblems()}
      title="Website analytics sign-in" hint="Use your OVIRA admin login. Only the owner and people they allow can open analytics." />;
  }
  if (!can(user, "webanalytics.view")) notFound();
  return <AnalyticsDashboard standalone user={{ name: user.name, username: user.username }} />;
}
