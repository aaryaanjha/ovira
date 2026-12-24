"use client";

import { useEffect, useState } from "react";

// Registers the portal's service worker and offers to install it on this device.
export default function InstallApp({ path = "/admin", name = "OVIRA Admin" }) {
  const [prompt, setPrompt] = useState(null);
  const [mode, setMode] = useState("");

  useEffect(() => {
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/admin-sw.js", { scope: path }).catch(() => {});
    const standalone = window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
    if (standalone) return;
    // iPhone and iPad have no install prompt; they add apps from the Share menu.
    if (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) setMode("ios");
    const offer = event => { event.preventDefault(); setPrompt(event); setMode("prompt"); };
    const installed = () => { setPrompt(null); setMode(""); };
    window.addEventListener("beforeinstallprompt", offer);
    window.addEventListener("appinstalled", installed);
    return () => { window.removeEventListener("beforeinstallprompt", offer); window.removeEventListener("appinstalled", installed); };
  }, [path]);

  if (mode === "prompt") {
    return <button type="button" className="admin-install" onClick={async () => {
      prompt.prompt();
      await prompt.userChoice.catch(() => null);
      setPrompt(null);
      setMode("");
    }}>Install the {name} app</button>;
  }
  if (mode === "ios") {
    return <p className="admin-install-hint">Install as an app: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>;
  }
  return null;
}
