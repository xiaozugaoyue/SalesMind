"""Database migration: rental pricing tiers and quote system."""
from backend.database import get_db, DB_PATH


def migrate():
    conn = get_db()
    c = conn.cursor()

    # 1. Add rental price tiers to products
    for col in ["monthly_rental_original", "monthly_rental_manager", "monthly_rental_promo"]:
        try:
            c.execute(f"ALTER TABLE products ADD COLUMN {col} REAL DEFAULT 0")
            print(f"[OK] Added {col} column")
        except Exception as e:
            if "duplicate" in str(e).lower():
                print(f"[SKIP] {col} already exists")

    # 2. Create quotes table
    c.execute("""
        CREATE TABLE IF NOT EXISTS quotes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            customer_id INTEGER,
            company_name TEXT DEFAULT '',
            quoter_name TEXT DEFAULT '',
            contact_info TEXT DEFAULT '',
            quote_date TEXT DEFAULT (date('now')),
            total_amount REAL DEFAULT 0,
            status TEXT DEFAULT 'draft',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id)
        )
    """)

    # 3. Create quote_items table (drop & recreate to update schema)
    c.execute("DROP TABLE IF EXISTS quote_items")
    c.execute("""
        CREATE TABLE quote_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            quote_id INTEGER NOT NULL,
            product_id INTEGER NOT NULL,
            product_name TEXT,
            specs TEXT DEFAULT '{}',
            monthly_rental_price REAL DEFAULT 0,
            price_tier TEXT DEFAULT 'original',
            rental_period INTEGER DEFAULT 3,
            quantity INTEGER DEFAULT 1,
            subtotal REAL DEFAULT 0,
            FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE CASCADE,
            FOREIGN KEY (product_id) REFERENCES products(id)
        )
    """)

    # 4. Seed products with monthly rental prices (原价/主管价/特惠价)
    rental_data = {
        # pid: (原价/月, 主管价/月, 特惠价/月)
        1: (899, 799, 699),   # ThinkPad X1 Carbon → 899/月
        2: (1099, 999, 899),  # MacBook Pro 14 → 1099/月
        3: (199, 169, 149),   # Dell Monitor → 199/月
        4: (49, 39, 29),      # MX Master 3S → 49/月
        5: (249, 219, 189),   # Stream Deck → 249/月
        6: (599, 529, 469),   # Sony ZV-E10 → 599/月
        7: (99, 79, 59),      # Office 365 → 99/月
        8: (399, 349, 299),   # Adobe CC → 399/月
    }
    for pid, (orig, mgr, promo) in rental_data.items():
        c.execute(
            "UPDATE products SET monthly_rental_original=?, monthly_rental_manager=?, monthly_rental_promo=? WHERE id=?",
            [orig, mgr, promo, pid],
        )
    print(f"[OK] Updated {len(rental_data)} products with 3-tier rental pricing")

    conn.commit()
    conn.close()
    print(f"[OK] Migration complete at {DB_PATH}")


if __name__ == "__main__":
    migrate()
