# Run and deploy SyncSpace

This package includes the React frontend, Go server, Node.js collaboration worker and Docker configuration. Use the files in this download. The original GitHub repository may have an earlier version.

**Using Cloudflare Workers and Render?** Follow the [SyncSpace sign-in and deployment guide](docs/WORKERS.md) to connect the frontend, API and live editing.

## 1. Run it on your computer

1. Install and start [Docker Desktop](https://docs.docker.com/desktop/) on Windows or macOS. On Linux, use [Docker Engine](https://docs.docker.com/engine/install/) with the Compose plugin. Use Linux containers.
2. Extract the ZIP. In VS Code, choose **File → Open Folder** and open the **SyncSpace** folder containing `docker-compose.yml`, `backend`, `frontend` and `deploy`.
3. Choose **Terminal → New Terminal** and run these commands. The first build downloads dependencies.

```sh
docker compose version
docker compose up -d --build
docker compose ps
```

4. When MongoDB is healthy and the backend and frontend are running, open [http://localhost:3000](http://localhost:3000). Choose **New here? Create an account**. Use a username of 3–32 characters and a password of 8–72 bytes. You can leave Google sign-in unconfigured.
5. Create a document and type a line. Wait for **Saved**, refresh and confirm your line remains. Try a presentation and a spreadsheet. For a live collaboration test, use a second account in a private browser window and invite its username through **Share**.
6. Open your avatar and choose **Appearance**. Select a preset or choose **Create theme**. Switch to **System** to follow the device’s light or dark setting. Wait for **Saved to account** before closing the tab.
7. Choose **Editor Preferences**. Set a default zoom and paper size, then open a document. The footer also lets you adjust preferences without leaving the file.
8. The other settings pages cover Notifications, Privacy & Sharing, Storage, Accessibility and Help & About. For optional email setup, see [Notifications and comments](README.md#notifications-and-comments).

**Check the server** by opening [http://localhost:3000/api/health](http://localhost:3000/api/health). Expect `"ok"`. If startup fails, use `docker compose logs --tail=80 backend frontend mongo`. On Windows, if Docker reports it cannot connect to the daemon, start Docker Desktop and wait for the engine to finish starting.

**Stop** with `docker compose down`. **Restart** with `docker compose up -d`. The data is stored in a named volume. Keep the same folder name and avoid `down -v`, which deletes volumes. After code changes, rebuild with `docker compose up -d --build`.

For a native setup with Node, Go and MongoDB, see [Run without Docker](README.md#run-without-docker).

Test the production sign-in page using the [Lighthouse and accessibility guide](docs/LIGHTHOUSE.md).

## 2. Put it online for other people

These steps use a single Linux virtual private server (VPS) and a domain. Hosting and a domain may cost money. The server runs its own MongoDB with a fresh, persistent volume. Local accounts and documents stay on your computer.

### Prepare the server

- Choose an Ubuntu server with a public IP, Docker Engine, a current Docker Compose v2 plugin, Bash, OpenSSL and unzip. A Docker preinstalled server image is convenient. Start with 2 CPU cores, 4 GB RAM and 25 GB of disk for a small demo. MongoDB 7 requires AVX on x86-64.
- Use a login that can run Docker commands. If Docker is missing, follow [Docker's Ubuntu installation guide](https://docs.docker.com/engine/install/ubuntu/). If needed, install the other utilities with `sudo apt-get update && sudo apt-get install -y unzip openssl`.
- In your domain provider's DNS settings, point an **A record** for a hostname such as `sync.example.com` to your server's public IPv4 address. Use DNS-only mode initially. Only add an AAAA record if IPv6 also reaches this server.
- Allow incoming TCP ports **80 and 443** to the server. Restrict SSH to trusted IPs where practical. Keep database port 27017 and backend port 8080 private. Caddy needs ports 80 and 443 free.

### Upload the ZIP

On **your computer**, open a terminal in the folder containing the downloaded ZIP. Replace `USER` and `SERVER_IP` with your actual SSH login and server address. Use the original ZIP so local passwords stay on your computer.

```sh
scp SyncSpace.zip USER@SERVER_IP:~/
ssh USER@SERVER_IP
```

### Start the public version

On **the server**, run the following for a new installation. Replace `sync.example.com` with your real hostname, in lowercase, with no https prefix, port or trailing slash.

```sh
docker compose version
mkdir -p ~/syncspace-release
unzip ~/SyncSpace.zip -d ~/syncspace-release
cd ~/syncspace-release/SyncSpace/deploy
bash setup.sh sync.example.com
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

The `deploy` directory selects the public configuration. The parent folder selects the local one. The setup script creates a private `deploy/.env` with two unique MongoDB passwords. Keep a secure backup. MongoDB creates its users only when the volume is new. Regenerating passwords later will prevent the app from using its existing database.

Caddy requests and renews HTTPS certificates. Wait for DNS and the first certificate, then open your real URL in a browser. Verify the API by replacing the example hostname below.

```sh
curl -fsS https://sync.example.com/api/health
```

Expect `"ok"`. Create an account at the HTTPS address and test saving and reloading. Copy new sharing links from the deployed site. A localhost link only works on the device running the local app. Invited editors need accounts. A file owner can also enable a revocable **Anyone with the link can view** link for signed-out readers.

### Optional Google sign-in

In [Google Cloud](https://console.cloud.google.com/auth/clients), create an OAuth client of type **Web application**. Add the exact callback addresses for the environments you use.

- Local Docker uses `http://localhost:3000/api/auth/google/callback`.
- A public server uses `https://sync.example.com/api/auth/google/callback` with your hostname.

On the VPS, open `nano .env` in the **deploy** directory. Fill in the two Google values already there. The callback URL comes from DOMAIN automatically. For local Docker, copy `.env.example` to `.env` in the **project root** and enter the Google credentials there. Keep both files private. Never commit or paste secrets into chat.

After changing settings, run `docker compose up -d` from the same directory. Visit `/api/auth/google/config` on that origin and check for `"enabled":true`. See [Google setup](docs/GOOGLE.md) for consent screen and test user settings. To connect Google to an existing workspace, sign in with your password first and choose **Account & Security → Connect Google** from your avatar menu. Using a new Google identity on the login page creates a separate workspace.

## 3. Keep the server running

From `~/syncspace-release/SyncSpace/deploy` on the VPS, use the following commands to check status and read the latest logs.

```sh
docker compose ps
docker compose logs --tail=80 caddy frontend backend mongo
```

| Symptom | What to check |
| --- | --- |
| Page opens but logging in returns 403 | The site address must match the HTTPS hostname in `deploy/.env`. Reapply changes with `docker compose up -d`. |
| HTTPS certificate error | Verify DNS, port 80 and 443 access, and Caddy logs. Check for a stale AAAA record. |
| API shows 502 or the editor stays disconnected | Check MongoDB health and backend logs. Any proxy in front of Caddy must pass WebSocket upgrades to `/api/ws`. |
| Google shows redirect_uri_mismatch | Match the exact browser scheme, host, port and callback path in Google Cloud. |
| Files appear missing after deployment | Local and public Compose projects use separate databases. Sign in using the same identity and check which server you are using. |

**Backups.** Keep an encrypted off-server copy of the database and the server environment file. A named volume survives container replacement, but a lost server can take the volume with it. From the server's `deploy` directory, create a private database dump during a quiet period.

```sh
umask 077
docker compose exec -T mongo sh -c 'mongodump --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db syncspace --archive --gzip' > "$HOME/syncspace-$(date +%F-%H%M%S).archive.gz"
```

Check the exit status and test restores in an isolated environment. For updates, back up first, preserve `deploy/.env`, replace the source with your updated files and run `docker compose up -d --build` from the server's `deploy` directory. Keep the Compose project name unchanged.

**Deployment scope.** This configuration is for a small single-server demo. Anyone reaching the site can create an account. The proxy limits sign-in and registration requests. Restrict access at the network level for a private demo. Review registration, security, monitoring and backups before storing sensitive data. Keep one backend instance. Restarting it ends active sessions, and users must sign in again.
