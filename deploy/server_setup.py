"""Generate reliable deployment commands for Alibaba Cloud web terminal.
Uses Python heredoc instead of base64 echo to avoid paste corruption.
"""
import base64
import os

BASE = r'C:\Users\Administrator\SalesMind'

# Read deploy configs
with open(f'{BASE}/deploy/nginx.conf', 'r', encoding='utf-8') as f:
    nginx_conf = f.read()
with open(f'{BASE}/deploy/salesmind.service', 'r', encoding='utf-8') as f:
    service_conf = f.read()

# Base64 encode the large binary files in smaller chunks
with open(f'{BASE}/deploy/backend-code.tar.gz', 'rb') as f:
    backend_b64 = base64.b64encode(f.read()).decode()
with open(f'{BASE}/deploy/frontend-static.tar.gz', 'rb') as f:
    frontend_b64 = base64.b64encode(f.read()).decode()

# Generate the output
output_path = f'{BASE}/deploy/deploy_v2.txt'

with open(output_path, 'w', encoding='utf-8') as out:
    def p(s=''):
        out.write(s + '\n')

    p('========================================================================')
    p('  SalesMind Deployment v2 - Paste into Alibaba Cloud Web Terminal')
    p('  IMPORTANT: Run "sudo -i" first to become root!')
    p('========================================================================')
    p()

    # ============ PHASE 1: Dependencies ============
    p('=' * 70)
    p('  PHASE 1: System Setup')
    p('  Creates deploy configs, installs all dependencies')
    p('=' * 70)
    p()
    p('# Step 1.1: Create directory structure')
    p('mkdir -p /opt/salesmind/{backend,deploy,static,logs,backups}')
    p()

    # Write nginx.conf
    p('# Step 1.2: Write nginx.conf')
    p("cat > /etc/nginx/sites-available/salesmind << 'NGXEOF'")
    p(nginx_conf)
    p('NGXEOF')
    p()

    # Write systemd service
    p('# Step 1.3: Write systemd service')
    p("cat > /etc/systemd/system/salesmind.service << 'SVCEOF'")
    p(service_conf)
    p('SVCEOF')
    p()

    # Install system packages
    p('# Step 1.4: Install system packages')
    p('apt update -qq')
    p('apt install -y -qq python3.12 python3.12-venv python3-pip python3.12-dev nginx build-essential libssl-dev libffi-dev libgl1-mesa-glx libglib2.0-0 libsm6 libxext6 libxrender-dev libgomp1 libjpeg-dev libpng-dev curl unzip')
    p()

    # Create venv
    p('# Step 1.5: Python virtual environment')
    p('python3.12 -m venv /opt/salesmind/venv')
    p('source /opt/salesmind/venv/bin/activate')
    p('pip install --upgrade pip -q')
    p()

    # Install core packages
    p('# Step 1.6: Install core Python packages')
    p('pip install fastapi "uvicorn[standard]" pydantic python-dotenv httpx -q')
    p('echo "[OK] Core packages"')
    p()

    # PaddleOCR
    p('# Step 1.7: Install PaddleOCR (large, ~2 min)')
    p('pip install paddlepaddle -q')
    p('pip install paddleocr -q')
    p('echo "[OK] PaddleOCR"')
    p()

    # Playwright
    p('# Step 1.8: Install Playwright + Chromium')
    p('pip install playwright Pillow numpy -q')
    p('playwright install chromium')
    p('playwright install-deps')
    p('echo "[OK] Playwright"')
    p()

    # Configure services
    p('# Step 1.9: Configure Nginx and systemd')
    p('rm -f /etc/nginx/sites-enabled/default')
    p('ln -sf /etc/nginx/sites-available/salesmind /etc/nginx/sites-enabled/')
    p('nginx -t && systemctl reload nginx')
    p('systemctl daemon-reload')
    p('systemctl enable salesmind')
    p()

    # Create user
    p('# Step 1.10: Create salesmind user')
    p('useradd -m -s /bin/bash salesmind 2>/dev/null || true')
    p('chown -R salesmind:salesmind /opt/salesmind')
    p()
    p('echo "[DONE] Phase 1 complete!"')
    p()

    # ============ PHASE 2: Backend Code ============
    p('=' * 70)
    p('  PHASE 2: Upload Backend Code')
    p('  Paste these lines after Phase 1 completes')
    p('=' * 70)
    p()

    # Split backend base64 into 1000-char chunks with && between
    chunk_size = 1000
    for n, (label, b64_data, dest) in enumerate([
        ('backend-code.tar.gz', backend_b64, '/opt/salesmind/deploy/backend-code.b64'),
    ]):
        p(f'# {label} ({len(b64_data)} chars)')
        for i in range(0, len(b64_data), chunk_size):
            chunk = b64_data[i:i+chunk_size]
            p(f'echo "{chunk}" >> {dest}')
        p(f'echo "[OK] {label} uploaded"')
    p()

    # ============ PHASE 3: Frontend ============
    p('=' * 70)
    p('  PHASE 3: Upload Frontend Static Files')
    p('=' * 70)
    p()
    for n, (label, b64_data, dest) in enumerate([
        ('frontend-static.tar.gz', frontend_b64, '/opt/salesmind/deploy/frontend-static.b64'),
    ]):
        p(f'# {label} ({len(b64_data)} chars)')
        for i in range(0, len(b64_data), chunk_size):
            chunk = b64_data[i:i+chunk_size]
            p(f'echo "{chunk}" >> {dest}')
        p(f'echo "[OK] {label} uploaded"')
    p()

    # ============ PHASE 4: Final Deploy ============
    p('=' * 70)
    p('  PHASE 4: Deploy & Start')
    p('=' * 70)
    p()
    p('echo "[1/4] Extracting backend..."')
    p('base64 -d /opt/salesmind/deploy/backend-code.b64 > /tmp/backend-code.tar.gz')
    p('tar xzf /tmp/backend-code.tar.gz -C /opt/salesmind/')
    p('rm -f /tmp/backend-code.tar.gz')
    p()
    p('echo "[2/4] Extracting frontend..."')
    p('rm -rf /opt/salesmind/static/*')
    p('base64 -d /opt/salesmind/deploy/frontend-static.b64 > /tmp/frontend-static.tar.gz')
    p('tar xzf /tmp/frontend-static.tar.gz -C /opt/salesmind/static/')
    p('rm -f /tmp/frontend-static.tar.gz')
    p()
    p('echo "[3/4] Creating .env..."')
    p("cat > /opt/salesmind/backend/.env << 'ENVEOF'")
    p('AI_API_KEY=sk-your-api-key-here')
    p('AI_BASE_URL=https://api.openai.com/v1')
    p('AI_MODEL=gpt-4o-mini')
    p('HOST=127.0.0.1')
    p('PORT=8000')
    p('DB_PATH=/opt/salesmind/backend/salesmind.db')
    p('ENVEOF')
    p()
    p('echo "[4/4] Fixing permissions & restarting..."')
    p('chown -R salesmind:salesmind /opt/salesmind')
    p('systemctl restart salesmind')
    p('systemctl reload nginx')
    p('sleep 3')
    p()
    p('echo ""')
    p('echo "============================================"')
    p('echo "  Deployment Complete!"')
    p('echo "  Backend: $(systemctl is-active salesmind)"')
    p('echo "  Nginx:   $(systemctl is-active nginx)"')
    p('echo "  Test:    curl http://localhost:8000/api/users/me"')
    p('echo "  Open:    http://$(hostname -I | awk \'{print $1}\')"')
    p('echo "============================================"')

print(f'Generated: {output_path}')
print(f'Backend chunks: {(len(backend_b64) + 999) // 1000}')
print(f'Frontend chunks: {(len(frontend_b64) + 999) // 1000}')
print(f'Total echo lines: {(len(backend_b64) + len(frontend_b64) + 999) // 1000}')
