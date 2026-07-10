"""Generate a single self-contained install script for the server."""
import base64

files = {}
for fname, path in [
    ('setup.sh', 'C:/Users/Administrator/SalesMind/deploy/setup.sh'),
    ('nginx.conf', 'C:/Users/Administrator/SalesMind/deploy/nginx.conf'),
    ('salesmind.service', 'C:/Users/Administrator/SalesMind/deploy/salesmind.service'),
    ('requirements.txt', 'C:/Users/Administrator/SalesMind/backend/requirements.txt'),
]:
    with open(path, 'rb') as f:
        files[fname] = base64.b64encode(f.read()).decode()

script = r"""#!/bin/bash
set -e
echo '=== SalesMind Server Setup ==='

echo '[1/5] Creating directories...'
mkdir -p /opt/salesmind/{backend,deploy,static,logs,backups}
cd /opt/salesmind

echo '[2/5] Writing deploy files...'
"""

for fname, b64 in files.items():
    script += "echo '{}' | base64 -d > deploy/{}\n".format(b64, fname)
    script += "echo '  OK: deploy/{}'\n".format(fname)

script += r"""
echo '[3/5] System packages...'
apt update -qq
apt install -y -qq python3.12 python3.12-venv python3-pip python3.12-dev nginx build-essential libssl-dev libffi-dev libgl1-mesa-glx libglib2.0-0 libsm6 libxext6 libxrender-dev libgomp1 libjpeg-dev libpng-dev curl unzip 2>&1 | tail -3

echo '[4/5] Python venv (3-8 minutes)...'
python3.12 -m venv /opt/salesmind/venv
source /opt/salesmind/venv/bin/activate
pip install --upgrade pip -q
pip install fastapi 'uvicorn[standard]' pydantic python-dotenv httpx -q
echo '  Core OK'
pip install paddlepaddle -q 2>&1 | tail -3
pip install paddleocr -q 2>&1 | tail -3
echo '  PaddleOCR OK'
pip install playwright Pillow numpy -q
playwright install chromium 2>&1 | tail -3
playwright install-deps 2>&1 | tail -3
echo '  Playwright OK'

echo '[5/5] Configuring services...'
cp /opt/salesmind/deploy/salesmind.service /etc/systemd/system/
systemctl daemon-reload
cp /opt/salesmind/deploy/nginx.conf /etc/nginx/sites-available/salesmind
rm -f /etc/nginx/sites-enabled/default
ln -sf /etc/nginx/sites-available/salesmind /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx

# App user
useradd -m -s /bin/bash salesmind 2>/dev/null || true
chown -R salesmind:salesmind /opt/salesmind

echo ''
echo 'Dependencies installed! Ready for code upload.'
"""

with open('C:/Users/Administrator/SalesMind/deploy/install_deps.sh', 'w', encoding='utf-8', newline='\n') as f:
    f.write(script)

print('Generated deploy/install_deps.sh')
print('Size:', len(script), 'chars')

# Also convert to a single base64 line for easy copy-paste
with open('C:/Users/Administrator/SalesMind/deploy/install_deps.sh', 'rb') as f:
    b64 = base64.b64encode(f.read()).decode()

# Split into chunks if too long
chunks = [b64[i:i+2000] for i in range(0, len(b64), 2000)]
print('Base64 chunks:', len(chunks))
print()
print('Usage on server:')
for i, c in enumerate(chunks):
    print('echo "{}" >> /tmp/install.b64'.format(c))
print('cat /tmp/install.b64 | base64 -d > /tmp/install.sh && bash /tmp/install.sh')
