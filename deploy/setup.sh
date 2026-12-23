#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
domain=${1:-}
if [[ ! "$domain" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}$ || ${#domain} -gt 253 ]]; then
  echo "Supply your public hostname in lowercase, for example bash setup.sh app.example.com" >&2
  exit 1
fi
if [[ -e .env || -L .env ]]; then
  echo "Keeping existing deploy/.env. Edit it directly to change the domain or Google settings." >&2
  exit 1
fi
chmod 644 mongo-init.js Caddyfile nginx.conf
umask 077
admin_password=$(openssl rand -hex 32)
app_password=$(openssl rand -hex 32)
set -C
cat > .env <<SETTINGS
DOMAIN=$domain
MONGO_ROOT_PASSWORD=$admin_password
MONGO_APP_PASSWORD=$app_password
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
SMTP_ADDR=
SMTP_FROM=
SMTP_USER=
SMTP_PASSWORD=
SETTINGS
echo "Created deploy/.env. Keep a secure backup. Run docker compose up -d --build in this directory."
