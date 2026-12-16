import { cookies } from "next/headers";
import { authConfigured, authSetupProblems, currentUser, sessionName } from "../../lib/auth.mjs";
import Dashboard from "../../components/admin/Dashboard";
import StaffLogin from "../../components/admin/StaffLogin";
import "./admin.css";

export const metadata = {
  title: "Staff dashboard",
  robots: { index: false, follow: false },
  // Lets staff install the admin panel as an app (see public/admin.webmanifest and public/admin-sw.js).
  manifest: "/admin.webmanifest",
  appleWebApp: { capable: true, title: "OVIRA Admin", statusBarStyle: "default" },
  icons: { apple: "/admin-app/icon-192.png" },
};
export const dynamic = "force-dynamic";

export default async function Admin() {
  const user = authConfigured() ? await currentUser((await cookies()).get(sessionName)?.value).catch(() => null) : null;
  if (!user) {
    // Only setting names are shown, and only while sign-in is unusable anyway.
    return <StaffLogin configured={authConfigured()} problems={authConfigured() ? [] : authSetupProblems()} />;
  }
  return <Dashboard user={user} />;
}
