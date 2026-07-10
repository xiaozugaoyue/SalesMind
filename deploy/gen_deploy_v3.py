"""Generate deployment commands using heredoc for reliable pasting."""
import base64
import os
import textwrap

BASE = r'C:\Users\Administrator\SalesMind'
CHUNK = 30000  # 30KB per heredoc chunk - reliable for web terminal

# Read configs
with open(f'{BASE}/deploy/nginx.conf', 'r', encoding='utf-8') as f:
    nginx_conf = f.read()
with open(f'{BASE}/deploy/salesmind.service', 'r', encoding='utf-8') as f:
    service_conf = f.read()

# Read binary files as base64
with open(f'{BASE}/deploy/backend-code.tar.gz', 'rb') as f:
    backend_b64 = base64.b64encode(f.read()).decode()
with open(f'{BASE}/deploy/frontend-static.tar.gz', 'rb') as f:
    frontend_b64 = base64.b64encode(f.read()).decode()

OUT = f'{BASE}/deploy/deploy_v3.txt'

with open(OUT, 'w', encoding='utf-8') as o:
    def p(s=''):
        o.write(s + '\n')

    def b64_heredoc(label, b64_data, dest):
        """Write base64 data via heredoc, split into CHUNK-sized pieces."""
        total = len(b64_data)
        chunks = (total + CHUNK - 1) // CHUNK
        p(f'# {label}: {total} chars base64 → {chunks} heredoc chunks')
        # First chunk: truncate existing file
        first = True
        chunk_idx = 0
        for i in range(0, total, CHUNK):
            chunk = b64_data[i:i+CHUNK]
            op = '>' if first else '>>'
            p(f"cat {op} {dest} << 'B64_{chunk_idx}'")
            # Split chunk into 120-char lines for readability
            for j in range(0, len(chunk), 120):
                p(chunk[j:j+120])
            p(f'B64_{chunk_idx}')
            first = False
            chunk_idx += 1
        p(f'echo "[OK] {label}"')
        p()

    # ======== HEADER ========
    p('=' * 60)
    p('  SalesMind Deployment v3')
    p('  FIRST run: sudo -i')
    p('  Then paste each PHASE separately')
    p('=' * 60)
    p()

    # ======== PHASE 1: System + Dependencies ========
    p('=' * 60)
    p('  PHASE 1: Install Dependencies (5-10 min)')
    p('=' * 60)
    p()
    p('mkdir -p /opt/salesmind/{backend,deploy,static,logs,backups}')
    p()

    p('# Create nginx config')
    p("cat > /etc/nginx/sites-available/salesmind << 'NGX'")
    p(nginx_conf)
    p('NGX')
    p()

    p('# Create systemd service')
    p("cat > /etc/systemd/system/salesmind.service << 'SVC'")
    p(service_conf)
    p('SVC')
    p()

    p('# Install system packages')
    p('apt update -qq && apt install -y -qq python3.12 python3.12-venv python3-pip python3.12-dev nginx build-essential libssl-dev libffi-dev libgl1-mesa-glx libglib2.0-0 libsm6 libxext6 libxrender-dev libgomp1 libjpeg-dev libpng-dev curl unzip')
    p()

    p('# Python venv')
    p('python3.12 -m venv /opt/salesmind/venv')
    p('source /opt/salesmind/venv/bin/activate')
    p('pip install --upgrade pip -q')
    p()

    p('# Core packages')
    p('pip install fastapi "uvicorn[standard]" pydantic python-dotenv httpx -q')
    p('echo "[OK] Core installed"')
    p()

    p('# PaddleOCR (1-2 min)')
    p('pip install paddlepaddle -q && pip install paddleocr -q')
    p('echo "[OK] PaddleOCR installed"')
    p()

    p('# Playwright + Chromium')
    p('pip install playwright Pillow numpy -q')
    p('playwright install chromium && playwright install-deps')
    p('echo "[OK] Playwright installed"')
    p()

    p('# Configure & start services')
    p('rm -f /etc/nginx/sites-enabled/default')
    p('ln -sf /etc/nginx/sites-available/salesmind /etc/nginx/sites-enabled/')
    p('nginx -t && systemctl reload nginx')
    p('systemctl daemon-reload && systemctl enable salesmind')
    p('useradd -m -s /bin/bash salesmind 2>/dev/null || true')
    p('chown -R salesmind:salesmind /opt/salesmind')
    p()
    p('echo ""')
    p('echo "======== PHASE 1 COMPLETE ========"')
    p('echo "Now paste PHASE 2"')
    p()

    # ======== PHASE 2: Backend Code ========
    p('=' * 60)
    p('  PHASE 2: Upload Backend Code')
    p('=' * 60)
    p()
    b64_heredoc('backend-code.tar.gz', backend_b64, '/opt/salesmind/deploy/backend-code.b64')
    p('# Decode and extract backend')
    p('cd /opt/salesmind && base64 -d deploy/backend-code.b64 > /tmp/bk.tar.gz && tar xzf /tmp/bk.tar.gz && rm /tmp/bk.tar.gz')
    p('echo "[OK] Backend deployed"')
    p()

    # ======== PHASE 3: Frontend ========
    p('=' * 60)
    p('  PHASE 3: Upload Frontend Static Files')
    p('=' * 60)
    p()
    b64_heredoc('frontend-static.tar.gz', frontend_b64, '/opt/salesmind/deploy/frontend-static.b64')
    p('# Decode and extract frontend')
    p('cd /opt/salesmind && rm -rf static/* && base64 -d deploy/frontend-static.b64 > /tmp/ft.tar.gz && tar xzf /tmp/ft.tar.gz -C static/ && rm /tmp/ft.tar.gz')
    p('echo "[OK] Frontend deployed"')
    p()

    # ======== PHASE 4: Start ========
    p('=' * 60)
    p('  PHASE 4: Configure & Start')
    p('=' * 60)
    p()
    p("cat > /opt/salesmind/backend/.env << 'DOTENV'")
    p('AI_API_KEY=sk-your-api-key-here')
    p('AI_BASE_URL=https://api.openai.com/v1')
    p('AI_MODEL=gpt-4o-mini')
    p('HOST=127.0.0.1')
    p('PORT=8000')
    p('DB_PATH=/opt/salesmind/backend/salesmind.db')
    p('DOTENV')
    p()
    p('chown -R salesmind:salesmind /opt/salesmind')
    p('systemctl restart salesmind && systemctl reload nginx')
    p('sleep 3')
    p()
    p('echo ""')
    p('echo "======== DEPLOYMENT COMPLETE ========"')
    p('echo "Backend: $(systemctl is-active salesmind)"')
    p('echo "Nginx:   $(systemctl is-active nginx)"')
    p('echo "Test:    curl http://localhost:8000/api/users/me"')
    p('echo "Open:    http://$(hostname -I | awk \'{print $1}\')"')

# Stats
backend_chunks = (len(backend_b64) + CHUNK - 1) // CHUNK
frontend_chunks = (len(frontend_b64) + CHUNK - 1) // CHUNK
total_chunks = backend_chunks + frontend_chunks
print(f'Generated: deploy_v3.txt')
print(f'Backend:  {len(backend_b64):,} chars → {backend_chunks} heredoc chunks')
print(f'Frontend: {len(frontend_b64):,} chars → {frontend_chunks} heredoc chunks')
print(f'Total:    {total_chunks} heredoc chunks')
print(f'Filesize: {os.path.getsize(OUT):,} bytes')
