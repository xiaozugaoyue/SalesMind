"""FastAPI application entry point for SalesMind backend."""

from dotenv import load_dotenv
load_dotenv()

import os
import json
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.database import init_db
from backend.api import (
    customers,
    chat,
    knowledge,
    products,
    quotes,
    followups,
    enterprise,
    enterprise_phone, riskbird_auth,
    leads_api,
    dashboard,
    users, user_profile,
    audit,
    admin,
    ranking,
    commission,
    mydashboard,
    analytics,
    daily_knowledge,
    settings_api,
    export_api,
    activity,
    search_api,
    share_api,
    cards_api,
    media_api,
    performance_api,
)
from backend.scheduler import start_scheduler


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup and shutdown events."""
    init_db()
    start_scheduler()
    print("[OK] SalesMind backend started")
    yield


app = FastAPI(
    title="Love SalesWork API",
    description="Love SalesWork — AI 智能销售助手后端服务",
    version="1.0.0",
    lifespan=lifespan,
)

# CORS - allow Electron renderer and dev server
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routers
app.include_router(customers.router, prefix="/api/customers", tags=["客户管理"])
app.include_router(chat.router, prefix="/api/chat", tags=["AI 对话"])
app.include_router(knowledge.router, prefix="/api/knowledge", tags=["知识库"])
app.include_router(products.router, prefix="/api/products", tags=["设备租赁"])
app.include_router(quotes.router, prefix="/api/quotes", tags=["报价单"])
app.include_router(followups.router, prefix="/api/followups", tags=["跟进提醒"])
app.include_router(enterprise.router, prefix="/api/enterprise", tags=["企业查询"])
app.include_router(enterprise_phone.router, prefix="/api/enterprise-phone", tags=["企业电话查询"])
app.include_router(riskbird_auth.router, prefix="/api/enterprise-phone", tags=["风鸟登录"])
app.include_router(riskbird_auth.router, prefix="/api/riskbird", tags=["风鸟配置"])
app.include_router(leads_api.router, prefix="/api/leads", tags=["待清洗客户"])
app.include_router(dashboard.router, prefix="/api/dashboard", tags=["数据看板"])
app.include_router(users.router, prefix="/api/users", tags=["用户管理"])
app.include_router(audit.router, prefix="/api/audit", tags=["操作日志"])
app.include_router(admin.router, prefix="/api/admin", tags=["管理后台"])
app.include_router(ranking.router, prefix="/api/ranking", tags=["排行榜"])
app.include_router(commission.router, prefix="/api/commission", tags=["提成计算"])
app.include_router(mydashboard.router, prefix="/api/my-dashboard", tags=["个人仪表盘"])
app.include_router(analytics.router, prefix="/api/analytics", tags=["数据分析"])
app.include_router(daily_knowledge.router, prefix="/api/daily", tags=["每日知识"])
app.include_router(settings_api.router, prefix="/api/settings", tags=["系统配置"])
app.include_router(export_api.router, prefix="/api/export", tags=["数据导出"])
app.include_router(activity.router, prefix="/api/activity", tags=["活动动态"])
app.include_router(search_api.router, prefix="/api/search", tags=["全局搜索"])
app.include_router(share_api.router, prefix="/api/share", tags=["灵感共享"])
app.include_router(cards_api.router, prefix="/api/cards", tags=["名片共享"])
app.include_router(media_api.router, prefix="/api/media", tags=["素材库"])
app.include_router(performance_api.router, prefix="/api/performance", tags=["业绩统计"])


@app.get("/api/health")
def health_check():
    return {"code": 0, "message": "ok", "data": None}


@app.get("/api/ai-test")
def ai_test():
    """Test AI connectivity."""
    from backend.ai_provider import ai_provider
    import asyncio
    try:
        result = asyncio.new_event_loop().run_until_complete(
            ai_provider._chat_completion([{"role": "user", "content": "Say hello in Chinese"}], max_tokens=50)
        )
        return {"code": 0, "message": "AI connected", "data": {"response": result}}
    except Exception as e:
        return {"code": 5000, "message": f"AI error: {str(e)}", "data": None}


if __name__ == "__main__":
    import uvicorn
    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("backend.main:app", host=host, port=port, reload=True)
