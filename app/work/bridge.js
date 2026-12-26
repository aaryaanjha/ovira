// Runs the Ovira Work screens in a normal browser, so the care team can sign in on any phone or
// tablet. On a company phone the same screens talk to MainActivity.Bridge instead. This file is
// placed into the page by route.js and is not part of the website's own scripts.
(() => {
  const tokenKey = "ovira_work_token", deviceKey = "ovira_work_device";
  // Private windows may refuse storage; then the sign-in lasts until the page closes.
  const memory = {};
  const read = key => { try { return localStorage.getItem(key) || memory[key] || ""; } catch { return memory[key] || ""; } };
  const write = (key, value) => { memory[key] = value; try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch {} };

  function deviceSecret() {
    if (!read(deviceKey)) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      write(deviceKey, btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""));
    }
    return read(deviceKey);
  }
  function deviceName() {
    const agent = navigator.userAgent;
    // An iPad calls itself a Mac, but no Mac has a touch screen.
    const kind = /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1) ? "iPad"
      : /Android/.test(agent) ? (/Mobile/.test(agent) ? "Android phone" : "Android tablet") : "Computer";
    const browser = /Edg/.test(agent) ? "Edge" : /SamsungBrowser/.test(agent) ? "Samsung Internet" : /Firefox|FxiOS/.test(agent) ? "Firefox"
      : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "browser";
    return kind + " (" + browser + ")";
  }
  const withDevice = values => ({ ...values, device: deviceSecret(), model: deviceName(), appVersion: "web", lock: "off" });

  async function send(method, path, body) {
    const token = read(tokenKey);
    try {
      const response = await fetch("/api/staff/" + path, {
        method, cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(30000),
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
        ...(method === "POST" ? { body: JSON.stringify(body || {}) } : {}),
      });
      const text = await response.text();
      // The session ended, or the owner blocked this device.
      if (response.status === 401 && read(tokenKey) === token) write(tokenKey, "");
      return [response.status, text];
    } catch { return [0, JSON.stringify({ error: "No internet. Check the connection and try again." })]; }
  }
  const reply = (id, answer) => window.phoneReply(id, answer[0], answer[1]);

  window.Phone = {
    state: () => JSON.stringify({ signedIn: Boolean(read(tokenKey)), phoneApp: true, calls: false, web: true }),
    setup() {},
    search(words) { if (words.trim()) window.open("https://www.google.com/search?q=" + encodeURIComponent(words.trim()), "_blank", "noopener"); },
    map(place) { if (place.trim()) window.open("https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(place.trim()), "_blank", "noopener"); },
    social(url) { if (url.startsWith("https://")) window.open(url, "_blank", "noopener"); },
    async open(id, file) {
      const answer = await send("GET", "file?id=" + encodeURIComponent(file));
      if (answer[0] === 200) {
        const { name, type, data } = JSON.parse(answer[1]).data;
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), letter => letter.charCodeAt(0))], { type }));
        link.download = name;
        link.click();
        answer[1] = "{}";
      }
      reply(id, answer);
    },
    emergency: () => "",
    async sync(id) {
      const answer = read(tokenKey) ? await send("POST", "sync", { lock: "off" }) : await send("POST", "device", withDevice({}));
      // Signed out just now: ask again as a device, so the sign-in screen knows whether it is blocked.
      reply(id, answer[0] === 401 ? await send("POST", "device", withDevice({})) : answer);
    },
    async login(id, username, password, code) {
      const answer = await send("POST", "login", withDevice({ username, password, code }));
      if (answer[0] === 200) {
        write(tokenKey, JSON.parse(answer[1]).data.token);
        answer[1] = "{}";
      }
      reply(id, answer);
    },
    async send(id, method, resource, query, body) {
      const answer = await send(method, resource + (query ? "?id=" + encodeURIComponent(query) : ""), JSON.parse(body || "{}"));
      if (resource === "logout") {
        write(tokenKey, "");
        // Signing in at Staff login also signed in to the person's own page: leave nothing open behind.
        await fetch("/api/admin/session", { method: "DELETE" }).catch(() => {});
      }
      reply(id, answer);
    },
  };
  document.addEventListener("visibilitychange", () => { if (!document.hidden) window.fromPhone?.("resumed", ""); });
})();
