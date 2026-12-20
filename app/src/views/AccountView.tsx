import { useState } from "preact/hooks";
import { seasonIcon } from "../season";
import { APP_NAME } from "../edition";
import { emailProblem, passwordProblem, signIn, signUp } from "../account";

/**
 * The front door of the shared copy: sign in, create an account, or look around with sample sermons.
 * After signing up, the person connects their cloud service in Settings.
 */
export function AccountView({ onSignedIn, onSignedUp, onSkip, start = "signin" }: { onSignedIn: () => void; onSignedUp: () => void; onSkip?: () => void; start?: "signin" | "signup" }) {
  const [mode, setMode] = useState<"signin" | "signup">(start);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const signup = mode === "signup";
  const problem = signup && password ? passwordProblem(password) : "";

  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setError(undefined);
    const bad = emailProblem(email) || (signup ? passwordProblem(password) || (password !== again ? "The two passwords don't match." : "") : password ? "" : "Enter your password.");
    if (bad) return setError(bad);
    setBusy(true);
    try {
      if (signup) {
        await signUp(email, password, shared);
        onSignedUp();
      } else {
        await signIn(email, password, shared);
        onSignedIn();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div class="unlock">
      <form class="unlock-card" onSubmit={submit}>
        <img src={seasonIcon()} alt="" width={72} height={72} />
        <h1>{APP_NAME}</h1>
        <p class="muted">{signup ? "Create your account. Your sermons stay in your own cloud storage, and your password opens them on any device." : "Sign in to open your sermons."}</p>
        <input type="email" autocomplete="username" placeholder="Email" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} autoFocus />
        <input
          type="password"
          autocomplete={signup ? "new-password" : "current-password"}
          placeholder="Password"
          value={password}
          onInput={(e) => setPassword((e.target as HTMLInputElement).value)}
        />
        {signup && (
          <input type="password" autocomplete="new-password" placeholder="Type the password again" value={again} onInput={(e) => setAgain((e.target as HTMLInputElement).value)} />
        )}
        {problem && <p class="status">{problem}</p>}
        {signup && <p class="small muted">Write your password down somewhere safe. It locks your sign-in so that only you can open it, which also means it can't be reset.</p>}
        <label class="check">
          <input type="checkbox" checked={shared} onChange={(e) => setShared((e.target as HTMLInputElement).checked)} />
          <span>
            <b>This is a public or shared computer.</b> Forget everything when I close this window.
          </span>
        </label>
        <button class="primary" type="submit" disabled={busy}>
          {busy ? (signup ? "Creating…" : "Signing in…") : signup ? "Create account" : "Sign in"}
        </button>
        {error && <p class="status error">{error}</p>}
        <button type="button" class="link small" onClick={() => (setMode(signup ? "signin" : "signup"), setError(undefined))}>
          {signup ? "Already have an account? Sign in" : "New here? Create an account"}
        </button>
        {onSkip && (
          <button type="button" class="link small" onClick={onSkip}>
            Just look around with sample sermons
          </button>
        )}
      </form>
    </div>
  );
}
