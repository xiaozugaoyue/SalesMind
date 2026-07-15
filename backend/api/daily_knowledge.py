"""每日知识 + 激励语录 API — AI 驱动"""

import random
from fastapi import APIRouter
from backend.database import get_db
from backend.schemas import ApiResponse

router = APIRouter()

MOTIVATIONAL_QUOTES = [
    "每一次拒绝都是离成交更近一步 💪",
    "销售不是卖产品，是帮客户解决问题 🎯",
    "今天的努力，是明天业绩的基石 ⭐",
    "客户买的不是产品，是对你的信任 🤝",
    "最困难的时刻，往往是最接近成功的时候 💎",
    "比别人多打一个电话，就多一个机会 📞",
    "成功没有捷径，但每一步都算数 ✨",
    "用专业赢得尊重，用真诚赢得信任 🌟",
    "最好的销售技巧就是真心为客户着想 ❤️",
    "只有不断学习，才能在竞争中立于不败之地 📚",
    "每一个销冠都曾是菜鸟，区别在于坚持 🦅",
    "业绩不会说谎，付出终有回报 📊",
    "把每一次通话都当作最后一次机会来珍惜 🎤",
    "伟大的销售不是天生的，是千锤百炼出来的 ⚡",
    "你的态度决定你的高度，你的努力决定你的收入 💰",
    "不要等待机会，而是创造机会 🚀",
    "客户说'不'的时候，才是销售真正的开始 💡",
    "销售的本质是价值的传递，不是价格的竞争 🏆",
    "冠军不是在赛场上诞生的，而是在训练场上 🔥",
    "每一个大单的背后，都是无数小单的积累 📈",
]

TOPICS = [
    "笔记本电脑硬件知识", "相机与摄影设备知识", "直播设备选购指南",
    "企业IT租赁市场动态", "销售谈判技巧", "异议处理话术",
    "客户心理学", "B2B销售策略", "科技行业趋势",
    "高效沟通技巧", "时间管理", "团队协作",
]


@router.get("/quotes")
def get_quotes(count: int = 5):
    selected = random.sample(MOTIVATIONAL_QUOTES, min(count, len(MOTIVATIONAL_QUOTES)))
    return ApiResponse(data=selected).model_dump()


@router.get("/knowledge")
def daily_knowledge(user_id: int = 1):
    """获取今日知识推送 — 优先从知识库获取，不足则尝试 AI 生成"""
    # Phase 1: Read from knowledge base + close connection (don't hold during AI call)
    conn = get_db()
    items = conn.execute(
        "SELECT id, title, content, category FROM knowledge ORDER BY RANDOM() LIMIT 5"
    ).fetchall()

    result = []
    for row in items:
        result.append({
            "id": row["id"],
            "title": row["title"],
            "content": row["content"][:200],
            "category": row["category"],
            "source": "知识库",
        })
    conn.close()  # ← Close before AI call

    # Phase 2: If < 5 entries, try AI generation (no DB held)
    if len(result) < 5:
        try:
            import asyncio
            from backend.ai_provider import ai_provider
            topic = random.choice(TOPICS)
            prompt = f"作为AI销售助手，请为销售人员生成一条关于「{topic}」的实用知识。要具体、可操作、长度200字以内。直接给出知识内容，不要加标题。"
            ai_response = asyncio.new_event_loop().run_until_complete(
                ai_provider._chat_completion([{"role": "user", "content": prompt}], max_tokens=300)
            )
            if ai_response and not ai_response.startswith("[AI Error"):
                result.append({
                    "id": 0, "title": topic,
                    "content": ai_response[:200],
                    "category": "AI 推荐", "source": "AI 生成",
                })
        except Exception:
            pass  # AI unavailable, skip

    # Fill remaining with evergreen tips
    while len(result) < 5:
        topic = random.choice(TOPICS)
        evergreen = {
            "销售谈判技巧": "BATNA法则：在谈判前确定你的最佳替代方案。底线不是用来坚守的，而是用来衡量对方报价的。谈判桌前，准备充分的人掌握主动权。",
            "异议处理话术": "面对'太贵了'：先认同客户的感受，再量化你的价值。与其直接降价，不如帮客户算一笔账——你的方案能为他省下多少？客户买的从来不是便宜，是划算。",
            "客户心理学": "锚定效应在报价中的应用：第一个数字决定了客户的参考系。先抛高方案建立锚点，再推主力方案，接受度显著提升。这不是话术，是认知科学。",
            "B2B销售策略": "B2B 决策链平均涉及 5-7 个角色。单一联系人是最危险的销售信号。找到你的内部 Champion——他比你的产品介绍更有说服力。",
            "高效沟通技巧": "SPIN 四步法：先了解现状(Situation)，挖掘痛点(Problem)，放大影响(Implication)，引出需求(Need-payoff)。问对问题，让客户自己说出需求。",
            "时间管理": "二八定律的现实应用：你 80% 的业绩来自 20% 的客户。每天早上第一件事：确认今天最可能成交的 3 个客户是谁，优先联系他们。",
            "直播设备选购指南": "一套合格的直播方案 = 相机 + 补光灯 + 麦克风 + 采集卡。预算 5k-15k 不等。租赁的优势在于可以按月升级设备，永远跑在技术最前沿。",
            "企业IT租赁市场动态": "中国 IT 设备租赁市场年增长率保持在 15-20%，中小企业是核心驱动力。租赁不只是省钱——是把 CAPEX 变成 OPEX，改善财报结构。",
            "笔记本电脑硬件知识": "选笔记本看三个关键指标：CPU 代际（决定性能上限）、内存带宽（影响多任务）、接口生态（决定了出差要不要带转接头）。忽略任何一个都会后悔。",
            "相机与摄影设备知识": "直播画质的瓶颈往往不是相机本身，是灯光。一盏好的补光灯对画面的提升，远大于你把套机换成万元机身。先投资灯光，再升级机身。",
            "团队协作": "高效团队的秘密不是没有冲突，而是冲突能被安全地表达。建立'心理安全感'——让每个人敢于说出'我不同意'，才是团队协作的起点。",
            "科技行业趋势": "AI 正在重构企业软件栈。未来的 CRM 不再只是记录工具，而是会主动建议下一步行动的 AI Copilot。拥抱 AI，不是可选项，是生存项。",
        }
        result.append({
            "id": 0, "title": topic,
            "content": evergreen.get(topic, f"关于「{topic}」的实用知识。"),
            "category": "通用知识", "source": "编辑推荐",
        })

    return ApiResponse(data=result).model_dump()
