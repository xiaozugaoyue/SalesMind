"""Generate phase files for individual backend file uploads via heredoc."""
import os

BASE = r'C:\Users\Administrator\SalesMind\backend'

# Essential files to upload (exclude test, seed, migrate)
FILES = [
    '__init__.py',
    'main.py',
    'database.py',
    'schemas.py',
    'ai_provider.py',
    'models.py',
    'unified_queries.py',
    'requirements.txt',
    'api/__init__.py',
    'api/activity.py',
    'api/admin.py',
    'api/analytics.py',
    'api/audit.py',
    'api/auth_middleware.py',
    'api/cards_api.py',
    'api/chat.py',
    'api/commission.py',
    'api/customers.py',
    'api/daily_knowledge.py',
    'api/dashboard.py',
    'api/enterprise.py',
    'api/enterprise_phone.py',
    'api/export_api.py',
    'api/followups.py',
    'api/knowledge.py',
    'api/media_api.py',
    'api/mydashboard.py',
    'api/performance_api.py',
    'api/products.py',
    'api/quotes.py',
    'api/ranking.py',
    'api/search_api.py',
    'api/settings_api.py',
    'api/share_api.py',
    'api/users.py',
]

MAX_GROUP = 28000  # target bytes per group
groups = []
current_group = []
current_size = 0

for fname in FILES:
    fpath = os.path.join(BASE, fname)
    with open(fpath, 'r', encoding='utf-8', errors='replace') as f:
        content = f.read()

    # Command template overhead: ~60 bytes for cat/EOF lines + 20 for path
    overhead = len(f"cat > /opt/salesmind/backend/{fname} << 'EOF'\n\nEOF\n\n")
    fsize = len(content) + overhead

    if current_size + fsize > MAX_GROUP and current_group:
        groups.append((list(current_group), current_size))
        current_group = []
        current_size = 0

    current_group.append((fname, content))
    current_size += fsize

if current_group:
    groups.append((list(current_group), current_size))

# Write each group to a file
OUT_DIR = r'C:\Users\Administrator\SalesMind\deploy'
for i, (group, size) in enumerate(groups):
    fname = f'backend_group_{i+1}.txt'
    fpath = os.path.join(OUT_DIR, fname)
    with open(fpath, 'w', encoding='utf-8') as out:
        out.write(f'# Group {i+1}/{len(groups)} - {len(group)} files, ~{size} bytes\n')
        out.write(f'# Files: {", ".join(f[0] for f in group)}\n')
        out.write('cd /opt/salesmind\n')
        for fname_inner, content in group:
            remote_path = f'backend/{fname_inner}'
            # Ensure directory exists
            d = os.path.dirname(remote_path)
            if d:
                out.write(f'mkdir -p {d}\n')
            out.write(f"cat > {remote_path} << 'EOF'\n")
            out.write(content)
            if not content.endswith('\n'):
                out.write('\n')
            out.write('EOF\n')
        out.write(f'echo "[OK] Group {i+1}/{len(groups)} complete"\n')

    print(f'  {fname}: {size} bytes, {len(group)} files')

print(f'Total: {len(groups)} groups')
