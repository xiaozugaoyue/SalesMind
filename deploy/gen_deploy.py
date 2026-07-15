"""Generate complete deployment commands for Alibaba Cloud web terminal."""
import base64
import subprocess
import os

os.chdir(r'C:\Users\Administrator\SalesMind')

# ── Step 1: Create backend tar.gz ──
print("Creating backend package...")
subprocess.run([
    'tar', 'czf', r'C:\Users\Administrator\SalesMind\deploy\backend-code.tar.gz',
    '--exclude=__pycache__', '--exclude=*.db', '--exclude=test_*.py',
    '--exclude=seed_*.py', '--exclude=settings.json', '--exclude=.env.example',
    '--exclude=migrate.py',
    '-C', r'C:\Users\Administrator\SalesMind', 'backend/'
], check=True)

# ── Step 2: Create frontend tar.gz ──
print("Creating frontend package...")
subprocess.run([
    'tar', 'czf', r'C:\Users\Administrator\SalesMind\deploy\frontend-static.tar.gz',
    '-C', r'C:\Users\Administrator\SalesMind\out\renderer', '.'
], check=True)

# ── Step 3: Read files and base64 encode ──
files_b64 = {}
for name, path in [
    ('install_deps.sh', r'C:\Users\Administrator\SalesMind\deploy\install_deps.sh'),
    ('backend-code.tar.gz', r'C:\Users\Administrator\SalesMind\deploy\backend-code.tar.gz'),
    ('frontend-static.tar.gz', r'C:\Users\Administrator\SalesMind\deploy\frontend-static.tar.gz'),
]:
    with open(path, 'rb') as f:
        files_b64[name] = base64.b64encode(f.read()).decode()
    print(f"  {name}: {len(files_b64[name])} chars base64 ({os.path.getsize(path)} bytes raw)")

# ── Step 4: Generate the master install script (runs on server) ──
master_script = r'''#!/bin/bash
set -e
echo "============================================"
echo "  SalesMind Complete Deployment"
echo "============================================"

# ── Phase 1: Install dependencies ──
if [ -f /opt/salesmind/deploy/install_deps.sh ]; then
    echo "[1/4] Dependencies already installed, skipping..."
else
    echo "[1/4] Installing dependencies (5-10 min)..."
    mkdir -p /opt/salesmind/deploy
    base64 -d /opt/salesmind/deploy/install_deps.b64 > /opt/salesmind/deploy/install_deps.sh
    chmod +x /opt/salesmind/deploy/install_deps.sh
    bash /opt/salesmind/deploy/install_deps.sh
fi

# ── Phase 2: Deploy backend code ──
echo "[2/4] Deploying backend code..."
if [ -f /opt/salesmind/backend/main.py ]; then
    echo "  Removing old backend..."
    rm -rf /opt/salesmind/backend
fi
base64 -d /opt/salesmind/deploy/backend-code.b64 > /tmp/backend-code.tar.gz
tar xzf /tmp/backend-code.tar.gz -C /opt/salesmind/
rm -f /tmp/backend-code.tar.gz
echo "  Backend deployed: $(ls /opt/salesmind/backend/*.py 2>/dev/null | wc -l) files"

# ── Phase 3: Deploy frontend ──
echo "[3/4] Deploying frontend static files..."
if [ -d /opt/salesmind/static/assets ]; then
    echo "  Removing old static files..."
    rm -rf /opt/salesmind/static/*
fi
base64 -d /opt/salesmind/deploy/frontend-static.b64 > /tmp/frontend-static.tar.gz
tar xzf /tmp/frontend-static.tar.gz -C /opt/salesmind/static/
rm -f /tmp/frontend-static.tar.gz
echo "  Frontend deployed: $(ls /opt/salesmind/static/ 2>/dev/null | wc -l) top-level items"

# ── Phase 4: Production config & restart ──
echo "[4/4] Applying production config..."

# Create .env if not exists
if [ ! -f /opt/salesmind/backend/.env ]; then
    cat > /opt/salesmind/backend/.env << 'DOTENV'
# SalesMind Production
AI_API_KEY=sk-your-api-key-here
AI_BASE_URL=https://api.openai.com/v1
AI_MODEL=gpt-4o-mini
HOST=127.0.0.1
PORT=8000
DB_PATH=/opt/salesmind/backend/salesmind.db
DOTENV
fi

# Fix permissions
chown -R salesmind:salesmind /opt/salesmind

# Restart services
systemctl restart salesmind
systemctl reload nginx
sleep 3

echo ""
echo "============================================"
echo "  Deployment Complete!"
echo ""
echo "  Backend:  $(systemctl is-active salesmind)"
echo "  Nginx:    $(systemctl is-active nginx)"
echo ""
echo "  Test: curl http://localhost:8000/api/users/me"
echo "  Open: http://$(hostname -I | awk '{print $1}')"
echo "============================================"
'''

# Write master script
master_path = r'C:\Users\Administrator\SalesMind\deploy\deploy_master.sh'
with open(master_path, 'w', encoding='utf-8', newline='\n') as f:
    f.write(master_script)
print(f"\nMaster script: {len(master_script)} chars")

# ── Step 5: Output the commands for the user ──
print("\n" + "="*60)
print("COPY THE FOLLOWING TO ALIBABA CLOUD WEB TERMINAL")
print("="*60)
print()

# Split large base64 into chunks
def print_b64_chunks(label, path, b64_data, chunk_size=3800):
    """Print echo commands to reassemble base64 on server."""
    print(f"# ── Uploading {label} ({len(b64_data)} chars base64) ──")
    total_chunks = (len(b64_data) + chunk_size - 1) // chunk_size
    for i in range(0, len(b64_data), chunk_size):
        chunk = b64_data[i:i+chunk_size]
        chunk_num = i // chunk_size + 1
        print(f'echo "{chunk}" >> /opt/salesmind/deploy/{path}')
    print(f"# {total_chunks} chunks for {label}")

# Print Phase 1: install_deps.sh
print("=" * 60)
print("# PHASE 1: Upload install_deps.sh")
print("# First create the deploy directory:")
print("mkdir -p /opt/salesmind/deploy")
print_b64_chunks("install_deps.sh", "install_deps.b64", files_b64['install_deps.sh'])
print("base64 -d /opt/salesmind/deploy/install_deps.b64 > /opt/salesmind/deploy/install_deps.sh")
print("chmod +x /opt/salesmind/deploy/install_deps.sh")
print("echo 'Running dependency install (5-10 min)...'")
print("bash /opt/salesmind/deploy/install_deps.sh")

print()
print("# After dependencies finish, proceed to Phase 2 & 3:")
print()

# Print Phase 2: backend code
print("=" * 60)
print("# PHASE 2: Upload backend code")
print_b64_chunks("backend-code.tar.gz", "backend-code.b64", files_b64['backend-code.tar.gz'])

print()
print("=" * 60)
print("# PHASE 3: Upload frontend static files")
print_b64_chunks("frontend-static.tar.gz", "frontend-static.b64", files_b64['frontend-static.tar.gz'])

print()
print("=" * 60)
print("# PHASE 4: Deploy and restart!")
print("# Paste the master script content (deploy_master.sh) or run these commands:")
print("cat > /opt/salesmind/deploy/deploy_master.sh << 'MASTEREOF'")
with open(master_path, 'r', encoding='utf-8') as f:
    print(f.read(), end='')
print("MASTEREOF")
print("chmod +x /opt/salesmind/deploy/deploy_master.sh")
print("bash /opt/salesmind/deploy/deploy_master.sh")
