"use client";

import { useEffect, useRef, useState } from "react";
import { request } from "./request";

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
const subscription = async path => (await navigator.serviceWorker.getRegistration(path))?.pushManager.getSubscription();
const keyBytes = text => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), letter => letter.charCodeAt(0));

// Signing out also stops the alerts on this device.
export async function stopAlerts(path) {
  try {
    if (!supported()) return;
    const current = await subscription(path);
    if (!current) return;
    await request("push", "DELETE", { endpoint: current.endpoint });
    await current.unsubscribe();
  } catch {} // Signing out must work even when the alert service does not answer.
}

function chime() {
  try {
    const audio = new AudioContext(), tone = audio.createOscillator(), volume = audio.createGain();
    tone.frequency.setValueAtTime(880, 0);
    tone.frequency.setValueAtTime(1175, 0.15);
    volume.gain.setValueAtTime(0.15, 0);
    volume.gain.exponentialRampToValueAtTime(0.001, 0.6);
    tone.connect(volume).connect(audio.destination);
    tone.start();
    tone.stop(0.6);
    tone.onended = () => void audio.close();
  } catch {} // No sound before the person has clicked anything. The banner shows anyway.
}

// Watches for new enquiries while the portal is open: a banner, a sound and the menu badge.
export function useEnquiryAlerts(enabled) {
  const [state, setState] = useState({ waiting: 0, fresh: false, signedOut: false });
  const newest = useRef(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    async function check() {
      try {
        const data = await request("alerts");
        if (!live) return;
        const fresh = newest.current !== null && data.newest > newest.current;
        if (newest.current === null || fresh) newest.current = data.newest;
        if (fresh) chime();
        setState(current => ({ waiting: data.waiting, fresh: fresh || (current.fresh && data.waiting > 0), signedOut: false }));
      } catch (error) {
        if (live && /session has ended/.test(error.message)) setState(current => ({ ...current, signedOut: true }));
      }
    }
    void check();
    const timer = setInterval(check, 30000);
    return () => { live = false; clearInterval(timer); };
  }, [enabled]);
  return [state, () => setState(current => ({ ...current, fresh: false }))];
}

// "Alert me on this device", also while the portal is closed.
export function AlertSwitch({ path }) {
  const [mode, setMode] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    // An iPhone or iPad only offers alerts once the portal is on the Home Screen.
    const check = async () => !supported() ? /iphone|ipad/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1 ? "install" : "none"
      : Notification.permission === "denied" ? "denied" : await subscription(path) ? "on" : "off";
    check().then(setMode).catch(() => setMode("none"));
  }, [path]);

  async function turnOn() {
    setError("");
    try {
      if (await Notification.requestPermission() !== "granted") { setMode("denied"); return; }
      await navigator.serviceWorker.register("/admin-sw.js", { scope: path });
      const registration = await navigator.serviceWorker.ready;
      const { key } = await request("push");
      const made = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
      await request("push", "POST", { endpoint: made.endpoint });
      setMode("on");
    } catch (pushError) { setError(pushError.message || "Alerts could not be switched on."); }
  }
  if (!mode) return null;
  return <div className="desk-alerts">
    {mode === "on" && <p>New enquiries alert this device, also while the portal is closed. <button type="button" onClick={() => { void stopAlerts(path); setMode("off"); }}>Turn off</button></p>}
    {mode === "off" && <><p>Get an alert on this device when a client fills in the form.</p><button type="button" className="admin-button primary" onClick={() => void turnOn()}>Turn on alerts</button></>}
    {mode === "denied" && <p>Alerts are blocked in this browser. Allow notifications for this site in the browser&apos;s settings, then reload.</p>}
    {mode === "install" && <p>To get alerts on an iPhone or iPad, tap Share, then Add to Home Screen, and open the portal from there.</p>}
    {mode === "none" && <p>This browser cannot show alerts while the portal is closed. Use Chrome, Edge, Safari or Firefox.</p>}
    {error && <p className="admin-error" role="alert">{error}</p>}
  </div>;
}
