import { useEffect, useState } from "preact/hooks";
import { DemoStore } from "../storage/demo";
import { disconnectDropbox, finishDropboxSignInWithCode, isDropboxConnected, prepareDropboxSignIn } from "../storage/dropbox";
import type { Library } from "../library";
import { getPref, setPref } from "../prefs";

const APP_KEY = "stout-notes:dropbox-app-key";

export function SettingsView({ lib, onStoreChanged }: { lib: Library; onStoreChanged: () => void }) {
  const [appKey, setAppKey] = useState(() => getPref(APP_KEY) ?? import.meta.env.VITE_DROPBOX_APP_KEY ?? "");
  const connected = isDropboxConnected();

  return (
    <div class="page narrow">
      <header class="topbar">
        <a href="#/" class="back">
          ← Sermons
        </a>
        <h1>Settings</h1>
      </header>

      <section>
        <h2>Dropbox</h2>
        {connected ? (
          <>
            <p>Connected. Your sermons are in the Dropbox folder Apps / Stout Notes, and sync to every device you sign in on.</p>
            <button
              onClick={() => {
                disconnectDropbox();
                onStoreChanged();
              }}
            >
              Disconnect Dropbox on this device
            </button>
          </>
        ) : (
          <ConnectDropbox appKey={appKey} setAppKey={setAppKey} onConnected={onStoreChanged} />
        )}
      </section>

      <section>
        <h2>Evernote</h2>
        <p>Bring your sermons, attachments and sermon log over from Evernote.</p>
        <a href="#/import">
          <button>Import from Evernote</button>
        </a>
      </section>

      {lib.store.kind === "demo" && (
        <section>
          <h2>Sample library</h2>
          <button
            onClick={() => {
              DemoStore.reset();
              location.reload();
            }}
          >
            Reset the sample sermons
          </button>
        </section>
      )}

      <section>
        <h2>Install on iPad and iPhone</h2>
        <p>In Safari, tap Share, then Add to Home Screen. Stout Notes then opens full screen like any other app.</p>
      </section>
    </div>
  );
}

function ConnectDropbox({
  appKey,
  setAppKey,
  onConnected,
}: {
  appKey: string;
  setAppKey: (k: string) => void;
  onConnected: () => void;
}) {
  const [authUrl, setAuthUrl] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // Prepare the Dropbox link as soon as there is a key, so tapping it opens Dropbox straight away.
  useEffect(() => {
    setAuthUrl("");
    if (!/^[a-z0-9]{8,}$/i.test(appKey)) return;
    setPref(APP_KEY, appKey);
    void prepareDropboxSignIn(appKey).then(setAuthUrl, (e: unknown) => setError(String(e)));
  }, [appKey]);

  const finish = async () => {
    setBusy(true);
    setError("");
    try {
      await finishDropboxSignInWithCode(code);
      onConnected();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p>Connect Dropbox to use your own sermons. Until then, the app shows a few sample sermons kept only in this browser.</p>
      <ol class="steps">
        <li>
          <label>
            Paste your Dropbox app key
            <input value={appKey} onInput={(e) => setAppKey((e.target as HTMLInputElement).value.trim())} placeholder="e.g. abc123xyz" />
          </label>
        </li>
        <li>
          {authUrl ? (
            <a class="button primary" href={authUrl} target="_blank" rel="noopener">
              Open Dropbox
            </a>
          ) : (
            <button class="primary" disabled>
              Open Dropbox
            </button>
          )}{" "}
          and press <b>Allow</b>. Dropbox then shows a code: copy it.
        </li>
        <li>
          <label>
            Come back here and paste the code
            <input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value.trim())} autoComplete="off" />
          </label>
          <button class="primary" disabled={!code || busy} onClick={finish}>
            {busy ? "Connecting…" : "Finish connecting"}
          </button>
        </li>
      </ol>
      {error && <p class="status error">{error}</p>}
    </>
  );
}
