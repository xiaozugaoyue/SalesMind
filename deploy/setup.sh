#!/bin/bash
# ============================================================
# SalesMind One-Click Deployment Script for Ubuntu 22.04
# Usage: sudo bash setup.sh
# ============================================================
set -e

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log()  { echo -e "${GREEN}[✓]${NC} $1"; }
warn() { echo -e "${YELLOW}[!]${NC} $1"; }
err()  { echo -e "${RED}[✗]${NC} $1"; exit 1; }

# ── Verify root ──
if [ "$EUID" -ne 0 ]; then err "Please run as root: sudo bash setup.sh"; fi

APP_DIR="/opt/salesmind"
APP_USER="salesmind"
DOMAIN="${1:-}"

echo "============================================"
echo "  SalesMind CRM Deployment"
echo "  Target: $APP_DIR"
echo "============================================"
echo ""

# ── Step 1: System dependencies ──
log "Installing system packages..."
apt update -qq
apt install -y -qq python3.12 python3.12-venv python3-pip python3.12-dev \
    nginx certbot python3-certbot-nginx \
    build-essential libssl-dev libffi-dev \
    libgl1-mesa-glx libglib2.0-0 libsm6 libxext6 libxrender-dev \
    libgomp1 libjpeg-dev libpng-dev libtiff-dev \
    curl unzip git

# Create app user if not exists
if ! id "$APP_USER" &>/dev/null; then
    useradd -m -s /bin/bash "$APP_USER"
    log "Created user: $APP_USER"
fi

# ── Step 2: Directory structure ──
log "Creating directory structure..."
mkdir -p "$APP_DIR"/{backend,static,logs,backups}
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

# ── Step 3: Python virtual environment ──
log "Setting up Python virtual environment..."
if [ ! -d "$APP_DIR/venv" ]; then
    python3.12 -m venv "$APP_DIR/venv"
fi
source "$APP_DIR/venv/bin/activate"

log "Installing Python dependencies (this may take 5-10 minutes)..."
pip install --upgrade pip -q
pip install fastapi uvicorn[standard] pydantic python-dotenv httpx -q
log "  Core packages installed"

warn "Installing PaddleOCR (large, ~500MB)..."
pip install paddlepaddle -q
pip install paddleocr -q
log "  PaddleOCR installed"

warn "Installing Playwright + Chromium..."
pip install playwright Pillow numpy -q
playwright install chromium
playwright install-deps
log "  Playwright installed"

# ── Step 4: Verify project files exist ──
if [ ! -f "$APP_DIR/backend/main.py" ]; then
    warn "backend/main.py not found at $APP_DIR"
    warn "Please copy your project files to $APP_DIR/backend/ first"
    warn "Example: rsync -avz ./backend/ user@server:/opt/salesmind/backend/"
fi

# ── Step 5: systemd service ──
log "Installing systemd service..."
if [ -f "$APP_DIR/deploy/salesmind.service" ]; then
    cp "$APP_DIR/deploy/salesmind.service" /etc/systemd/system/salesmind.service
else
    # Create from embedded template
    cat > /etc/systemd/system/salesmind.service << 'SVC'
[Unit]
Description=SalesMind CRM Backend
After=network.target

[Service]
Type=exec
User=salesmind
Group=salesmind
WorkingDirectory=/opt/salesmind
Environment=PATH=/opt/salesmind/venv/bin:/usr/local/bin:/usr/bin:/bin
Environment=PYTHONUNBUFFERED=1
ExecStart=/opt/salesmind/venv/bin/uvicorn backend.main:app \
    --host 127.0.0.1 --port 8000 --workers 4 --log-level info
Restart=always
RestartSec=5
StandardOutput=append:/opt/salesmind/logs/uvicorn.log
StandardError=append:/opt/salesmind/logs/uvicorn-error.log
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/opt/salesmind

[Install]
WantedBy=multi-user.target
SVC
fi
systemctl daemon-reload
systemctl enable salesmind

# ── Step 6: Nginx ──
log "Configuring Nginx..."
if [ -f "$APP_DIR/deploy/nginx.conf" ]; then
    cp "$APP_DIR/deploy/nginx.conf" /etc/nginx/sites-available/salesmind
else
    # Create from embedded template
    cat > /etc/nginx/sites-available/salesmind << 'NGX'
server {
    listen 80;
    server_name _;
    client_max_body_size 20M;
    root /opt/salesmind/static;
    index index.html;

    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml text/javascript;
    gzip_min_length 1000;

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
        proxy_request_buffering off;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }

    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
}
NGX
fi

# Remove default nginx site
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/salesmind /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
log "Nginx configured"

# ── Step 7: Firewall ──
log "Configuring firewall..."
if command -v ufw &>/dev/null; then
    ufw allow 80/tcp
    ufw allow 443/tcp
    ufw allow 22/tcp
    ufw --force enable
    log "UFW firewall enabled (80, 443, 22)"
fi

# ── Step 8: Start service ──
log "Starting SalesMind..."
systemctl restart salesmind
sleep 3

if systemctl is-active --quiet salesmind; then
    log "SalesMind service is running!"
else
    warn "SalesMind service failed to start. Check logs: journalctl -u salesmind -n 50"
fi

# ── Step 9: SSL (optional, requires domain) ──
if [ -n "$DOMAIN" ]; then
    log "Requesting SSL certificate for $DOMAIN..."
    certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --email "admin@$DOMAIN" || warn "SSL failed. Run manually: certbot --nginx -d $DOMAIN"
fi

# ── Done ──
echo ""
echo "============================================"
echo -e "  ${GREEN}Deployment complete!${NC}"
echo ""
echo "  Check status:  systemctl status salesmind"
echo "  View logs:     journalctl -u salesmind -f"
echo "  API health:    curl http://localhost:8000/api/users/me"
if [ -n "$DOMAIN" ]; then
    echo "  Open:          https://$DOMAIN"
else
    echo "  Open:          http://$(hostname -I | awk '{print $1}')"
fi
echo "============================================"
