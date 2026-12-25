# Standalone OpenWA Gateway Service (`rmyndharis/OpenWA`)

This service runs **independently** from the main BBCC Skill Hub Node.js app.

## 1. Setup on VPS / Docker
```bash
cd openwa-service
cp .env.example .env
# Edit .env with strong random keys for OPENWA_ADMIN_API_KEY / OPERATOR / VIEWER
docker compose up -d
```

## 2. Reverse Proxy / Subdomain
Point a subdomain (e.g., `wa.yourdomain.com`) to your VPS and enable HTTPS using `Caddyfile` (or Nginx proxy to `127.0.0.1:2785`).

## 3. Connect BBCC Main App Backend
Set these environment variables on your **main BBCC server** (Render / VPS):
- `OPENWA_BASE_URL=https://wa.yourdomain.com`
- `OPENWA_DASHBOARD_URL=https://wa.yourdomain.com` (optional if same as `OPENWA_BASE_URL`)
- `OPENWA_API_KEY=<your OPENWA_OPERATOR_API_KEY or OPENWA_ADMIN_API_KEY>`
- `OPENWA_SESSION_ID=default` (matches the session name created in OpenWA)

## 4. QR Scan
1. Open **Admin / Director Dashboard** -> click **OpenWA Gateway** (opens in a new tab).
2. Sign in to OpenWA Dashboard with your Admin API key.
3. Create/open session (`default`) and scan the QR code from WhatsApp -> Linked Devices.
