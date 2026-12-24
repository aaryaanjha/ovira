import { cookies } from "next/headers";
import { authConfigured, authSetupProblems, currentUser, sessionName } from "../../lib/auth.mjs";
import Dashboard from "../../components/admin/Dashboard";
import StaffLogin from "../../components/admin/StaffLogin";
import "../admin/admin.css";

export const metadata = {
  title: "Staff portal",
  robots: { index: false, follow: false },
  manifest: "/staff.webmanifest",
  appleWebApp: { capable: true, title: "OVIRA Staff", statusBarStyle: "default" },
  icons: { apple: "/admin-app/staff-192.png" },
};
export const dynamic = "force-dynamic";

// The backend team's application. The owner and managers may look in too.
export default async function Staff() {
  const user = authConfigured() ? await currentUser((await cookies()).get(sessionName)?.value).catch(() => null) : null;
  if (!user) return <StaffLogin portal="staff" configured={authConfigured()} problems={authConfigured() ? [] : authSetupProblems()} />;
  return <Dashboard user={user} portal="staff" />;
}
