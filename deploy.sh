#!/bin/bash
set -euo pipefail

# ============================================
# Phenomenon Films — first-time setup of a fresh VPS
# Ubuntu 22.04 or newer, run as root. Safe to re-run.
#
# Usage (from your computer):
#   ssh root@SERVER_IP 'bash -s -- phenomenonfilms.art' < deploy.sh
# Optional: BRANCH=some-branch (default: main)
#   ssh root@SERVER_IP 'BRANCH=main bash -s -- phenomenonfilms.art' < deploy.sh
# ============================================

DOMAIN="${1:-phenomenonfilms.art}"
BRANCH="${BRANCH:-main}"
APP_DIR="/opt/armenak-films"
REPO_URL="https://github.com/Ujine-Kim/Films.git"

echo "=== Installing packages ==="
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y docker.io docker-compose-v2 nginx certbot python3-certbot-nginx git curl ufw dnsutils

echo "=== Swap ==="
# Small VPS (1 GB RAM): building the image (npm ci + tsc) can run out of memory without swap.
if [ -z "$(swapon --show --noheadings)" ] && [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo "Added 2 GB swap"
else
  swapon /swapfile 2>/dev/null || true
  echo "Swap already set up"
fi

echo "=== Docker: registry mirror ==="
# Docker Hub limits pulls from some regions (incl. Russia). mirror.gcr.io serves
# the official images (node, postgres) the site needs. Existing config is kept.
if [ ! -f /etc/docker/daemon.json ]; then
  cat > /etc/docker/daemon.json << 'EOF'
{
  "registry-mirrors": ["https://mirror.gcr.io"]
}
EOF
  echo "Added registry mirror"
else
  echo "/etc/docker/daemon.json exists — left as is"
fi
systemctl enable docker
systemctl restart docker

echo "=== Firewall: SSH, HTTP, HTTPS only ==="
# Allow the port this SSH session came in on (not always 22), so we can't lock ourselves out.
SSH_PORT="$(echo "${SSH_CONNECTION:-}" | awk '{print $4}')"
ufw allow "${SSH_PORT:-22}/tcp"
ufw allow OpenSSH
ufw allow 'Nginx Full'
ufw --force enable

echo "=== Code ($BRANCH) ==="
if [ -d "$APP_DIR/.git" ]; then
  cd "$APP_DIR"
  git fetch -q origin
  git checkout -q "$BRANCH"
  git reset --hard -q "origin/$BRANCH"
else
  git clone -q --branch "$BRANCH" "$REPO_URL" "$APP_DIR"
  cd "$APP_DIR"
fi

echo "=== .env ==="
if [ ! -f .env ]; then
  cat > .env << EOF
DB_PASSWORD=$(openssl rand -hex 16)
JWT_SECRET=$(openssl rand -hex 32)
SMTP_USER=info@$DOMAIN
SMTP_PASS=
RESEND_API_KEY=
PUBLIC_URL=https://$DOMAIN
YOOKASSA_SHOP_ID=
YOOKASSA_SECRET_KEY=
YOOKASSA_RECEIPTS=false
YOOKASSA_VAT_CODE=1
EOF
  chmod 600 .env
  echo "Created .env with random DB_PASSWORD and JWT_SECRET"
else
  echo ".env already exists — left as is"
fi

mkdir -p videos

echo "=== Starting the site ==="
if [ -f scripts/release.sh ]; then
  bash scripts/release.sh "$(git rev-parse HEAD)"
else
  docker compose up -d --build
fi

echo "=== Nginx ==="
sed "s/YOUR_DOMAIN.com/$DOMAIN/g" nginx.conf > /etc/nginx/sites-available/armenak-films
ln -sf /etc/nginx/sites-available/armenak-films /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

echo "=== HTTPS ==="
SERVER_IP="$(curl -fsS -4 https://ifconfig.me || true)"
DNS_IP="$(dig +short A "$DOMAIN" | tail -1)"
if [ -n "$SERVER_IP" ] && [ "$DNS_IP" = "$SERVER_IP" ]; then
  certbot --nginx -d "$DOMAIN" -d "www.$DOMAIN" --redirect \
    --non-interactive --agree-tos --register-unsafely-without-email \
    || echo "certbot failed — run it again later: certbot --nginx -d $DOMAIN -d www.$DOMAIN --redirect"
else
  echo "DNS for $DOMAIN points to '${DNS_IP:-nothing}', this server is '${SERVER_IP:-unknown}'."
  echo "Point the A records of $DOMAIN and www.$DOMAIN here, wait for DNS, then run:"
  echo "  certbot --nginx -d $DOMAIN -d www.$DOMAIN --redirect"
fi

echo ""
echo "============================================"
echo "  Setup complete: http://$DOMAIN"
echo "============================================"
echo "Next:"
echo "  1. Upload films to $APP_DIR/videos/ (names as in src/data/films.ts)"
echo "  2. Fill SMTP_PASS (Yandex app password) and YOOKASSA_* in $APP_DIR/.env"
echo "  3. Apply .env changes: cd $APP_DIR && bash scripts/release.sh \$(git rev-parse HEAD)"
