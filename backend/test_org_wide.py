import urllib.request, json, sys
sys.stdout.reconfigure(encoding='utf-8')

def api(path):
    try:
        resp = urllib.request.urlopen('http://localhost:8000' + path)
        return json.loads(resp.read())
    except Exception as e:
        return {'error': str(e)}

print('=== 1. My Dashboard (org-wide, user_id=0) ===')
r = api('/api/my-dashboard/all')
d = r.get('data', {})
c = d.get('commission', {})
print('  User:', d.get('user', {}))
print('  total_monthly=%s  total_commission=%s' % (c.get('total_monthly', 0), c.get('total_commission', 0)))
print('  current_rate=%s%%  pct=%s%%' % (c.get('current_rate'), c.get('pct')))
src = c.get('sources', {})
print('  sources: quotes=%s  perf=%s' % (src.get('quotes', {}).get('monthly', 0), src.get('performance', {}).get('monthly', 0)))
print('  work_plans=%d  todos=%d  follow_ups=%d' % (len(d.get('work_plans', [])), len(d.get('todos', [])), len(d.get('follow_ups', []))))
print('  recent_performances=%d' % len(d.get('recent_performances', [])))

print()
print('=== 2. Analytics Overview (org-wide) ===')
r = api('/api/analytics/overview')
d = r.get('data', {})
for period in ['daily', 'weekly', 'monthly']:
    p = d.get(period, {})
    print('  %s: rev=%s customers=%s quotes=%s pct=%s%%' % (period, p.get('revenue', 0), p.get('customers', 0), p.get('quotes', 0), p.get('pct', 0)))
funnel = d.get('funnel', {})
print('  funnel: total=%s contacted=%s in_conv=%s won=%s' % (funnel.get('total'), funnel.get('contacted'), funnel.get('in_conversation'), funnel.get('won')))
grades = d.get('distributions', {}).get('grades', [])
grade_strs = ['%s=%s' % (g['grade'], g['count']) for g in grades]
print('  grades: %s' % ', '.join(grade_strs))
products = d.get('product_breakdown', [])
if products:
    top_strs = ['%s Y=%s' % (p['product_name'], int(p.get('revenue', 0))) for p in products[:3]]
    print('  top products: %s' % ', '.join(top_strs))
src_br = d.get('source_breakdown', {})
print('  sources: quotes=%s perf=%s combined=%s' % (src_br.get('quotes', 0), src_br.get('performance', 0), src_br.get('combined', 0)))
print('  performance_count=%s' % d.get('performance_count', 0))

print()
print('=== 3. Analytics Products (org-wide) ===')
r = api('/api/analytics/products')
for p in r.get('data', [])[:5]:
    print('  %s: rev=%s deals=%s qty=%s' % (p.get('product_name'), int(p.get('total_revenue', 0)), p.get('total_deals', 0), p.get('total_quantity', 0)))

print()
print('=== 4. Analytics Pipeline (org-wide) ===')
r = api('/api/analytics/pipeline')
for p in r.get('data', []):
    if p.get('count', 0) > 0:
        print('  %s: count=%s est=%s actual=%s' % (p.get('label'), p.get('count'), int(p.get('estimated_revenue', 0)), int(p.get('actual_revenue', 0))))

print()
print('=== 5. Analytics Trends (org-wide, last 10 days) ===')
r = api('/api/analytics/trends?days=10')
for d in r.get('data', [])[-5:]:
    print('  %s: rev=%s customers=%s' % (d.get('date'), int(d.get('revenue', 0)), d.get('customers', 0)))

print()
print('=== Compare: user_id=2 (Alice Wang) ===')
r = api('/api/my-dashboard/all?user_id=2')
c = r.get('data', {}).get('commission', {})
print('  Alice: total_monthly=%s rate=%s%%' % (c.get('total_monthly', 0), c.get('current_rate')))
r = api('/api/analytics/overview?user_id=2')
m = r.get('data', {}).get('monthly', {})
print('  Alice monthly: rev=%s customers=%s' % (int(m.get('revenue', 0)), m.get('customers', 0)))

print()
print('Done!')
