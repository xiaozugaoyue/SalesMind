"""Generate complete deployment script for Alibaba Cloud web terminal.
Outputs to deploy/deploy_commands.txt - copy sections from there.
"""
import base64
import os

BASE = r'C:\Users\Administrator\SalesMind'
os.chdir(BASE)

# Read all files for base64 encoding
files_b64 = {}
for name, path in [
    ('install_deps.sh', f'{BASE}/deploy/install_deps.sh'),
    ('backend-code.tar.gz', f'{BASE}/deploy/backend-code.tar.gz'),
    ('frontend-static.tar.gz', f'{BASE}/deploy/frontend-static.tar.gz'),
]:
    with open(path, 'rb') as f:
        files_b64[name] = base64.b64encode(f.read()).decode()

# Master deployment script (runs on server after all files are uploaded)
MASTER = r'''#!/bin/bash
set -e
echo "============================================"
echo "  SalesMind Complete Deployment"
echo "============================================"

# Phase 1: Install dependencies
echo "[1/4] Installing dependencies (5-10 min)..."
base64 -d /opt/salesmind/deploy/install_deps.b64 > /opt/salesmind/deploy/install_deps.sh
chmod +x /opt/salesmind/deploy/install_deps.sh
bash /opt/salesmind/deploy/install_deps.sh

# Phase 2: Deploy backend code
echo "[2/4] Deploying backend code..."
rm -rf /opt/salesmind/backend
base64 -d /opt/salesmind/deploy/backend-code.b64 > /tmp/backend-code.tar.gz
tar xzf /tmp/backend-code.tar.gz -C /opt/salesmind/
rm -f /tmp/backend-code.tar.gz
echo "  Backend files: $(find /opt/salesmind/backend -name '*.py' | wc -l)"

# Phase 3: Deploy frontend
echo "[3/4] Deploying frontend static files..."
rm -rf /opt/salesmind/static/*
base64 -d /opt/salesmind/deploy/frontend-static.b64 > /tmp/frontend-static.tar.gz
tar xzf /tmp/frontend-static.tar.gz -C /opt/salesmind/static/
rm -f /tmp/frontend-static.tar.gz
echo "  Static files: $(find /opt/salesmind/static -type f | wc -l)"

# Phase 4: Production config & restart
echo "[4/4] Configuring and restarting..."

# Create .env if not exists
if [ ! -f /opt/salesmind/backend/.env ]; then
    cat > /opt/salesmind/backend/.env << 'DOTENV'
AI_API_KEY=sk-your-api-key-here
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4o-mini
HOST=127.0.0.1
PORT=8000
DB_PATH=/opt/salesmind/backend/salesmind.db
DOTENV
    echo "  Created .env (please update AI_API_KEY later)"
fi

# Fix permissions
chown -R salesmind:salesmind /opt/salesmind

# Restart services
systemctl daemon-reload
systemctl restart salesmind
systemctl reload nginx
sleep 3

echo ""
echo "============================================"
echo "  Deployment Complete!"
echo "  Backend:  $(systemctl is-active salesmind)"
echo "  Nginx:    $(systemctl is-active nginx)"
echo "  Test:     curl http://localhost:8000/api/users/me"
echo "  Open:     http://$(hostname -I | awk '{print $1}')"
echo "============================================"
'''

# Write output to file
output_path = f'{BASE}/deploy/deploy_commands.txt'
with open(output_path, 'w', encoding='utf-8') as out:
    def p(s=''):
        out.write(s + '\n')

    def emit_chunks(label, b64_path, b64_data, chunk_size=40000):
        """Emit echo commands for base64 data, split into chunks."""
        total = len(b64_data)
        chunks = (total + chunk_size - 1) // chunk_size
        p(f'# ── {label} ({total} chars, {chunks} chunks) ──')
        p(f'mkdir -p /opt/salesmind/deploy')
        for i in range(0, total, chunk_size):
            chunk = b64_data[i:i+chunk_size]
            n = i // chunk_size + 1
            p(f'echo "{chunk}" >> /opt/salesmind/deploy/{b64_path}')
        p(f'echo "[OK] {label} uploaded ({chunks} chunks)"')
        p()

    p('=' * 70)
    p('  SalesMind Deployment Commands for Alibaba Cloud Web Terminal')
    p('  Copy each PHASE below and paste into the web terminal')
    p('=' * 70)
    p()
    p('NOTE: Phase 1 installs deps (5-10 min).')
    p('      After it completes, paste Phase 2, then Phase 3, then Phase 4.')
    p()

    # Phase 1: Dependencies
    p('=' * 70)
    p('  PHASE 1: Install System Dependencies (paste this first)')
    p('=' * 70)
    emit_chunks('install_deps.sh', 'install_deps.b64', files_b64['install_deps.sh'])
    p('# Now decode and run:')
    p('base64 -d /opt/salesmind/deploy/install_deps.b64 > /opt/salesmind/deploy/install_deps.sh')
    p('chmod +x /opt/salesmind/deploy/install_deps.sh')
    p('bash /opt/salesmind/deploy/install_deps.sh')
    p()

    # Phase 2: Backend code
    p('=' * 70)
    p('  PHASE 2: Upload Backend Code')
    p('=' * 70)
    emit_chunks('backend-code.tar.gz', 'backend-code.b64', files_b64['backend-code.tar.gz'])

    # Phase 3: Frontend
    p('=' * 70)
    p('  PHASE 3: Upload Frontend Static Files')
    p('=' * 70)
    emit_chunks('frontend-static.tar.gz', 'frontend-static.b64', files_b64['frontend-static.tar.gz'])

    # Phase 4: Master deploy script
    p('=' * 70)
    p('  PHASE 4: Deploy and Start')
    p('=' * 70)
    p('# Create the master deploy script:')
    p("cat > /opt/salesmind/deploy/deploy_master.sh << 'MASTEREOF'")
    p(MASTER)
    p('MASTEREOF')
    p('chmod +x /opt/salesmind/deploy/deploy_master.sh')
    p('bash /opt/salesmind/deploy/deploy_master.sh')

# Print summary
total_chars = sum(len(v) for v in files_b64.values())
print(f'Generated: {output_path}')
print(f'  install_deps.sh:    {len(files_b64["install_deps.sh"]):,} chars base64')
print(f'  backend-code:       {len(files_b64["backend-code.tar.gz"]):,} chars base64')
print(f'  frontend-static:    {len(files_b64["frontend-static.tar.gz"]):,} chars base64')
print(f'  Total:              {total_chars:,} chars base64')
print(f'  Approx chunks:      {sum((len(v) + 39999) // 40000 for v in files_b64.values())}')
