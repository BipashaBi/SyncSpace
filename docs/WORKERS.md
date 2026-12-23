# Get SyncSpace sign-in working

Your Cloudflare address can keep serving the website. The Worker forwards API requests and live editing connections to the Go server on Render. The server stores accounts and documents in MongoDB. Pushing to GitHub alone only updates services with automatic deployment enabled.

## 1. Find your backend

Sign in to the [Render dashboard](https://dashboard.render.com/). Check your workspaces for a **Web Service** connected to **BipashaBi/SyncSpace**. Open it and note the public HTTPS address, runtime and branch. Keep the Environment tab private.

- **Found it?** Confirm the repository and check the latest deploy under **Events**. Back up the database before updating. Keep the existing connection settings. A previous version may have used a different data format. This patch has no migration or delete step.
- **No service?** Follow the Docker instructions in step 3 after updating GitHub. Review the plan and price before creating any resources.

Use only a service you control. Never send a password, database URL, token or client secret in chat. Do not reuse an old server address from the repository without verifying it in the dashboard.

## 2. Apply the patch on Windows

Save **SyncSpace-API-Fix.patch** in **D:\Downloads**. The patch is for GitHub main at commit `21ed90c`. If you already merged this fix, skip to step 3.

Open **Command Prompt** and run these lines one at a time. Stop on any error.

```bat
cd /d D:\Downloads\SyncSpace-Update\SyncSpace
git status --short
```

If files are listed, save your current work separately first. With a clean working tree, run the following commands.

```bat
git switch main
git pull --ff-only origin main
git switch -c fix-syncspace-api
git apply --check "D:\Downloads\SyncSpace-API-Fix.patch"
```

An empty result from the last command means the patch fits. If the branch already exists, use `git switch fix-syncspace-api` and check `git status` before applying anything again.

```bat
git apply --index "D:\Downloads\SyncSpace-API-Fix.patch"
git diff --cached --stat
```

Review the files. The patch changes the Worker, sign-in page, Go proxy checks, tests and instructions. It removes the obsolete `frontend/wrangler.toml` and keeps `frontend/wrangler.jsonc`.

```bat
git commit -m "Connect SyncSpace sign-in and live editing to the Go backend"
git push -u origin fix-syncspace-api
```

[Open the pull request on GitHub](https://github.com/BipashaBi/SyncSpace/compare/main...fix-syncspace-api?expand=1). Check that the base is **main**, create the pull request, review and merge it. If Cloudflare automatically deploys on merge, sign-in will show a setup message until step 4.

## 3. Get the server running on Render

Use branch **main**, root directory **backend**, one instance and health check path **/api/health**. Choose the instructions matching your service.

- **Docker, recommended for a new service.** Choose **New → Web Service**, connect the repository and choose **Docker**. With the root directory set to `backend`, use Dockerfile path `./Dockerfile` and build context `.`. Leave the start command empty. The included Dockerfile supplies Go, Node.js and the collaboration libraries.
- **Existing Go service.** Set Build Command to `npm ci --omit=dev --ignore-scripts && go build -o server .` and Start Command to `./server`. The server needs Go 1.22.3 or newer to build and Node.js 22 available at runtime. If the logs show a missing npm or node command, use the Docker option. Keep the old service until you verify the replacement.

In **Environment**, set these values on Render. Keep the connection string private.

| Name | Value |
| --- | --- |
| `APP_ORIGINS` | `https://syncspace.bipashab497.workers.dev` with no trailing slash |
| `SECURE_COOKIE` | `true` |
| `MONGO_URI` | Your private MongoDB Atlas driver connection string |
| `MONGO_DB` | Your existing database name, or `syncspace` for a new deployment |

For a new database, create a cluster in [MongoDB Atlas](https://cloud.mongodb.com/), create a database user with read/write access to the SyncSpace database, and use **Connect → Drivers**. Allow the Render service's outbound IP ranges in Atlas Network Access. A new database starts empty.

Save and deploy the latest commit. After Render says **Live**, open the service's own HTTPS address with `/api/health` appended. It must return **"ok"**. If you get a 404, check the deployed commit, root directory and service address. If startup fails, check **Logs** for database or Node.js errors. Fix this before continuing.

## 4. Connect the existing Cloudflare Worker

Use Node.js 22.19 or newer on Windows. In CMD, update your local main branch after the merge.

```bat
cd /d D:\Downloads\SyncSpace-Update\SyncSpace
git switch main
git pull --ff-only origin main
cd frontend
npm ci
npx wrangler login
npx wrangler whoami
```

Confirm the account owns the existing **syncspace** Worker at **syncspace.bipashab497.workers.dev**. Stop if the account or Worker name is wrong. Run the following command.

```bat
npx wrangler secret put BACKEND_ORIGIN
```

At the prompt, paste just the **verified Render HTTPS address**. Omit the trailing slash and `/api/health`. Keep the database string on Render. If prompted to create a new Worker, cancel and check the account.

The next command publishes to the existing site. If Cloudflare already deployed this exact Worker from GitHub with `frontend` as its root directory, you can proceed straight to verification after setting the secret.

```bat
npm run deploy
```

## 5. Check the live site

```bat
curl.exe -i https://syncspace.bipashab497.workers.dev/api/health
curl.exe -i https://syncspace.bipashab497.workers.dev/api/session
```

Look for HTTP 200 and **application/json** on both. Health should say `"ok"`. A signed-out session includes `"username":""` and a boolean `google` field. Open [SyncSpace](https://syncspace.bipashab497.workers.dev/) in a private window. Create a test account, sign out, sign back in and refresh a saved document. A sleeping service can take a minute to start.

- **HTML at /api/session** means the old static deployment is still active. Check the Cloudflare deployment and make sure the build uses `frontend/wrangler.jsonc`.
- **503, API not configured** means the Worker needs a valid `BACKEND_ORIGIN` runtime secret.
- **502** means the Worker could not get a valid response. Check the Render health URL and logs. A **429** means the service is busy. Wait before retrying.
- **403** on registration means you should check `APP_ORIGINS` and any proxy secret. The origin must match the address in the browser, including HTTPS.

## Optional security and Google sign-in

For a public demo, restrict direct access to the backend. Generate a long random secret in a password manager. In the frontend directory run `npx wrangler secret put PROXY_SECRET` and enter it privately. Set the same `PROXY_SECRET` on Render and redeploy the server. Only the health check remains open to direct requests. Set rate limits for registration and login in your hosting configuration. Restarting the single backend ends active sessions.

For Google sign-in through Cloudflare, complete the shared secret setup above. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REDIRECT_URL` on Render. Set the exact same redirect URL in your [Google web client](https://console.cloud.google.com/auth/clients).

```text
https://syncspace.bipashab497.workers.dev/api/auth/google/callback
```

Redeploy and check [Google sign-in status](https://syncspace.bipashab497.workers.dev/api/auth/google/config) for `"enabled":true`. For an existing account, sign in with your password first and connect Google under **Account & Security**.
