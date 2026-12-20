import { useEffect, useState } from "preact/hooks";
import { DemoStore } from "../storage/demo";
import { dropboxCredentials, finishDropboxSignInWithCode, prepareDropboxSignIn } from "../storage/dropbox";
import { connectedKind, disconnectAll, serviceName, whereFiles } from "../storage/connection";
import { finishSignIn, HANDOFF_KEY, isAvailable, pendingState, prepareSignIn, PROVIDERS, type CloudKind, type OAuthProvider } from "../storage/oauth";
import { lockBrowser } from "../App";
import { readwiseToken } from "../readwise";
import { lockVault, passwordProblem, VAULT_FILE } from "../vault";
import type { Library } from "../library";
import { getPref, setPref } from "../prefs";
import { BLANK, BUILT_IN_DROPBOX_APP_KEY } from "../edition";
import { accountEmail, accountsAvailable, changePassword, passwordProblem as accountPasswordProblem } from "../account";

const APP_KEY = "stout-notes:dropbox-app-key";

export function SettingsView({ lib, onStoreChanged }: { lib: Library; onStoreChanged: () => void }) {
  const [appKey, setAppKey] = useState(() => getPref(APP_KEY) || BUILT_IN_DROPBOX_APP_KEY);
  const kind = connectedKind();
  const connected = kind !== "demo";
  const choices: ("dropbox" | CloudKind)[] = ["dropbox", ...(["gdrive", "onedrive"] as CloudKind[]).filter((k) => isAvailable(PROVIDERS[k]))];
  const [choice, setChoice] = useState<"dropbox" | CloudKind | undefined>(choices.length === 1 ? "dropbox" : undefined);

  return (
    <div class="page narrow">
      <header class="topbar">
        <a href="#/" class="back">
          ← Sermons
        </a>
        <h1>Settings</h1>
      </header>

      {BLANK && accountsAvailable() && (
        <section>
          <h2>Your account</h2>
          {accountEmail() ? <AccountSettings email={accountEmail()!} /> : (
            <>
              <p>Create an account, and your email and password open your sermons on any device.</p>
              <a class="button primary" href="#/account">Create an account</a>
            </>
          )}
        </section>
      )}

      <section>
        <h2>Where your sermons are kept</h2>
        {connected ? (
          <>
            <p>Connected to {serviceName(kind)}. Your sermons are in {whereFiles(kind)}, and sync to every device you sign in on.</p>
            <button
              onClick={() => {
                disconnectAll();
                onStoreChanged();
              }}
            >
              Disconnect {serviceName(kind)} on this device
            </button>
          </>
        ) : (
          <>
            {choices.length > 1 && (
              <>
                <p>Choose the cloud service you already use. Your sermons are kept there, as files you own, and sync to all your devices.</p>
                <div class="segmented service-choice" role="radiogroup" aria-label="Cloud service">
                  {choices.map((k) => (
                    <button key={k} role="radio" aria-checked={choice === k} class={choice === k ? "on" : ""} onClick={() => setChoice(k)}>
                      {serviceName(k)}
                    </button>
                  ))}
                </div>
              </>
            )}
            {choice === "dropbox" && <ConnectDropbox appKey={appKey} setAppKey={setAppKey} onConnected={onStoreChanged} />}
            {choice && choice !== "dropbox" && <ConnectCloud key={choice} provider={PROVIDERS[choice]} onConnected={onStoreChanged} />}
          </>
        )}
      </section>

      {kind === "dropbox" && !BLANK && (
        <section>
          <h2>Password sign-in</h2>
          <PasswordSignIn lib={lib} />
        </section>
      )}

      {connected && !accountEmail() && (
        <section>
          <h2>This browser</h2>
          <p>Signs this browser out of {serviceName(kind)} and Readwise and removes the copy of your sermons kept here for offline use. Your sermons stay safe in {serviceName(kind)}.</p>
          <button
            class="danger-quiet bordered"
            onClick={() => {
              if (confirm(BLANK ? `Sign out and forget this browser? You'll need to connect ${serviceName(kind)} again to get back in.` : "Lock Stout Notes on this browser? You'll need your password (or to connect Dropbox again) to get back in.")) void lockBrowser();
            }}
          >
            Lock and forget this browser
          </button>
        </section>
      )}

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
      <ol class="steps">
        {/* With a Dropbox app built in, nobody needs to make their own or paste its key. */}
        {!BUILT_IN_DROPBOX_APP_KEY && (
          <li>
            <label>
              Paste your Dropbox app key
              <input value={appKey} onInput={(e) => setAppKey((e.target as HTMLInputElement).value.trim())} placeholder="e.g. abc123xyz" />
            </label>
          </li>
        )}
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

/** Signed in: who, change password, sign out. */
function AccountSettings({ email }: { email: string }) {
  const [open, setOpen] = useState(false);
  const [old, setOld] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();

  const change = async () => {
    const bad = accountPasswordProblem(next) || (next !== again ? "The two new passwords don't match." : "");
    if (bad) return setMsg({ ok: false, text: bad });
    setBusy(true);
    setMsg(undefined);
    try {
      await changePassword(old, next);
      setMsg({ ok: true, text: "Password changed. Use the new one from now on, on every device." });
      setOld("");
      setNext("");
      setAgain("");
      setOpen(false);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p>Signed in as <b>{email}</b>. Your password opens your sermons on any device.</p>
      {!open && <button onClick={() => setOpen(true)}>Change password</button>}{" "}
      <button
        class="danger-quiet bordered"
        onClick={() => {
          if (confirm("Sign out on this device? Your sermons stay safe, and your email and password bring them back.")) void lockBrowser();
        }}
      >
        Sign out
      </button>
      {open && (
        <div class="field-grid flat">
          <label>
            Current password
            <input type="password" autocomplete="current-password" value={old} onInput={(e) => setOld((e.target as HTMLInputElement).value)} />
          </label>
          <label>
            New password
            <input type="password" autocomplete="new-password" value={next} onInput={(e) => setNext((e.target as HTMLInputElement).value)} />
          </label>
          <label>
            Type it again
            <input type="password" autocomplete="new-password" value={again} onInput={(e) => setAgain((e.target as HTMLInputElement).value)} />
          </label>
          <div>
            <button class="primary" disabled={busy || !old || !next} onClick={() => void change()}>
              {busy ? "Changing…" : "Change password"}
            </button>{" "}
            <button onClick={() => setOpen(false)}>Cancel</button>
          </div>
        </div>
      )}
      {msg && <p class={msg.ok ? "status" : "status error"}>{msg.text}</p>}
    </>
  );
}

/** Google Drive or OneDrive: open the service, press Allow, and the code comes back (by itself on most computers, or pasted). */
function ConnectCloud({ provider, onConnected }: { provider: OAuthProvider; onConnected: () => void }) {
  const [authUrl, setAuthUrl] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void prepareSignIn(provider).then(setAuthUrl, (e: unknown) => setError(String(e)));
  }, [provider]);

  const finish = async (c: string) => {
    setBusy(true);
    setError("");
    try {
      await finishSignIn(provider, c);
      onConnected();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // When the sign-in page opened in another tab of this same browser, it leaves the code here.
  useEffect(() => {
    const take = () => {
      try {
        const raw = localStorage.getItem(HANDOFF_KEY);
        if (!raw) return;
        const h = JSON.parse(raw) as { code: string; state: string };
        if (h.state !== pendingState()) return;
        localStorage.removeItem(HANDOFF_KEY);
        void finish(h.code);
      } catch {
        /* nothing handed over */
      }
    };
    take();
    addEventListener("storage", take);
    document.addEventListener("visibilitychange", take);
    return () => {
      removeEventListener("storage", take);
      document.removeEventListener("visibilitychange", take);
    };
  }, [provider]);

  return (
    <>
      <ol class="steps">
        <li>
          {authUrl ? (
            <a class="button primary" href={authUrl} target="_blank" rel="noopener">
              Open {provider.label}
            </a>
          ) : (
            <button class="primary" disabled>
              Open {provider.label}
            </button>
          )}{" "}
          and sign in, then press <b>{provider.kind === "gdrive" ? "Continue" : "Accept"}</b>. {provider.label} then shows a code: copy it.
        </li>
        <li>
          <label>
            Come back here and paste the code
            <input value={code} onInput={(e) => setCode((e.target as HTMLInputElement).value.trim())} autoComplete="off" />
          </label>
          <button class="primary" disabled={!code || busy} onClick={() => void finish(code)}>
            {busy ? "Connecting…" : "Finish connecting"}
          </button>
        </li>
      </ol>
      <p class="small muted">
        {provider.kind === "gdrive"
          ? "The app can only see the files it makes itself, in one folder of your Google Drive."
          : "The app can only see its own folder in your OneDrive, Apps / Stout Notes."}
      </p>
      {error && <p class="status error">{error}</p>}
    </>
  );
}

/** Locks this device's Dropbox and Readwise sign-ins with a password, for opening the app on other browsers. */
function PasswordSignIn({ lib }: { lib: Library }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string>();
  const problem = password ? passwordProblem(password) : "";

  const create = async () => {
    setError(undefined);
    const creds = dropboxCredentials();
    if (!creds) return setError("Connect Dropbox on this device first.");
    if (problem) return setError(problem);
    if (password !== again) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const vault = await lockVault({ dropbox: creds, readwise: readwiseToken() || undefined }, password);
      await lib.store.write(VAULT_FILE, JSON.stringify(vault, null, 2) + "\n");
      setDone(true);
      setPassword("");
      setAgain("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <p>
        Choose one password that opens Stout Notes on any browser, even a public computer, without signing in to Dropbox or Readwise there.
        Your sign-ins are locked with this password before they leave this device, so pick a long one: a phrase of four or more words works well.
      </p>
      <div class="field-grid flat">
        <label>
          New password
          <input type="password" autocomplete="new-password" value={password} onInput={(e) => setPassword((e.target as HTMLInputElement).value)} />
        </label>
        <label>
          Type it again
          <input type="password" autocomplete="new-password" value={again} onInput={(e) => setAgain((e.target as HTMLInputElement).value)} />
        </label>
      </div>
      {problem && <p class="status">{problem}</p>}
      <button class="primary" disabled={busy || !password || !again} onClick={() => void create()}>
        {busy ? "Locking…" : "Create password sign-in"}
      </button>
      {error && <p class="status error">{error}</p>}
      {done && (
        <p class="banner">
          Done. Your locked sign-in is saved in Dropbox as “{VAULT_FILE}”. Tell Claude it's ready, and it will add it to the website.
          After that, any browser opens Stout Notes with your password.
        </p>
      )}
    </>
  );
}
