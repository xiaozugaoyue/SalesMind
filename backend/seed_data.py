"""Seed the SalesMind database with sample data for testing/demo."""

import json
import sys
sys.path.insert(0, '.')
from backend.database import init_db, get_db


def seed():
    init_db()
    conn = get_db()
    c = conn.cursor()

    # ── Seed Users ──
    users = [
        ("Alice Wang", "sales", 1, "alice@salesmind.local"),
        ("Bob Zhang", "sales", 1, "bob@salesmind.local"),
        ("Charlie Li", "manager", 1, "charlie@salesmind.local"),
    ]
    for name, role, team, email in users:
        c.execute(
            "INSERT OR IGNORE INTO users (name, role, team_id, email) VALUES (?, ?, ?, ?)",
            [name, role, team, email],
        )

    # ── Seed Customers ──
    customers = [
        ("Zhang Wei", "13800001111", "ByteDance Tech", "CTO", "A", '["vip","tech"]', "private", 1),
        ("Liu Na", "13800002222", "Alibaba Cloud", "Purchasing Manager", "B", '["enterprise"]', "private", 1),
        ("Wang Qiang", "13800003333", "Huawei Tech", "IT Director", "A", '["vip","urgent"]', "private", 2),
        ("Chen Mei", "13800004444", "Tencent Holdings", "Product Manager", "C", '["potential"]', "public", 2),
        ("Zhao Lei", "13800005555", "Xiaomi Corp", "CEO", "B", '["enterprise","tech"]', "private", 1),
        ("Sun Yue", "13800006666", "JD Group", "Sales Director", "D", '["cold-lead"]', "public", 3),
        ("Huang Lin", "13800007777", "Meituan Inc", "Operations VP", "C", '["potential"]', "private", 2),
        ("Zhou Jie", "13800008888", "NetEase Games", "Technical Lead", "B", '["tech"]', "private", 1),
        ("Wu Fang", "13800009999", "Baidu AI", "Research Director", "A", '["vip","ai"]', "private", 3),
        ("Xu Ming", "13800010000", "Pinduoduo", "E-commerce Head", "C", '["ecommerce"]', "public", 2),
    ]
    for name, phone, company, pos, grade, tags, pool, owner in customers:
        extra = json.dumps({"stage": ["new", "contacted", "qualifying", "proposal", "negotiation", "won"][hash(name) % 6]})
        c.execute(
            "INSERT INTO customers (name, phone, company, position, grade, tags, pool, owner_id, extra_data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [name, phone, company, pos, grade, tags, pool, owner, extra],
        )

    # ── Seed Products ──
    products = [
        ("ThinkPad X1 Carbon Gen 12", "laptop", '{"CPU":"Intel Ultra 7","RAM":"32GB","SSD":"1TB","Screen":"14inch 2.8K OLED"}', 12999, "High-end business laptop with all-day battery"),
        ("MacBook Pro 14 M4 Pro", "laptop", '{"CPU":"M4 Pro","RAM":"36GB","SSD":"1TB","Screen":"14inch Liquid Retina XDR"}', 16999, "Professional creative workstation"),
        ("Dell U2724DE Monitor", "peripheral", '{"Size":"27inch","Resolution":"2560x1440","Panel":"IPS Black"}', 3299, "Professional color-accurate monitor"),
        ("Logitech MX Master 3S", "peripheral", '{"Type":"Wireless Mouse","DPI":"8000","Color":"Graphite"}', 699, "Ergonomic wireless mouse for productivity"),
        ("Elgato Stream Deck +", "streaming", '{"Type":"Control Panel","Keys":"8 LCD","Dials":"4"}', 1299, "Live streaming control panel"),
        ("Sony ZV-E10 II", "streaming", '{"Type":"Mirrorless Camera","Sensor":"APS-C 26MP","Lens":"16-50mm"}', 5499, "Vlog and streaming camera kit"),
        ("Microsoft Office 365 Business", "software", '{"Type":"Subscription","Users":"1-300","Term":"Annual"}', 699, "Full Office suite with Teams and OneDrive"),
        ("Adobe Creative Cloud", "software", '{"Type":"Subscription","Apps":"20+","Term":"Annual"}', 4799, "Professional creative software suite"),
    ]
    for name, cat, specs, price, desc in products:
        c.execute(
            "INSERT INTO products (name, category, specs, price, description) VALUES (?, ?, ?, ?, ?)",
            [name, cat, specs, price, desc],
        )

    # ── Seed Knowledge ──
    knowledge = [
        ("Cold Call Opening Script", "Hello, I'm [Name] from SalesMind. I noticed your company is growing fast in [industry]. We help teams like yours increase sales efficiency by 30%. Would you be open to a quick 5-minute chat?", "sales-script", '["cold-call","opening"]'),
        ("Price Objection Handling", "Client: The price is too high.\nResponse: I understand budget is important. Let's look at the ROI — our clients typically see a 3x return within 6 months. That means the solution pays for itself quickly. Would it help if we broke down the monthly cost?", "sales-script", '["objection","price"]'),
        ("Competitor Comparison Guide", "vs Competitor A: We offer 30% more features at the same price point. Our AI-powered analytics give real-time insights they can't match.\n\nvs Competitor B: While they focus on enterprise, we serve SMBs with the same quality at a fraction of the cost.", "faq", '["competitive","comparison"]'),
        ("Product FAQ: ThinkPad X1", "Q: What's the battery life?\nA: Up to 15 hours with normal office use.\n\nQ: Is the RAM upgradeable?\nA: Yes, supports up to 64GB DDR5.\n\nQ: Warranty?\nA: 3-year onsite warranty included.", "faq", '["product","thinkpad"]'),
        ("Follow-up Email Template", "Subject: Quick follow-up on our conversation\n\nHi [Name],\n\nGreat speaking with you earlier. As promised, here's a quick summary:\n- We discussed [pain point]\n- Our solution helps by [benefit]\n- Next step: [call to action]\n\nLooking forward to continuing our conversation!\n\nBest,\n[Your Name]", "sales-script", '["follow-up","email"]'),
        ("Closing Techniques", "1. Assumptive Close: 'When would you like to start the implementation?'\n2. Alternative Close: 'Would you prefer Plan A or Plan B?'\n3. Urgency Close: 'We have 2 spots left for this month's onboarding.'\n4. Summary Close: Summarize all agreed benefits, then ask for commitment.", "sales-script", '["closing","technique"]'),
    ]
    for title, content, cat, tags in knowledge:
        c.execute(
            "INSERT INTO knowledge (title, content, category, tags) VALUES (?, ?, ?, ?)",
            [title, content, cat, tags],
        )

    # ── Seed Conversations ──
    conversations = [
        (1, "Chat with Zhang Wei - Laptop Procurement", "active"),
        (2, "Chat with Liu Na - Cloud Solution", "active"),
        (3, "Chat with Wang Qiang - Hardware Refresh", "won"),
        (4, "Chat with Chen Mei - Software Suite", "active"),
        (5, "Chat with Zhao Lei - Full Office Setup", "won"),
    ]
    for cust_id, title, status in conversations:
        c.execute(
            "INSERT INTO conversations (customer_id, title, status) VALUES (?, ?, ?)",
            [cust_id, title, status],
        )

    # ── Seed Messages ──
    msg_data = [
        (1, [("assistant", "Hi Zhang Wei, this is Alice from SalesMind. I noticed ByteDance is expanding its engineering team — we specialize in high-performance laptops for developers. Would you be interested in seeing our latest ThinkPad X1 Carbon configuration?"), ("user", "Hi Alice, yes we are evaluating options. What's the pricing for bulk orders?"), ("assistant", "Great question! For orders of 50+ units, we offer 15% off list price. The ThinkPad X1 Carbon Gen 12 with Intel Ultra 7, 32GB RAM, 1TB SSD comes to about ¥11,050 per unit, down from ¥12,999. That includes our 3-year onsite warranty. When would be a good time for a demo?")]),
        (2, [("assistant", "Hello Liu Na, Bob here from SalesMind. I understand Alibaba Cloud is looking to upgrade their team workstations. We have both ThinkPad and MacBook options that might fit your needs. Can we chat about your requirements?"), ("user", "Sure — we need 200+ units, mixed Windows and Mac, with enterprise support."), ("assistant", "That's exactly our sweet spot. We can do a hybrid deployment: ThinkPad X1 Carbon for your engineering team and MacBook Pro for design. For 200+ units, I can offer tier-1 pricing plus dedicated account management. Let me put together a proposal — would Thursday work for a review?")]),
        (5, [("assistant", "Mr. Zhao, Alice from SalesMind. I heard Xiaomi is setting up a new HQ — congratulations! We'd love to help with your complete office setup: laptops, monitors, and peripherals. Can we schedule a walkthrough?"), ("user", "Yes, we need everything for 500 people. Send me a proposal."), ("assistant", "Excellent! I'll prepare a comprehensive package. For 500 seats, our all-in-one 'Smart Office Bundle' includes ThinkPad X1, Dell U2724DE monitor, MX Master 3S mouse per desk — all pre-configured and shipped within 2 weeks. Expected per-seat cost around ¥15,000, all-in. I'll have the formal proposal in your inbox by EOD tomorrow."), ("user", "Looks good. Let's move forward — send the contract."), ("assistant", "Wonderful! I'm sending the contract now. I'll also schedule our implementation kickoff for next Monday. Thank you for trusting SalesMind, Mr. Zhao!")]),
    ]
    for conv_id, msgs in msg_data:
        for role, content in msgs:
            c.execute(
                "INSERT INTO messages (conversation_id, role, content) VALUES (?, ?, ?)",
                [conv_id, role, content],
            )

    conn.commit()
    conn.close()
    print("[OK] Sample data seeded successfully")
    print("  Users: 3 (2 sales, 1 manager)")
    print("  Customers: 10 (A:3, B:3, C:3, D:1)")
    print("  Products: 8")
    print("  Knowledge: 6 entries")
    print("  Conversations: 5 (2 active, 2 won, 1 active)")
    print("  Messages: ~15")


if __name__ == "__main__":
    seed()
