"""Generate server deployment command for new backend files."""
import base64

files = {}
for name, path in [
    ('riskbird_auth.py', r'C:\Users\Administrator\SalesMind\backend\api\riskbird_auth.py'),
    ('enterprise.py', r'C:\Users\Administrator\SalesMind\backend\api\enterprise.py'),
]:
    with open(path, 'rb') as f:
        files[name] = base64.b64encode(f.read()).decode()

print("cd /opt/salesmind && sudo /opt/salesmind/venv/bin/python3 << 'PYEOF'")
print("import base64, os")
for name, b64 in files.items():
    print(f"with open('/opt/salesmind/backend/api/{name}', 'wb') as f:")
    print(f"    f.write(base64.b64decode('{b64}'))")
    print(f"print('OK: {name}')")
print("# Now update main.py router")
print("import sys; sys.path.insert(0, '/opt/salesmind')")
print("with open('/opt/salesmind/backend/main.py', 'r') as f: c = f.read()")
print("if 'riskbird_auth' not in c:")
print("    c = c.replace('enterprise_phone,', 'enterprise_phone, riskbird_auth,')")
print("    c = c.replace(")
print("        'tags=[\"企业电话查询\"])',")
print("        'tags=[\"企业电话查询\"])\\napp.include_router(riskbird_auth.router, prefix=\"/api/enterprise-phone\", tags=[\"风鸟登录\"])')")
print("    with open('/opt/salesmind/backend/main.py', 'w') as f: f.write(c)")
print("    print('OK: main.py')")
print("else:")
print("    print('SKIP: riskbird_auth already in main.py')")
print("print('DONE')")
print("PYEOF")
