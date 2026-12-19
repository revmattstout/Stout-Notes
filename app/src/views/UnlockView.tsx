import { seasonIcon } from "../season";
import { useState } from "preact/hooks";
import { setSessionOnly } from "../prefs";
import { setReadwiseToken } from "../readwise";
import { signInWithDropboxCredentials } from "../storage/dropbox";
import { unlockVault, type Vault } from "../vault";

/** Opens the library on any browser with the Stout Notes password, instead of signing in to Dropbox and Readwise. */
export function UnlockView({ vault, onUnlocked, onSkip }: { vault: Vault; onUnlocked: () => void; onSkip: () => void }) {
  const [password, setPassword] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const unlock = async (e: Event) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const secrets = await unlockVault(vault, password);
      setSessionOnly(shared);
      signInWithDropboxCredentials(secrets.dropbox);
      if (secrets.readwise) setReadwiseToken(secrets.readwise);
      onUnlocked();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div class="unlock">
      <form class="unlock-card" onSubmit={unlock}>
        <img src={seasonIcon()} alt="" width={72} height={72} />
        <h1>Stout Notes</h1>
        <p class="muted">Enter your password to open your sermons.</p>
        <input
          type="password"
          autocomplete="current-password"
          placeholder="Password"
          value={password}
          onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
          autoFocus
        />
        <label class="check">
          <input type="checkbox" checked={shared} onChange={(e) => setShared((e.target as HTMLInputElement).checked)} />
          <span>
            <b>This is a public or shared computer.</b> Forget everything when I close this window.
          </span>
        </label>
        <button class="primary" type="submit" disabled={busy || !password}>
          {busy ? "Unlocking…" : "Unlock"}
        </button>
        {error && <p class="status error">{error}</p>}
        <button type="button" class="link small" onClick={onSkip}>
          Use the sample library instead
        </button>
      </form>
    </div>
  );
}
