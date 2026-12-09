(() => {
  "use strict";
  const actions = document.getElementById("startup-actions");
  const spinner = document.getElementById("startup-spinner");
  if (!spinner) return;
  const parameters = new URLSearchParams(window.location.search);
  if (parameters.get("consent") !== "app") {
    if (actions) actions.hidden = false;
    if (spinner) spinner.hidden = true;
    return;
  }
  const api = window.CraftkinActivity;
  if (api) {
    window.onAdjustAttribution = api.receiveAttribution;
    window.addEventListener("online", api.scheduleReport);
  }
  let force = parameters.get("refresh") === "1";
  let authEventSent = false;
  async function waitRetry(error) {
    const delay = Math.max(2000, Math.min(2147483647, error?.retryAfterMs || 0));
    await new Promise(done => setTimeout(done, delay));
    while (document.hidden) {
      await new Promise(done => document.addEventListener("visibilitychange", done, { once: true }));
    }
  }
  async function start() {
    if (actions) actions.hidden = true;
    if (spinner) spinner.hidden = false;
    let launching = false;
    try {
      if (!api) throw new Error("Bootstrap unavailable");
      let storage;
      try { storage = window.localStorage; } catch {}
      const handlers = window.webkit?.messageHandlers;
      const currentBridge = handlers?.privacyAndTerms;
      const bridge = currentBridge || handlers?.[["web", "Navigation"].join("")];
      let opened = false;
      const context = await api.prepareContext(storage, window);
      launching = true;
      await api.launch({
        storage, context, fetch: window.fetch.bind(window),
        force, waitRetry,
        onAuthenticated: async isFirstRegister => {
          if (authEventSent || typeof currentBridge?.postMessage !== "function") return;
          authEventSent = true;
          try {
            await currentBridge.postMessage({ action: "authSucceeded", isAgree: isFirstRegister });
          } catch {
            // Older app versions do not handle this optional event.
          }
        },
        authorize: async (url, context) => {
          if (typeof bridge?.postMessage !== "function") return;
          const action = currentBridge ? "legalConsent1" : ["allow", "Navigation"].join("");
          const reply = await bridge.postMessage({ action, url, supportURL: context?.supportURL || "" });
          if (reply?.allowed !== true) throw new Error("Navigation unavailable");
          opened = reply.opened === true;
        },
        navigate: url => {
          if (!opened) window.location.replace(url);
        }
      });
      return true;
    } catch (error) {
      // The API retries failed requests in place. Never replay successful
      // requests for a validation or navigation error.
      if (launching && !error?.renewSession) {
        spinner.hidden = true;
        if (actions) actions.hidden = false;
        return true;
      }
      await waitRetry(error);
      if (!api || !window.CryptoJS) { window.location.reload(); return true; }
      force = false;
      return false;
    }
  }
  (async () => { while (!await start()) { /* retry only after the previous attempt settles */ } })();
})();
