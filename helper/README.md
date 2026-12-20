# Sign-in helper: Google Drive, OneDrive and accounts

Google and Microsoft only let a website stay signed in for good when a secret goes along
with each sign-in request, and a secret can't be kept inside a public web page. `worker.js`
is a tiny Cloudflare Worker that holds the two secrets and adds them. It never sees anyone's
files and keeps nothing.

Until all three parts below exist and their public IDs are in `app/src/edition.ts`, the app
simply doesn't offer Google Drive or OneDrive.

## 1. The helper (Cloudflare)

1. Sign up for a free account at <https://dash.cloudflare.com/sign-up>.
2. Go to **Workers & Pages → Create → Create Worker** (start from "Hello World"), name it
   `stout-notes-signin`, and press **Deploy**.
3. Press **Edit code**, replace everything with the contents of `worker.js`, and press **Deploy**.
4. Note the address, like `https://stout-notes-signin.<your-name>.workers.dev`.
5. For accounts: **Storage & Databases → Workers KV → Create**, name it `stout-notes-accounts`.
   Then open the worker → **Settings → Bindings → Add → KV namespace**, variable name
   `ACCOUNTS`, pick `stout-notes-accounts`, and **Deploy**.

The helper also keeps accounts for the shared copy (`app/src/account.ts`): for each email, a
fingerprint of a key made from the person's password, and their cloud sign-in locked in their
own browser with a second key from that password. The helper never sees a password and can't
unlock anyone's sign-in. A forgotten password can't be reset; the sermons stay safe in the
person's own cloud service, and they can sign up again with another email.

## 2. Google

1. At <https://console.cloud.google.com/projectcreate>, create a project named `Stout Notes`.
2. **APIs & Services → Library**: find **Google Drive API** and press **Enable**.
3. **Google Auth Platform → Branding**: app name `Stout Notes`, your email as support and
   developer contact. **Audience**: External, then **Publish app** (otherwise sign-ins stop
   after 7 days). **Data access → Add or remove scopes**: tick `.../auth/drive.file`.
4. **Clients → Create client**: type **Web application**. Under **Authorized redirect URIs**
   add `https://stoutnotes.biz/signed-in.html` and `https://stoutnotes.biz/start/signed-in.html`.
5. Copy the **Client ID** and **Client secret**.

## 3. Microsoft

1. At <https://entra.microsoft.com> (sign in with a Microsoft account), go to
   **Applications → App registrations → New registration**.
2. Name `Stout Notes`; account types: **Accounts in any organizational directory and personal
   Microsoft accounts**; redirect URI: platform **Web**, `https://stoutnotes.biz/start/signed-in.html`.
   Register, then under **Authentication** add `https://stoutnotes.biz/signed-in.html` too.
3. **API permissions → Add a permission → Microsoft Graph → Delegated**: tick
   `Files.ReadWrite.AppFolder` and `offline_access`.
4. **Certificates & secrets → New client secret** (24 months). Copy its **Value** right away.
   Put a reminder in your calendar to make a new one before it runs out.
5. From **Overview**, copy the **Application (client) ID**.

## 4. Put it together

1. In Cloudflare, open the worker → **Settings → Variables and Secrets** and add, each as a
   **Secret**: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`,
   `MICROSOFT_CLIENT_SECRET`. Press **Deploy**.
2. Put the two client IDs and the helper's address into `app/src/edition.ts`
   (`GOOGLE_CLIENT_ID`, `MICROSOFT_CLIENT_ID`, `SIGNIN_HELPER_URL`). The IDs aren't secret.
   The two secrets stay in Cloudflare only.
