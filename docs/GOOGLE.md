# Google sign-in

Google sign-in is optional. Username/password accounts work without any Google settings. Use a **Web application** client, and keep its client secret on the backend.

1. In [Google Cloud Console](https://console.cloud.google.com/auth/clients), select or create your project. Configure Google Auth Platform branding and audience. Add test users if you are using a test audience.
2. Create an OAuth client of type **Web application**. Add the exact redirect URI for the browser address you use. The browser always returns to the frontend's same-origin API proxy.

| Setup | Authorized redirect URI |
| --- | --- |
| Docker Compose | `http://localhost:3000/api/auth/google/callback` |
| Vite development | `http://localhost:5173/api/auth/google/callback` |

3. For Docker, copy `.env.example` to `.env` in the project root. Fill in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` and set `GOOGLE_REDIRECT_URL` to the registered URI. Run `docker compose up --build` from that directory.
4. For a native Go server, put the same three settings in the environment of the process that runs `go run .`. Use the Vite redirect URI. Go does not read a Compose .env file automatically.
5. Open the exact origin you registered, then select **Continue with Google**. If you used `localhost`, keep using it throughout sign-in. The loopback IP is a different origin. Check that `/api/auth/google/config` returns an enabled flag at the chosen origin.

Google sign-in uses the authorization code flow with PKCE. A short-lived cookie and a one-use server entry bind the browser to its OAuth request. The backend verifies the account through Google's UserInfo endpoint and uses the stable subject as the account identifier. The app only requests OpenID and email identity scopes. It does not request Drive access or persist access tokens.

## Link an existing workspace

If you already have a password account, sign in with your username first. Open your avatar menu, choose **Account & Security**, then **Connect Google**. Select your Google account, verify the address shown and confirm with your current SyncSpace password within five minutes. The confirmation is tied to this specific session. It will not transfer ownership from another workspace.

If you instead use **Continue with Google** on the login page, an unlinked Google identity creates a new workspace with a username beginning with `sky_`. No accounts are merged by email. Two existing workspaces remain separate. A linked identity signs in to its existing account.

**Google-only accounts** can use **Verify with Google** to add a username/password sign-in. Choose the same Google identity and set your new password. To disconnect Google later, select **Disconnect Google** and confirm with the password. A sign-in change ends other sessions and renews the session on the current browser. The Google account itself is unaffected.

A verified Google email is stored with the linked identity. The initial contact email of a newly created Google workspace is populated from Google. Profile edits never change which Google identity signs in.

For a hosted deployment, register your exact HTTPS callback, keep the proxy's Host header intact, add the exact origin to `APP_ORIGINS`, and set `SECURE_COOKIE=true`. Keep credentials out of source control, screenshots, chat and all frontend environment variables. Update Compose environment settings as needed. The example Compose setup binds only to the local computer.

## Verification

`go test ./...` in the backend tests the OAuth redirect, PKCE, cookie and state binding, denial, replay protection, and verified versus unverified identities using a local mock HTTP provider. To verify the live setup, sign in with a test user, create a file, sign out and sign in again. Confirm that the username and file are unchanged. Cancel a consent screen and confirm you can still sign in with a password.
