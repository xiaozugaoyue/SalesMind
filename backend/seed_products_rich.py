"""Seed products with rich specs, images, and use cases for rental showcase."""
from backend.database import get_db
import json

PRODUCTS = [
    # ── Laptops ──
    {
        "name": "ThinkPad X1 Carbon Gen 12",
        "category": "laptop",
        "monthly_rental_original": 899, "monthly_rental_manager": 799, "monthly_rental_promo": 699,
        "description": "高端商务轻薄本，14英寸2.8K OLED屏，Intel Ultra 7处理器，32GB内存，1TB固态硬盘，续航15小时。适合高管、销售、咨询等移动办公场景。",
        "image_urls": json.dumps([
            "https://picsum.photos/seed/x1c1/600/400",
            "https://picsum.photos/seed/x1c2/600/400",
            "https://picsum.photos/seed/x1c3/600/400",
        ]),
        "detailed_specs": json.dumps({
            "brand": "联想 ThinkPad",
            "model": "X1 Carbon Gen 12",
            "cpu": "Intel Core Ultra 7 155H",
            "gpu": "Intel Arc Graphics",
            "ram": "32GB LPDDR5x",
            "storage": "1TB NVMe SSD",
            "display": "14英寸 2.8K OLED (2880x1800)",
            "refresh_rate": "120Hz",
            "brightness": "400 nits",
            "battery": "57Wh, 续航15小时",
            "weight": "1.09 kg",
            "ports": "2x Thunderbolt 4, 2x USB-A, HDMI 2.1, 3.5mm",
            "os": "Windows 11 Pro",
            "warranty": "3年上门保修",
        }),
        "use_cases": json.dumps(["高管办公", "销售外勤", "咨询顾问", "移动办公", "商务差旅"]),
    },
    {
        "name": "MacBook Pro 14 M4 Pro",
        "category": "laptop",
        "monthly_rental_original": 1099, "monthly_rental_manager": 999, "monthly_rental_promo": 899,
        "description": "专业级创意工作站，M4 Pro芯片，36GB统一内存，1TB固态，14英寸Liquid Retina XDR屏。适合设计师、视频剪辑、开发者。",
        "image_urls": json.dumps([
            "https://picsum.photos/seed/mbp1/600/400",
            "https://picsum.photos/seed/mbp2/600/400",
            "https://picsum.photos/seed/mbp3/600/400",
        ]),
        "detailed_specs": json.dumps({
            "brand": "Apple",
            "model": "MacBook Pro 14 M4 Pro",
            "cpu": "Apple M4 Pro (12核CPU, 18核GPU)",
            "gpu": "18核 Apple GPU",
            "ram": "36GB 统一内存",
            "storage": "1TB SSD",
            "display": "14.2英寸 Liquid Retina XDR (3024x1964)",
            "brightness": "1000 nits (SDR) / 1600 nits (HDR)",
            "battery": "70Wh, 续航17小时",
            "weight": "1.61 kg",
            "ports": "2x Thunderbolt 5, HDMI, SDXC, MagSafe, 3.5mm",
            "os": "macOS Sequoia",
            "color_accuracy": "P3广色域, TrueTone, 原彩显示",
        }),
        "use_cases": json.dumps(["设计师", "视频剪辑", "软件开发", "3D建模", "创意总监"]),
    },
    {
        "name": "ThinkPad T14 Gen 5",
        "category": "laptop",
        "monthly_rental_original": 599, "monthly_rental_manager": 529, "monthly_rental_promo": 469,
        "description": "高性价比办公本，14英寸WUXGA IPS屏，AMD Ryzen 7处理器，16GB内存，512GB固态。适合普通办公、客服、培训等场景。",
        "image_urls": json.dumps([
            "https://picsum.photos/seed/t141/600/400",
            "https://picsum.photos/seed/t142/600/400",
        ]),
        "detailed_specs": json.dumps({
            "brand": "联想 ThinkPad", "model": "T14 Gen 5",
            "cpu": "AMD Ryzen 7 8840U", "gpu": "AMD Radeon Graphics",
            "ram": "16GB DDR5", "storage": "512GB NVMe SSD",
            "display": "14英寸 WUXGA IPS (1920x1200)",
            "battery": "52.5Wh, 续航12小时", "weight": "1.36 kg",
            "ports": "2x Thunderbolt 4, 2x USB-A, HDMI 2.1, RJ45, 3.5mm",
        }),
        "use_cases": json.dumps(["普通办公", "客服中心", "培训教室", "远程办公"]),
    },

    # ── Monitors ──
    {
        "name": "Dell U2724DE 专业显示器",
        "category": "peripheral",
        "monthly_rental_original": 199, "monthly_rental_manager": 169, "monthly_rental_promo": 149,
        "description": "27英寸IPS Black技术，2K分辨率，ΔE<2出厂校色，USB-C 90W供电。设计师、金融交易员首选。",
        "image_urls": json.dumps([
            "https://picsum.photos/seed/dellu1/600/400",
            "https://picsum.photos/seed/dellu2/600/400",
        ]),
        "detailed_specs": json.dumps({
            "brand": "Dell", "model": "U2724DE",
            "size": "27英寸", "panel": "IPS Black",
            "resolution": "2560x1440 (QHD)", "refresh_rate": "120Hz",
            "brightness": "350 nits", "color_accuracy": "ΔE < 2, 100% sRGB, 98% DCI-P3",
            "ports": "USB-C 90W, DP 1.4, HDMI 2.1, 4x USB-A, RJ45",
            "stand": "升降/旋转/倾斜/竖屏",
            "weight": "6.2 kg",
        }),
        "use_cases": json.dumps(["设计师", "金融交易", "程序员", "数据分析", "视频剪辑"]),
    },
    {
        "name": "LG 32UN880 4K 专业显示器",
        "category": "peripheral",
        "monthly_rental_original": 299, "monthly_rental_manager": 259, "monthly_rental_promo": 219,
        "description": "32英寸4K IPS屏，DCI-P3 95%，USB-C 60W，Ergo支架。大屏办公、设计、视频制作首选。",
        "image_urls": json.dumps([
            "https://picsum.photos/seed/lg32/600/400",
            "https://picsum.photos/seed/lg322/600/400",
        ]),
        "detailed_specs": json.dumps({
            "brand": "LG", "model": "32UN880-B",
            "size": "32英寸", "panel": "IPS",
            "resolution": "3840x2160 (4K UHD)", "refresh_rate": "60Hz",
            "brightness": "350 nits", "color_accuracy": "DCI-P3 95%, HDR10",
            "ports": "USB-C 60W, 2x HDMI, DP, 2x USB-A",
            "stand": "Ergo支架 (夹桌式)", "weight": "7.5 kg",
        }),
        "use_cases": json.dumps(["设计师", "视频制作", "大屏办公", "会议室"]),
    },

    # ── Streaming/Photo ──
    {
        "name": "Sony ZV-E10 II 直播相机",
        "category": "streaming",
        "monthly_rental_original": 599, "monthly_rental_manager": 529, "monthly_rental_promo": 469,
        "description": "APS-C画幅Vlog/直播相机，26MP传感器，4K 60p视频，AI自动对焦，产品展示模式。适合直播带货、短视频创作。",
        "image_urls": json.dumps([
            "https://picsum.photos/seed/sonyzv1/600/400",
            "https://picsum.photos/seed/sonyzv2/600/400",
            "https://picsum.photos/seed/sonyzv3/600/400",
        ]),
        "detailed_specs": json.dumps({
            "brand": "Sony", "model": "ZV-E10 II",
            "sensor": "APS-C CMOS 26MP", "mount": "E卡口",
            "video": "4K 60p (Super 35mm)", "iso": "100-32000",
            "af": "AI实时眼部追踪 (人/动物/鸟)",
            "features": "产品展示模式、背景虚化一键切换、S-Log3、S-Cinetone",
            "battery": "NP-FZ100, 续航约125分钟(4K)",
            "weight": "377g (仅机身)", "ports": "USB-C, Micro HDMI, 3.5mm 麦克风/耳机",
        }),
        "use_cases": json.dumps(["直播带货", "短视频创作", "产品拍摄", "Vlog", "电商摄影"]),
    },
    {
        "name": "Elgato Key Light Air 补光灯",
        "category": "streaming",
        "monthly_rental_original": 89, "monthly_rental_manager": 75, "monthly_rental_promo": 59,
        "description": "专业桌面补光灯，1400流明，色温2900-7000K可调，APP/Stream Deck控制。适合直播、视频会议、人像拍摄。",
        "image_urls": json.dumps([
            "https://picsum.photos/seed/elglight1/600/400",
            "https://picsum.photos/seed/elglight2/600/400",
        ]),
        "detailed_specs": json.dumps({
            "brand": "Elgato", "model": "Key Light Air",
            "brightness": "1400 流明", "color_temp": "2900K - 7000K 可调",
            "cri": "CRI > 94 (显色指数)", "power": "25W",
            "control": "WiFi (APP/Stream Deck)", "mount": "桌面底座 + 1/4螺丝孔",
            "size": "205mm x 205mm x 35mm", "weight": "550g",
        }),
        "use_cases": json.dumps(["直播补光", "视频会议", "人像拍摄", "远程教学"]),
    },

    # ── Peripherals ──
    {
        "name": "Logitech MX Master 3S 鼠标",
        "category": "peripheral",
        "monthly_rental_original": 49, "monthly_rental_manager": 39, "monthly_rental_promo": 29,
        "description": "旗舰办公鼠标，8K DPI，电磁滚轮，USB-C充电，支持3设备切换。适合设计师、程序员、长时间办公。",
        "image_urls": json.dumps([
            "https://picsum.photos/seed/mxmouse1/600/400",
        ]),
        "detailed_specs": json.dumps({
            "brand": "Logitech", "model": "MX Master 3S",
            "dpi": "8000 DPI", "sensor": "Darkfield 激光",
            "connectivity": "蓝牙 + Bolt接收器", "battery": "USB-C充电, 续航70天",
            "buttons": "7个可编程按键 + 电磁滚轮", "compatibility": "Windows/macOS/Linux/iPadOS",
            "weight": "141g",
        }),
        "use_cases": json.dumps(["设计师", "程序员", "日常办公", "多设备用户"]),
    },
    {
        "name": "HHKB Professional HYBRID Type-S",
        "category": "peripheral",
        "monthly_rental_original": 169, "monthly_rental_manager": 149, "monthly_rental_promo": 119,
        "description": "静电容键盘，静音轴体，蓝牙+有线双模，60%配列。程序员、写作者首选生产力工具。",
        "image_urls": json.dumps([
            "https://picsum.photos/seed/hhkb1/600/400",
            "https://picsum.photos/seed/hhkb2/600/400",
        ]),
        "detailed_specs": json.dumps({
            "brand": "PFU HHKB", "model": "Professional HYBRID Type-S",
            "switch": "Topre 静电容 (45g)", "layout": "60% (60键)",
            "connectivity": "蓝牙5.0 + USB-C有线", "battery": "2x AA电池, 续航3个月",
            "features": "静音轴, PBT键帽, 可编程映射", "weight": "540g",
        }),
        "use_cases": json.dumps(["程序员", "写作者", "编辑", "极客办公"]),
    },

    # ── Software ──
    {
        "name": "Microsoft 365 商业高级版",
        "category": "software",
        "monthly_rental_original": 99, "monthly_rental_manager": 79, "monthly_rental_promo": 59,
        "description": "完整Office套件 + Teams + OneDrive 1TB + Exchange邮箱 + Intune设备管理。适合企业全员部署。",
        "image_urls": json.dumps(["https://picsum.photos/seed/ms365/600/400"]),
        "detailed_specs": json.dumps({
            "brand": "Microsoft", "model": "365 Business Premium",
            "apps": "Word, Excel, PPT, Outlook, Teams, OneNote, SharePoint, Exchange, Intune",
            "storage": "OneDrive 1TB/用户", "users": "1-300用户",
            "email": "Exchange企业邮箱 50GB", "security": "Intune设备管理 + Defender",
        }),
        "use_cases": json.dumps(["全员办公", "协作", "邮件", "设备管理"]),
    },
]

def seed():
    conn = get_db()
    c = conn.cursor()
    # Clear existing products
    c.execute("DELETE FROM products")
    for p in PRODUCTS:
        c.execute(
            """INSERT INTO products
               (name, category, monthly_rental_original, monthly_rental_manager, monthly_rental_promo,
                description, image_urls, detailed_specs, use_cases, specs, price)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', 0)""",
            [p["name"], p["category"], p["monthly_rental_original"], p["monthly_rental_manager"],
             p["monthly_rental_promo"], p["description"], p["image_urls"],
             p["detailed_specs"], p["use_cases"]],
        )
    conn.commit()
    conn.close()
    print(f"[OK] Seeded {len(PRODUCTS)} products with rich data")
    print("  Laptops: 3, Monitors: 2, Streaming: 2, Peripherals: 2, Software: 1")

if __name__ == "__main__":
    seed()
