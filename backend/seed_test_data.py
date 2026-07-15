"""Seed test data for cross-module integration testing."""
import sqlite3, json, random

conn = sqlite3.connect('backend/salesmind.db')
conn.execute('PRAGMA foreign_keys = ON')
c = conn.cursor()

# ── Clean existing test data ──
for t in ['quote_items','quotes','performance_records','conversations','follow_ups','customers']:
    c.execute(f'DELETE FROM {t}')
    c.execute(f"DELETE FROM sqlite_sequence WHERE name='{t}'")

# ── 1. Customers (18) ──
customers_data = [
    ('上海建工集团','13800001001','上海建工集团','采购经理','A','public',2,
     '{"stage":"proposal","estimated_amount":"500000","estimated_close_date":"2026-07-30","source":"展会","city":"上海","company_size":"1000+"}',
     '2026-06-01','2026-07-05'),
    ('深圳云筑科技','13800001002','深圳云筑科技','技术总监','A','public',3,
     '{"stage":"qualifying","estimated_amount":"300000","source":"抖音","city":"深圳","company_size":"200-500"}',
     '2026-06-05','2026-07-03'),
    ('北京中铁建设','13800001003','北京中铁建设','设备部长','B','private',2,
     '{"stage":"negotiation","estimated_amount":"800000","estimated_close_date":"2026-08-15","source":"转介绍","city":"北京","company_size":"5000+","douyin_id":"zhongtie888"}',
     '2026-06-10','2026-07-07'),
    ('广州瑞华地产','13800001004','广州瑞华地产','项目经理','B','public',5,
     '{"stage":"contacted","source":"小红书","city":"广州","company_size":"200-500"}',
     '2026-06-12','2026-07-01'),
    ('杭州绿城建筑','13800001005','杭州绿城建筑','采购主管','A','private',6,
     '{"stage":"proposal","estimated_amount":"600000","estimated_close_date":"2026-07-25","source":"展会","city":"杭州","company_size":"500-1000","wechat_id":"greentown_hz"}',
     '2026-06-15','2026-07-06'),
    ('成都天府建设','13800001006','成都天府建设','副总经理','C','public',7,
     '{"stage":"new","source":"电话","city":"成都","company_size":"100-200"}',
     '2026-06-18','2026-06-20'),
    ('武汉中建三局','13800001007','武汉中建三局','设备科长','B','public',2,
     '{"stage":"contacted","source":"招标","city":"武汉","company_size":"2000+"}',
     '2026-06-20','2026-07-02'),
    ('南京金茂集团','13800001008','南京金茂集团','采购总监','A','private',3,
     '{"stage":"negotiation","estimated_amount":"1200000","estimated_close_date":"2026-08-01","source":"老客户","city":"南京","company_size":"1000+","xiaohongshu_id":"jinmao_nj"}',
     '2026-06-22','2026-07-07'),
    ('厦门万科地产','13800001009','厦门万科地产','工程经理','C','public',8,
     '{"stage":"new","source":"抖音","city":"厦门","company_size":"300-500"}',
     '2026-06-25','2026-06-28'),
    ('重庆龙湖地产','13800001010','重庆龙湖地产','采购专员','B','public',9,
     '{"stage":"proposal","estimated_amount":"700000","source":"转介绍","city":"重庆","company_size":"1000+"}',
     '2026-06-28','2026-07-04'),
    ('天津泰达建设','13800002001','天津泰达建设','项目经理','C','public',4,
     '{"stage":"new","source":"电话","city":"天津","company_size":"500-1000"}',
     '2026-07-01','2026-07-01'),
    ('青岛海信集团','13800002002','青岛海信集团','设备主管','B','private',5,
     '{"stage":"qualifying","estimated_amount":"400000","source":"百度推广","city":"青岛","company_size":"2000+"}',
     '2026-07-02','2026-07-05'),
    ('苏州金螳螂','13800002003','苏州金螳螂','采购总监','A','private',2,
     '{"stage":"won","estimated_amount":"900000","source":"展会","city":"苏州","company_size":"1000+","wechat_id":"jtl_sz"}',
     '2026-05-15','2026-07-07'),
    ('西安建工集团','13800002004','西安建工集团','设备部长','C','public',10,
     '{"stage":"new","source":"抖音","city":"西安","company_size":"200-500"}',
     '2026-07-03','2026-07-03'),
    ('合肥远大建设','13800002005','合肥远大建设','项目经理','B','public',6,
     '{"stage":"contacted","source":"小红书","city":"合肥","company_size":"100-200"}',
     '2026-07-04','2026-07-06'),
    ('郑州正商地产','13800002006','郑州正商地产','采购经理','C','public',7,
     '{"stage":"new","source":"电话","city":"郑州","company_size":"300-500"}',
     '2026-07-05','2026-07-05'),
    ('长沙远大住工','13800002007','长沙远大住工','技术总监','B','public',8,
     '{"stage":"qualifying","estimated_amount":"550000","source":"百度推广","city":"长沙","company_size":"500-1000"}',
     '2026-07-06','2026-07-06'),
    ('昆明城投集团','13800002008','昆明城投集团','副总经理','D','public',9,
     '{"stage":"lost","source":"电话","city":"昆明","company_size":"200-500"}',
     '2026-07-07','2026-07-07'),
]

for d in customers_data:
    c.execute('INSERT INTO customers (name,phone,company,position,grade,pool,owner_id,extra_data,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)', d)
print(f'Inserted {c.rowcount} customers')

# ── 2. Products (use existing) ──
products = c.execute('SELECT id, name, category, price, monthly_rental_manager FROM products').fetchall()

# ── 3. Quotes — various dates, users, statuses ──
quotes_data = [
    ('塔吊租赁报价-上海建工', 1, '上海建工集团', 'Alice Wang', '13800001001', '2026-06-15', 480000, 'accepted', 2),
    ('施工电梯报价-深圳云筑', 2, '深圳云筑科技', 'Bob Zhang', '13800001002', '2026-06-20', 280000, 'accepted', 3),
    ('脚手架报价-北京中铁', 3, '北京中铁建设', 'Alice Wang', '13800001003', '2026-06-25', 750000, 'sent', 2),
    ('挖掘机租赁-杭州绿城', 5, '杭州绿城建筑', 'Eva Chen', '13800001005', '2026-07-01', 560000, 'accepted', 6),
    ('混凝土泵车-南京金茂', 8, '南京金茂集团', 'Bob Zhang', '13800001008', '2026-07-02', 1100000, 'sent', 3),
    ('起重机报价-武汉中建', 7, '武汉中建三局', 'David Liu', '13800001007', '2026-07-03', 320000, 'draft', 5),
    ('装载机租赁-青岛海信', 12, '青岛海信集团', 'David Liu', '13800002002', '2026-07-04', 380000, 'accepted', 5),
    ('塔吊+施工电梯套装-苏州金螳螂', 13, '苏州金螳螂', 'Alice Wang', '13800002003', '2026-06-10', 860000, 'accepted', 2),
    ('高空作业平台-重庆龙湖', 10, '重庆龙湖地产', 'Ivy Li', '13800001010', '2026-07-05', 650000, 'sent', 9),
    ('搅拌站报价-成都天府', 6, '成都天府建设', 'Frank Wu', '13800001006', '2026-07-06', 180000, 'draft', 7),
    ('塔吊报价-北京中铁二期', 3, '北京中铁建设', 'Alice Wang', '13800001003', '2026-07-07', 420000, 'sent', 2),
    ('施工电梯-广州瑞华', 4, '广州瑞华地产', 'David Liu', '13800001004', '2026-07-06', 350000, 'rejected', 5),
    ('脚手架+装载机-苏州金螳螂二期', 13, '苏州金螳螂', 'Alice Wang', '13800002003', '2026-07-07', 520000, 'sent', 2),
    ('高空平台-长沙远大', 17, '长沙远大住工', 'Grace Zhang', '13800002007', '2026-07-07', 500000, 'draft', 8),
    ('塔吊-合肥远大', 15, '合肥远大建设', 'Eva Chen', '13800002005', '2026-07-06', 300000, 'sent', 6),
]

for d in quotes_data:
    c.execute('INSERT INTO quotes (title,customer_id,company_name,quoter_name,contact_info,quote_date,total_amount,status,user_id) VALUES (?,?,?,?,?,?,?,?,?)', d)
print(f'Inserted {c.rowcount} quotes')

# ── 4. Quote items (2-3 items per quote) ──
quote_ids = [r[0] for r in c.execute('SELECT id FROM quotes ORDER BY id').fetchall()]
item_count = 0
for qid in quote_ids:
    num = random.randint(2, 3)
    picked = random.sample(products, num)
    for prod in picked:
        tier = random.choice(['经理价', '促销价'])
        rental = prod[4] if tier == '经理价' else prod[3] * 0.7
        period = random.choice([3, 6, 12])
        qty = random.randint(1, 5)
        sub = round(rental * period * qty, 2)
        c.execute('INSERT INTO quote_items (quote_id,product_id,product_name,specs,monthly_rental_price,price_tier,rental_period,quantity,subtotal) VALUES (?,?,?,?,?,?,?,?,?)',
                  (qid, prod[0], prod[1], '', round(rental, 2), tier, period, qty, sub))
        item_count += 1
print(f'Inserted {item_count} quote items')

# ── 5. Performance records ──
perf_data = [
    (2, 1, '老客户续租塔吊', 120000, 12, '2026-06-10', '老客户续租，价格优惠', 1, 2, 5000, 'Alice Wang', 'performance'),
    (2, 13, '苏州项目追加设备', 200000, 6, '2026-06-20', '项目追加', 5, 4, 8333, 'Alice Wang', 'performance'),
    (3, 8, '南京金茂施工电梯', 350000, 12, '2026-07-01', '新客户首单', 3, 5, 5833, 'Bob Zhang', 'performance'),
    (5, 7, '武汉项目装载机', 150000, 3, '2026-06-25', '短期项目', 4, 3, 16667, 'David Liu', 'performance'),
    (5, 12, '青岛海信塔吊', 280000, 6, '2026-07-03', '月度促销', 2, 2, 23333, 'David Liu', 'performance'),
    (6, 5, '绿城高空平台', 400000, 12, '2026-07-05', '重点项目', 8, 8, 4167, 'Eva Chen', 'performance'),
    (6, 15, '合肥远大脚手架', 90000, 3, '2026-07-06', '小型项目', 6, 5, 6000, 'Eva Chen', 'performance'),
    (7, 6, '成都天府起重机', 220000, 6, '2026-07-02', '', 7, 2, 18333, 'Frank Wu', 'performance'),
    (8, 9, '厦门万科搅拌站', 160000, 3, '2026-07-01', '新客户', 10, 3, 17778, 'Grace Zhang', 'performance'),
    (9, 10, '重庆龙湖塔吊+电梯', 500000, 12, '2026-07-06', '大客户签约', 1, 4, 10417, 'Ivy Li', 'performance'),
    (10, 14, '西安建工装载机', 110000, 3, '2026-07-03', '', 4, 2, 18333, 'Henry Wang', 'performance'),
    (2, 3, '北京中铁追加施工电梯', 300000, 6, '2026-07-07', '谈判成功后追加', 3, 3, 16667, 'Alice Wang', 'performance'),
]

for d in perf_data:
    c.execute('INSERT INTO performance_records (user_id,customer_id,title,amount,rental_period,deal_date,notes,product_id,quantity,unit_price,salesperson,source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', d)
print(f'Inserted {c.rowcount} performance records')

# ── 6. Conversations ──
conv_data = [
    (1, '上海建工塔吊需求沟通', 'active', '{}', '2026-06-02', '2026-07-07'),
    (2, '深圳云筑技术方案讨论', 'won', '{}', '2026-06-06', '2026-06-25'),
    (3, '北京中铁大型项目谈判', 'active', '{}', '2026-06-11', '2026-07-07'),
    (5, '杭州绿城设备选型', 'won', '{}', '2026-06-16', '2026-07-05'),
    (8, '南京金茂大单跟进', 'active', '{}', '2026-06-23', '2026-07-07'),
    (7, '武汉中建项目报价', 'active', '{}', '2026-06-21', '2026-07-04'),
    (13, '苏州金螳螂长期合作', 'won', '{}', '2026-05-16', '2026-07-06'),
    (10, '重庆龙湖设备需求', 'active', '{}', '2026-06-29', '2026-07-05'),
    (17, '长沙远大初步沟通', 'active', '{}', '2026-07-06', '2026-07-07'),
    (12, '青岛海信投标跟进', 'active', '{}', '2026-07-03', '2026-07-06'),
]
for d in conv_data:
    c.execute('INSERT INTO conversations (customer_id,title,status,context,created_at,updated_at) VALUES (?,?,?,?,?,?)', d)
print(f'Inserted {c.rowcount} conversations')

# ── 7. Follow-ups ──
fu_data = [
    (1, '2026-07-08 10:00:00', 'pending', '跟进塔吊报价反馈', '2026-07-07'),
    (2, '2026-07-06 14:00:00', 'completed', '技术方案确认', '2026-07-05'),
    (3, '2026-07-09 09:00:00', 'pending', '提交最终报价方案', '2026-07-07'),
    (5, '2026-07-08 16:00:00', 'pending', '确认设备交付时间', '2026-07-07'),
    (8, '2026-07-10 11:00:00', 'pending', '高层拜访预约', '2026-07-07'),
    (7, '2026-06-30 09:00:00', 'overdue', '发送报价PDF', '2026-06-28'),
    (13, '2026-07-07 15:00:00', 'completed', '二期项目需求确认', '2026-07-06'),
    (10, '2026-07-11 14:00:00', 'pending', '方案演示', '2026-07-07'),
]
for d in fu_data:
    c.execute('INSERT INTO follow_ups (customer_id,reminder_time,status,note,created_at) VALUES (?,?,?,?,?)', d)
print(f'Inserted {c.rowcount} follow-ups')

conn.commit()

# ── Summary ──
print()
print('=== Final Table Counts ===')
for t in ['customers','products','quotes','quote_items','performance_records','conversations','follow_ups']:
    cnt = c.execute(f'SELECT COUNT(*) FROM {t}').fetchone()[0]
    print(f'  {t}: {cnt}')

conn.close()
print('\nDone!')
