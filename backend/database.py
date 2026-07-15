"""Database initialization and connection management for SalesMind."""

import sqlite3
import os
import time
from contextlib import contextmanager
from pathlib import Path

DB_PATH = Path(__file__).parent / "salesmind.db"

# ── Retry config for "database is locked" ──
MAX_RETRIES = 3
RETRY_DELAY = 0.5  # seconds between retries


def get_db() -> sqlite3.Connection:
    """Get a database connection with WAL mode and foreign keys enabled."""
    conn = sqlite3.connect(str(DB_PATH))
    conn.row_factory = sqlite3.Row
    conn.isolation_level = None  # autocommit：execute 立即提交，杜绝"连接开着时隐式事务持写锁"导致的 database is locked
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA busy_timeout=30000")  # Wait up to 30s for concurrent writes (was 5s, too short for AI write-back collisions)
    return conn


def safe_commit(conn: sqlite3.Connection) -> None:
    """Commit with automatic retry on 'database is locked'.

    Call this instead of raw conn.commit() in any write path that may collide
    with AI write-back (chat Phase 3) or other concurrent writers.
    """
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            conn.commit()
            return
        except sqlite3.OperationalError as e:
            if "locked" not in str(e).lower() or attempt >= MAX_RETRIES:
                raise
            time.sleep(RETRY_DELAY * attempt)  # progressive backoff


@contextmanager
def db_conn():
    """Context manager that ensures DB connection is always closed, even on exception.

    Usage:
        with db_conn() as conn:
            row = conn.execute("SELECT ...").fetchone()
        # connection automatically closed here
    """
    conn = get_db()
    try:
        yield conn
    finally:
        conn.close()


def init_db():
    """Initialize the database schema with all tables and FTS5 indexes."""
    conn = get_db()
    cursor = conn.cursor()

    # ── Users ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'sales',
            team_id INTEGER DEFAULT 1,
            avatar TEXT,
            email TEXT UNIQUE,
            password_hash TEXT,
            signature TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    # ── Customers ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT,
            company TEXT,
            position TEXT,
            grade TEXT DEFAULT 'C',
            profile TEXT,
            tags TEXT DEFAULT '[]',
            pool TEXT DEFAULT 'private',
            owner_id INTEGER,
            released_by_owner_id INTEGER,
            extra_data TEXT DEFAULT '{}',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            entered_public_at TEXT,
            FOREIGN KEY (owner_id) REFERENCES users(id)
        )
    """)

    # Migration: add released_by_owner_id to customers (tracks who released to public pool, for differentiated cooldown)
    try:
        cursor.execute("ALTER TABLE customers ADD COLUMN released_by_owner_id INTEGER")
    except Exception:
        pass  # column already exists

    # ── Conversations ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS conversations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            status TEXT DEFAULT 'active',
            context TEXT DEFAULT '{}',
            user_id INTEGER,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    """)
    # Migration: add user_id column if missing
    try:
        cursor.execute("ALTER TABLE conversations ADD COLUMN user_id INTEGER")
    except Exception:
        pass

    # ── Messages ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conversation_id INTEGER NOT NULL,
            role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
            content TEXT NOT NULL,
            edited INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        )
    """)

    # ── Follow-ups ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS follow_ups (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER NOT NULL,
            reminder_time TIMESTAMP NOT NULL,
            status TEXT DEFAULT 'pending',
            note TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            operator TEXT DEFAULT '',
            type TEXT DEFAULT '',
            FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE CASCADE
        )
    """)

    # Migration: add operator/type columns for follow-up timeline (may be missing on existing DBs)
    for col, col_def in [
        ("operator", "TEXT DEFAULT ''"),
        ("type", "TEXT DEFAULT ''"),
    ]:
        try:
            cursor.execute(f"ALTER TABLE follow_ups ADD COLUMN {col} {col_def}")
        except Exception:
            pass  # column already exists

    # ── Products ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS products (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            category TEXT DEFAULT '',
            specs TEXT DEFAULT '{}',
            price REAL DEFAULT 0,
            description TEXT DEFAULT '',
            monthly_rental_original REAL DEFAULT 0,
            monthly_rental_manager REAL DEFAULT 0,
            monthly_rental_promo REAL DEFAULT 0,
            extra_data TEXT DEFAULT '{}',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    # Migration: add columns that may be missing on existing databases
    for col, col_def in [
        ("image_urls", "TEXT DEFAULT '[]'"),
        ("detailed_specs", "TEXT DEFAULT '{}'"),
        ("use_cases", "TEXT DEFAULT '[]'"),
    ]:
        try:
            cursor.execute(f"ALTER TABLE products ADD COLUMN {col} {col_def}")
        except Exception:
            pass  # column already exists

    # ── Knowledge ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS knowledge (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            content TEXT NOT NULL,
            category TEXT DEFAULT '',
            tags TEXT DEFAULT '[]',
            team_id INTEGER DEFAULT 1,
            extra_data TEXT DEFAULT '{}',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    # Migration: add file_url column for knowledge attachments
    try:
        cursor.execute("ALTER TABLE knowledge ADD COLUMN file_url TEXT DEFAULT ''")
    except Exception:
        pass  # column already exists

    # Migration: add updated_at column for quotes
    try:
        cursor.execute("ALTER TABLE quotes ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP")
    except Exception:
        pass  # column already exists

    # ── Audit Log ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS audit_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            action TEXT NOT NULL,
            entity_type TEXT NOT NULL,
            entity_id INTEGER,
            details TEXT DEFAULT '{}',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    # ── Quotes ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS quotes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            customer_id INTEGER,
            user_id INTEGER,
            company_name TEXT DEFAULT '',
            quoter_name TEXT DEFAULT '',
            contact_info TEXT DEFAULT '',
            quote_date TEXT DEFAULT (date('now')),
            total_amount REAL DEFAULT 0,
            status TEXT DEFAULT 'draft',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (customer_id) REFERENCES customers(id),
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    """)

    # ── Quote Items ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS quote_items (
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

    # ── Performance Records ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS performance_records (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 1,
            customer_id INTEGER,
            product_id INTEGER,
            title TEXT DEFAULT '成交订单',
            amount REAL DEFAULT 0,
            unit_price REAL DEFAULT 0,
            quantity INTEGER DEFAULT 1,
            rental_period INTEGER DEFAULT 6,
            deal_date TEXT,
            notes TEXT DEFAULT '',
            salesperson TEXT DEFAULT '',
            source TEXT DEFAULT 'performance',
            FOREIGN KEY (customer_id) REFERENCES customers(id),
            FOREIGN KEY (product_id) REFERENCES products(id)
        )
    """)

    # ── Media Assets ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS media_assets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 1,
            filename TEXT NOT NULL,
            original_name TEXT DEFAULT '',
            display_name TEXT DEFAULT '',
            category TEXT DEFAULT 'image',
            file_size INTEGER DEFAULT 0,
            tags TEXT DEFAULT '[]',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)
    # Migration: add display_name column if missing
    try:
        cursor.execute("ALTER TABLE media_assets ADD COLUMN display_name TEXT DEFAULT ''")
    except Exception:
        pass

    # ── Shared Posts ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS shared_posts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 1,
            title TEXT NOT NULL,
            content TEXT DEFAULT '',
            category TEXT DEFAULT 'tips',
            tags TEXT DEFAULT '[]',
            likes INTEGER DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    # ── Post Comments ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS post_comments (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            post_id INTEGER NOT NULL,
            user_id INTEGER DEFAULT 1,
            content TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (post_id) REFERENCES shared_posts(id) ON DELETE CASCADE
        )
    """)

    # ── Shared Cards ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS shared_cards (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 1,
            name TEXT NOT NULL,
            company TEXT DEFAULT '',
            position TEXT DEFAULT '',
            phone TEXT DEFAULT '',
            tags TEXT DEFAULT '[]',
            industry TEXT DEFAULT '',
            card_type TEXT DEFAULT '',
            intro TEXT DEFAULT '',
            wechat TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    """)

    # ── Work Plans ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS work_plans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 1,
            plan_date TEXT DEFAULT (date('now')),
            time_period TEXT DEFAULT '',
            content TEXT DEFAULT '',
            workload TEXT DEFAULT '',
            completed REAL DEFAULT 0
        )
    """)

    # ── Daily Tasks ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS daily_tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 1,
            title TEXT DEFAULT '',
            task_date TEXT DEFAULT (date('now')),
            status TEXT DEFAULT 'pending',
            priority TEXT DEFAULT 'normal',
            importance INTEGER DEFAULT 0,
            due_time TEXT DEFAULT ''
        )
    """)

    # ── Learning Plans ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS learning_plans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 1,
            title TEXT NOT NULL,
            category TEXT DEFAULT '',
            progress INTEGER DEFAULT 0,
            target TEXT DEFAULT '',
            status TEXT DEFAULT 'active'
        )
    """)

    # ── Sales Targets ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS sales_targets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 1,
            target_type TEXT NOT NULL,
            target_value REAL DEFAULT 0
        )
    """)

    # ── FTS5 Virtual Tables ──
    cursor.execute("""
        CREATE VIRTUAL TABLE IF NOT EXISTS customers_fts USING fts5(
            name,
            phone,
            company,
            position,
            profile,
            tags,
            content='customers',
            content_rowid='id'
        )
    """)

    cursor.execute("""
        CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
            title,
            content,
            category,
            tags,
            content='knowledge',
            content_rowid='id'
        )
    """)

    # ── Triggers for FTS sync ──

    # Customers FTS triggers
    cursor.execute("""
        CREATE TRIGGER IF NOT EXISTS customers_ai AFTER INSERT ON customers BEGIN
            INSERT INTO customers_fts(rowid, name, phone, company, position, profile, tags)
            VALUES (new.id, new.name, new.phone, new.company, new.position, new.profile, new.tags);
        END
    """)
    cursor.execute("""
        CREATE TRIGGER IF NOT EXISTS customers_ad AFTER DELETE ON customers BEGIN
            INSERT INTO customers_fts(customers_fts, rowid, name, phone, company, position, profile, tags)
            VALUES ('delete', old.id, old.name, old.phone, old.company, old.position, old.profile, old.tags);
        END
    """)
    cursor.execute("""
        CREATE TRIGGER IF NOT EXISTS customers_au AFTER UPDATE ON customers BEGIN
            INSERT INTO customers_fts(customers_fts, rowid, name, phone, company, position, profile, tags)
            VALUES ('delete', old.id, old.name, old.phone, old.company, old.position, old.profile, old.tags);
            INSERT INTO customers_fts(rowid, name, phone, company, position, profile, tags)
            VALUES (new.id, new.name, new.phone, new.company, new.position, new.profile, new.tags);
        END
    """)

    # Knowledge FTS triggers
    cursor.execute("""
        CREATE TRIGGER IF NOT EXISTS knowledge_ai AFTER INSERT ON knowledge BEGIN
            INSERT INTO knowledge_fts(rowid, title, content, category, tags)
            VALUES (new.id, new.title, new.content, new.category, new.tags);
        END
    """)
    cursor.execute("""
        CREATE TRIGGER IF NOT EXISTS knowledge_ad AFTER DELETE ON knowledge BEGIN
            INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, category, tags)
            VALUES ('delete', old.id, old.title, old.content, old.category, old.tags);
        END
    """)
    cursor.execute("""
        CREATE TRIGGER IF NOT EXISTS knowledge_au AFTER UPDATE ON knowledge BEGIN
            INSERT INTO knowledge_fts(knowledge_fts, rowid, title, content, category, tags)
            VALUES ('delete', old.id, old.title, old.content, old.category, old.tags);
            INSERT INTO knowledge_fts(rowid, title, content, category, tags)
            VALUES (new.id, new.title, new.content, new.category, new.tags);
        END
    """)

    # ── Migrations for existing databases ──
    # Add rental pricing columns to products (safe to run on new DBs too)
    for col in ["monthly_rental_original", "monthly_rental_manager", "monthly_rental_promo"]:
        try:
            cursor.execute(f"ALTER TABLE products ADD COLUMN {col} REAL DEFAULT 0")
        except sqlite3.OperationalError:
            pass  # column already exists

    # Add signature column to users
    try:
        cursor.execute("ALTER TABLE users ADD COLUMN signature TEXT DEFAULT ''")
    except sqlite3.OperationalError:
        pass  # column already exists

    # Add user_id FK to quotes (migration)
    try:
        cursor.execute("ALTER TABLE quotes ADD COLUMN user_id INTEGER REFERENCES users(id)")
    except sqlite3.OperationalError:
        pass  # column already exists
    # Backfill: match quotes.quoter_name -> users.name
    backfilled = cursor.execute("""
        UPDATE quotes SET user_id = (
            SELECT u.id FROM users u WHERE u.name = quotes.quoter_name LIMIT 1
        ) WHERE user_id IS NULL AND quoter_name != ''
    """)
    if backfilled.rowcount > 0:
        print(f"  [MIG] Backfilled user_id for {backfilled.rowcount} quote(s)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_quotes_user_id ON quotes(user_id)")

    # Add source column to performance_records (migration)
    try:
        cursor.execute("ALTER TABLE performance_records ADD COLUMN source TEXT DEFAULT 'performance'")
    except sqlite3.OperationalError:
        pass  # column already exists

    # Add completed_at column to daily_tasks (migration)
    try:
        cursor.execute("ALTER TABLE daily_tasks ADD COLUMN completed_at TEXT DEFAULT ''")
    except sqlite3.OperationalError:
        pass  # column already exists

    # Add entered_public_at column to customers (public-pool cooldown / claim tracking)
    try:
        cursor.execute("ALTER TABLE customers ADD COLUMN entered_public_at TEXT")
    except sqlite3.OperationalError:
        pass  # column already exists

    # ── Daily Metrics (manual entries per user per day) ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS daily_metrics (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 1,
            metric_date TEXT DEFAULT (date('now')),
            two_min_calls INTEGER DEFAULT 0,
            UNIQUE(user_id, metric_date)
        )
    """)

    # ── Enterprise Phone Query tables ──
    cursor.execute("""CREATE TABLE IF NOT EXISTS enterprise_dedup (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company TEXT NOT NULL UNIQUE,
        phone TEXT NOT NULL DEFAULT '',
        status TEXT DEFAULT '',
        owner TEXT NOT NULL,
        owner_id INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        protect_until TEXT NOT NULL
    )""")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_edp_company ON enterprise_dedup(company)")

    cursor.execute("""CREATE TABLE IF NOT EXISTS enterprise_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company TEXT NOT NULL,
        legal_rep TEXT DEFAULT '',
        phone_source TEXT DEFAULT '',
        parent_company TEXT DEFAULT '',
        douyin_id TEXT DEFAULT '',
        ip_location TEXT DEFAULT '',
        phone TEXT DEFAULT '',
        biz_judgment TEXT DEFAULT '',
        follower TEXT DEFAULT '',
        query_date TEXT DEFAULT '',
        owner TEXT NOT NULL,
        owner_id INTEGER DEFAULT 0,
        lead_id INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        protect_until TEXT NOT NULL,
        legal_phone_confirmed INTEGER DEFAULT 0
    )""")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_erec_company ON enterprise_records(company)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_erec_owner ON enterprise_records(owner)")

    # ── Migration: add missing columns referenced by enterprise.py INSERTs (Bug 1 fix) ──
    # convert-lead / import / save-search-result 都写入 address, owner_name，但原建表缺这俩列，
    # 导致 enterprise_records 写入失败（生产环境 0 条记录）。补列而非删字段，保留前端已传的地址数据。
    for col, col_def in [
        ("address", "TEXT DEFAULT ''"),
        ("owner_name", "TEXT DEFAULT ''"),
    ]:
        try:
            cursor.execute(f"ALTER TABLE enterprise_records ADD COLUMN {col} {col_def}")
        except sqlite3.OperationalError:
            pass  # column already exists

    # ── Migration: canonical owner_id (int uid) + lead_id association ──
    # 统一归属语义：customers/leads 用 owner_id(整数)，企业表原 owner 字段混用 uid/姓名，
    # 现补 owner_id(整数) 作规范归属键，owner 文本保留供展示。另补 lead_id 关联待清洗线索。
    for tbl, cols in [
        ("enterprise_records", [("owner_id", "INTEGER DEFAULT 0"), ("lead_id", "INTEGER DEFAULT 0")]),
        ("enterprise_dedup", [("owner_id", "INTEGER DEFAULT 0")]),
        ("enterprise_archive", [("owner_id", "INTEGER DEFAULT 0")]),
    ]:
        for col, col_def in cols:
            try:
                cursor.execute(f"ALTER TABLE {tbl} ADD COLUMN {col} {col_def}")
            except sqlite3.OperationalError:
                pass  # column already exists

    # Backfill owner_id from existing owner text when it is a pure numeric uid (e.g. "123").
    # Rows where owner holds a human name keep owner_id=0 (display still uses owner text).
    for tbl in ["enterprise_records", "enterprise_dedup", "enterprise_archive"]:
        try:
            cursor.execute(
                f"UPDATE {tbl} SET owner_id = CAST(owner AS INTEGER) "
                f"WHERE owner GLOB '[0-9]*' AND (owner_id IS NULL OR owner_id = 0)"
            )
        except sqlite3.OperationalError:
            pass

    # 新建索引（列的 ALTER 已确保存在；CREATE TABLE 路径下 ALTER 静默跳过，索引仍在此创建）
    for idx_sql in [
        "CREATE INDEX IF NOT EXISTS idx_edp_owner_id ON enterprise_dedup(owner_id)",
        "CREATE INDEX IF NOT EXISTS idx_erec_owner_id ON enterprise_records(owner_id)",
        "CREATE INDEX IF NOT EXISTS idx_erec_lead_id ON enterprise_records(lead_id)",
    ]:
        try:
            cursor.execute(idx_sql)
        except sqlite3.OperationalError:
            pass

    cursor.execute("""CREATE TABLE IF NOT EXISTS enterprise_archive (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        company TEXT NOT NULL,
        legal_rep TEXT DEFAULT '',
        phone_source TEXT DEFAULT '',
        parent_company TEXT DEFAULT '',
        douyin_id TEXT DEFAULT '',
        ip_location TEXT DEFAULT '',
        phone TEXT DEFAULT '',
        biz_judgment TEXT DEFAULT '',
        follower TEXT DEFAULT '',
        query_date TEXT DEFAULT '',
        owner TEXT NOT NULL,
        owner_id INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        protect_until TEXT NOT NULL,
        legal_phone_confirmed INTEGER DEFAULT 0,
        archived_at TEXT NOT NULL,
        archive_reason TEXT NOT NULL,
        replaced_by TEXT DEFAULT ''
    )""")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_earch_company ON enterprise_archive(company)")
    cursor.execute("CREATE INDEX IF NOT EXISTS idx_earch_owner ON enterprise_archive(owner)")

    cursor.execute("""CREATE TABLE IF NOT EXISTS enterprise_notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        owner TEXT NOT NULL,
        type TEXT NOT NULL,
        company TEXT NOT NULL,
        related_owner TEXT NOT NULL,
        created_at TEXT NOT NULL,
        read INTEGER DEFAULT 0
    )""")

    # ── Seed default admin user ──
    cursor.execute("""
        INSERT OR IGNORE INTO users (id, name, role, email)
        VALUES (1, 'Admin', 'admin', 'admin@salesmind.local')
    """)

    # ── Stage Goals (monthly stage targets) ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS stage_goals (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 1,
            month TEXT NOT NULL,
            stage_num INTEGER NOT NULL CHECK(stage_num BETWEEN 1 AND 4),
            start_day INTEGER NOT NULL,
            end_day INTEGER NOT NULL,
            revenue_target REAL DEFAULT 0,
            telesales_target INTEGER DEFAULT 0,
            online_target INTEGER DEFAULT 0,
            effective_comm_target INTEGER DEFAULT 0,
            UNIQUE(user_id, month, stage_num)
        )
    """)

    # ── Riskbird auth config per user ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS user_riskbird_config (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER UNIQUE NOT NULL,
            rb_phone TEXT DEFAULT '',
            rb_password TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id)
        )
    """)

    # ── Leads (待清洗客户) ──
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS leads (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            company TEXT NOT NULL,
            phones TEXT DEFAULT '',
            douyin_id TEXT DEFAULT '',
            legal_rep TEXT DEFAULT '',
            address TEXT DEFAULT '',
            biz_judgment TEXT DEFAULT '',
            owner_id INTEGER,
            source TEXT DEFAULT '风鸟查询',
            status TEXT DEFAULT 'pending',
            extra_data TEXT DEFAULT '{}',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (owner_id) REFERENCES users(id)
        )
    """)

    conn.commit()
    conn.close()

    tables = [
        "users", "customers", "conversations", "messages", "follow_ups",
        "leads",
        "products", "knowledge", "audit_log",
        "quotes", "quote_items", "performance_records",
        "media_assets", "shared_posts", "post_comments", "shared_cards",
        "work_plans", "daily_tasks", "learning_plans", "sales_targets",
        "enterprise_dedup", "enterprise_records", "enterprise_archive", "enterprise_notifications",
    ]
    print(f"[OK] Database initialized at {DB_PATH}")
    print(f"  Tables ({len(tables)}): {', '.join(tables)}")
    print(f"  FTS5: customers_fts, knowledge_fts")


if __name__ == "__main__":
    init_db()
