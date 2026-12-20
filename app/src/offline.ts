// Offline support: the service worker (sw.js, written at build time) keeps the app's own
// files on the device; the library keeps the notes in IndexedDB.

/** True for a failure to reach the internet at all (as opposed to an error from Dropbox). */
export function isNetworkError(e: unknown): boolean {
  return (typeof navigator !== "undefined" && navigator.onLine === false) || e instanceof TypeError;
}

/** Registers the service worker, and switches to a new version of the app when one is installed. */
export function registerOffline(isBusy: () => boolean) {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  const hadWorker = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("./sw.js").catch(() => undefined);
  // A new version took over: reload to use it, unless a sermon is open for writing or preaching.
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadWorker) return;
    const reload = () => {
      if (isBusy()) return false;
      location.reload();
      return true;
    };
    if (!reload()) addEventListener("hashchange", function retry() {
      if (reload()) removeEventListener("hashchange", retry);
    });
  });
}
