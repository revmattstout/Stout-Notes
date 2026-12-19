import { useState } from "preact/hooks";
import { DemoStore } from "../storage/demo";
import { disconnectDropbox, isDropboxConnected, redirectUri, startDropboxSignIn } from "../storage/dropbox";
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
          <>
            <p>
              Connect Dropbox to use your own sermons on this device. Until then, the app shows a few sample sermons kept only in
              this browser.
            </p>
            <label>
              Dropbox app key
              <input value={appKey} onInput={(e) => setAppKey((e.target as HTMLInputElement).value.trim())} placeholder="e.g. abc123xyz" />
            </label>
            <button
              class="primary"
              disabled={!appKey}
              onClick={() => {
                setPref(APP_KEY, appKey);
                void startDropboxSignIn(appKey);
              }}
            >
              Connect Dropbox
            </button>
            <p class="muted small">
              The Dropbox app must list this address as a redirect URI: <code>{redirectUri()}</code>
            </p>
          </>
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
