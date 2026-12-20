import { useEffect, useMemo, useState } from "preact/hooks";
import { Library } from "./library";
import { autoSyncReadwise } from "./readwise";
import { ensureNextYearLog } from "./planning";
import { fetchVault, type Vault } from "./vault";
import { UnlockView } from "./views/UnlockView";
import { forgetEverything, isSessionOnly } from "./prefs";
import { clearCache } from "./library";
import { finishDropboxSignIn } from "./storage/dropbox";
import { connectedKind, makeStore, type StoreKind } from "./storage/connection";
import { LibraryView, ReferenceView } from "./views/LibraryView";
import { EditorView } from "./views/EditorView";
import { ReadwiseView } from "./views/ReadwiseView";
import { OccasionsView } from "./views/OccasionsView";
import { HistoryView } from "./views/HistoryView";
import { PulpitView } from "./views/PulpitView";
import { LogView } from "./views/LogView";
import { SettingsView } from "./views/SettingsView";
import { ImportView } from "./views/ImportView";
import { PopoutPanel } from "./views/PopoutPanel";
import { usePopout } from "./popout";
import { BLANK } from "./edition";
import { AccountView } from "./views/AccountView";
import { accountEmail, accountsAvailable, keepAccountCurrent, saveToAccount } from "./account";

/** Hash routes: #/  #/edit/<path>  #/pulpit/<path>  #/log/<year>  #/settings */
export type Route =
  | { name: "library" }
  | { name: "reference" }
  | { name: "readwise" }
  | { name: "occasions" }
  | { name: "history" }
  | { name: "edit"; path: string }
  | { name: "pulpit"; path: string }
  | { name: "log"; year?: string }
  | { name: "settings" }
  | { name: "account" }
  | { name: "import" };

function parseRoute(hash: string): Route {
  const [, name, ...rest] = hash.replace(/^#/, "").split("/");
  const arg = decodeURIComponent(rest.join("/"));
  if (name === "edit" && arg) return { name: "edit", path: arg };
  if (name === "pulpit" && arg) return { name: "pulpit", path: arg };
  if (name === "log") return { name: "log", year: arg || undefined };
  if (name === "settings") return { name: "settings" };
  if (name === "account") return { name: "account" };
  if (name === "reference") return { name: "reference" };
  if (name === "readwise") return { name: "readwise" };
  if (name === "occasions") return { name: "occasions" };
  if (name === "history") return { name: "history" };
  if (name === "import") return { name: "import" };
  return { name: "library" };
}

export function href(route: Route): string {
  switch (route.name) {
    case "edit":
    case "pulpit":
      return `#/${route.name}/${encodeURIComponent(route.path)}`;
    case "log":
      return `#/log/${route.year ?? ""}`;
    case "settings":
      return "#/settings";
    case "account":
      return "#/account";
    case "reference":
      return "#/reference";
    case "readwise":
      return "#/readwise";
    case "occasions":
      return "#/occasions";
    case "history":
      return "#/history";
    case "import":
      return "#/import";
    default:
      return "#/";
  }
}

export function go(route: Route) {
  location.hash = href(route);
}

export function useLibrary(lib: Library) {
  const [, setTick] = useState(0);
  useEffect(() => lib.subscribe(() => setTick((t) => t + 1)), [lib]);
}

export function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.hash));
  const [ready, setReady] = useState(false);
  const [signInError, setSignInError] = useState<string>();
  const [storeKind, setStoreKind] = useState<StoreKind>("demo");
  const [vault, setVault] = useState<Vault>();
  const popout = usePopout();
  const [skipUnlock, setSkipUnlock] = useState(() => sessionStorageFlag());
  const [, setAccountTick] = useState(0);

  // Keep the account's copy of the cloud sign-in current when the service renews it.
  useEffect(() => keepAccountCurrent(), []);

  useEffect(() => {
    const onHash = () => setRoute(parseRoute(location.hash));
    addEventListener("hashchange", onHash);
    finishDropboxSignIn()
      .catch((e: unknown) => setSignInError(e instanceof Error ? e.message : String(e)))
      .finally(async () => {
        const kind = connectedKind();
        const connected = kind !== "demo";
        // A browser that isn't signed in yet can be unlocked with the Stout Notes password.
        // The blank copy for other people never offers Matt's password sign-in.
        if (!connected && !BLANK) setVault(await fetchVault());
        setStoreKind(kind);
        setReady(true);
      });
    return () => removeEventListener("hashchange", onHash);
  }, []);

  const lib = useMemo(() => new Library(makeStore(storeKind)), [storeKind]);

  useEffect(() => {
    if (!ready) return;
    const refresh = () =>
      lib
        .refresh()
        .then(() => ensureNextYearLog(lib))
        .then(() => autoSyncReadwise(lib));
    void refresh();
    // Pick up changes made on other devices when coming back to the app.
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    // Back online after a spell without internet: upload what was saved meanwhile and fetch what changed.
    const onOnline = () => void refresh();
    addEventListener("online", onOnline);
    // Readwise syncs once a day; check hourly in case the app stays open.
    const hourly = window.setInterval(() => void autoSyncReadwise(lib), 60 * 60 * 1000);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      removeEventListener("online", onOnline);
      window.clearInterval(hourly);
    };
  }, [lib, ready]);

  if (!ready) return <div class="splash">Loading…</div>;

  const onStoreChanged = () => setStoreKind(connectedKind());
  /** After connecting or disconnecting a service: the account keeps the new sign-in. */
  const onConnectionChanged = () => {
    onStoreChanged();
    void saveToAccount().catch((e: unknown) => setSignInError(`Your account couldn't save the new sign-in: ${e instanceof Error ? e.message : String(e)}`));
  };
  const skip = () => {
    setSessionStorageFlag();
    setSkipUnlock(true);
  };

  // The shared copy's front door: sign in, create an account, or look around.
  const wantsAccount = route.name === "account" && !accountEmail();
  if (BLANK && accountsAvailable() && !accountEmail() && ((storeKind === "demo" && !skipUnlock) || wantsAccount))
    return (
      <AccountView
        start={wantsAccount ? "signup" : "signin"}
        onSignedIn={() => {
          setAccountTick((t) => t + 1);
          onStoreChanged();
          // An account made before connecting a service goes to Settings to connect one.
          go(connectedKind() === "demo" ? { name: "settings" } : { name: "library" });
        }}
        onSignedUp={() => {
          setAccountTick((t) => t + 1);
          go({ name: "settings" });
        }}
        onSkip={wantsAccount ? () => go({ name: "settings" }) : skip}
      />
    );

  if (vault && storeKind === "demo" && !skipUnlock)
    return (
      <UnlockView
        vault={vault}
        onUnlocked={onStoreChanged}
        onSkip={() => {
          setSessionStorageFlag();
          setSkipUnlock(true);
        }}
      />
    );

  return (
    <>
      {storeKind !== "demo" && isSessionOnly() && (
        <div class="public-banner">
          Public computer: Stout Notes forgets you when this window closes.{" "}
          <button class="link" onClick={() => void lockBrowser()}>
            Lock now
          </button>
        </div>
      )}
      {signInError && <div class="banner error">{signInError}</div>}
      {route.name === "library" && <LibraryView lib={lib} />}
      {route.name === "reference" && <ReferenceView lib={lib} />}
      {route.name === "history" && <HistoryView lib={lib} />}
      {route.name === "occasions" && <OccasionsView lib={lib} />}
      {route.name === "readwise" && <ReadwiseView lib={lib} />}
      {route.name === "edit" && <EditorView key={route.path} lib={lib} path={route.path} />}
      {route.name === "pulpit" && <PulpitView lib={lib} path={route.path} />}
      {route.name === "log" && <LogView lib={lib} year={route.year} />}
      {route.name === "settings" && <SettingsView lib={lib} onStoreChanged={onConnectionChanged} />}
      {route.name === "import" && <ImportView lib={lib} />}
      {popout !== undefined && route.name !== "pulpit" && <PopoutPanel lib={lib} path={popout} />}
    </>
  );
}

const SKIP_KEY = "stout-notes:skip-unlock";

function sessionStorageFlag(): boolean {
  try {
    return sessionStorage.getItem(SKIP_KEY) === "1";
  } catch {
    return false;
  }
}

function setSessionStorageFlag() {
  try {
    sessionStorage.setItem(SKIP_KEY, "1");
  } catch {
    /* not kept */
  }
}

/** Signs this browser out of everything and removes the offline copy of the library. */
export async function lockBrowser() {
  forgetEverything();
  await clearCache();
  location.hash = "#/";
  location.reload();
}
