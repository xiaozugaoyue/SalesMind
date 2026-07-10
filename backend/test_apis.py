"""Retest all APIs after fixes."""
import urllib.request, json, sys
sys.stdout.reconfigure(encoding='utf-8')

def api(path):
    try:
        resp = urllib.request.urlopen(f'http://localhost:8000{path}')
        return json.loads(resp.read())
    except Exception as e:
        return {'error': str(e)}

errors = []

print('=== 1. Customer Deals (ID=1) — should have NO duplicates ===')
r = api('/api/customers/1/deals')
items = r.get('data', [])
seen = set()
for d in items:
    key = (d.get('source'), d.get('id'), d.get('title'), d.get('amount'))
    if key in seen:
        errors.append(f'DUPLICATE: {key}')
        print(f'  DUPLICATE: [{d.get("source")}] id={d.get("id")} {d.get("title")} amount={d.get("amount"):,.0f}')
    else:
        seen.add(key)
    print(f'  [{d.get("source")}] id={d.get("id")} {d.get("title")} amount={d.get("amount"):,.0f} date={d.get("deal_date","")}')
if not any('DUPLICATE' in str(e) for e in errors):
    print('  OK — no duplicates')

print('\n=== 2. Product Sales Ranking ===')
r = api('/api/products/stats/ranking')
for p in r.get('data', [])[:5]:
    print(f'  {p.get("name")}: revenue={p.get("total_revenue",0):,.0f} deals={p.get("total_deals",0)} qty={p.get("total_quantity",0)}')

print('\n=== 3. Commission (user_id=2) ===')
r = api('/api/commission/my?user_id=2')
d = r.get('data', {})
print(f'  total_monthly={d.get("total_monthly",0):,.0f} total_commission={d.get("total_commission",0):,.0f}')
print(f'  current_rate={d.get("current_rate")}%')
print(f'  sources quotes: monthly={d.get("sources",{}).get("quotes",{}).get("monthly",0):,.0f} commission={d.get("sources",{}).get("quotes",{}).get("commission",0):,.0f}')
print(f'  sources performance: monthly={d.get("sources",{}).get("performance",{}).get("monthly",0):,.0f} commission={d.get("sources",{}).get("performance",{}).get("commission",0):,.0f}')

print('\n=== 4. Dashboard Stats ===')
r = api('/api/dashboard/stats')
d = r.get('data', {})
print(f'  monthly_revenue={d.get("monthly_revenue",0):,.0f} (quotes={d.get("monthly_quote_revenue",0):,.0f} + perf={d.get("monthly_performance_revenue",0):,.0f})')
print(f'  total_revenue={d.get("total_revenue",0):,.0f}')

print('\n=== 5. Ranking Personal ===')
r = api('/api/ranking/personal')
for u in r.get('data', [])[:3]:
    print(f'  {u["name"]}: revenue={u.get("revenue",0):,.0f} quotes={u.get("quote_count",0)} perf={u.get("performance_count",0)}')

print('\n=== 6. Revenue Trends (last 2 months) ===')
r = api('/api/dashboard/revenue-trends')
for m in r.get('data', [])[-2:]:
    print(f'  {m.get("month")}: combined={m.get("combined_revenue",0):,.0f} (q={m.get("quote_revenue",0):,.0f}, p={m.get("perf_revenue",0):,.0f})')

print('\n=== 7. Admin Monthly Trend ===')
r = api('/api/admin/monthly-trend')
for m in r.get('data', [])[-2:]:
    print(f'  {m.get("month")}: revenue={m.get("combined_revenue",m.get("revenue",0)):,.0f}')

print('\n=== 8. Analytics Products ===')
r = api('/api/analytics/products')
for p in r.get('data', [])[:3]:
    print(f'  {p.get("product_name")}: revenue={p.get("revenue",0):,.0f} count={p.get("count",0)}')

print('\n=== 9. Customers List (with revenue) ===')
r = api('/api/customers/?page_size=5')
for c in r.get('data', {}).get('items', [])[:5]:
    print(f'  {c.get("name")}: grade={c.get("grade")} revenue={c.get("total_revenue",0):,.0f} deals={c.get("deal_count",0)} last={c.get("last_deal_date","")}')

if errors:
    print(f'\nERRORS FOUND: {len(errors)}')
    for e in errors:
        print(f'  {e}')
else:
    print('\nAll tests passed!')
