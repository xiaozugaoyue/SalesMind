# SalesMind 项目状态 — AI 交接文档 (2026-07-10)

## 项目概述

SalesMind = Electron + React(TS) 桌面端 + FastAPI(Python) 云后端。CRM 销售管理工具。

## 环境

| 项 | 值 |
|---|-----|
| 项目路径 | `C:\Users\Administrator\SalesMind` |
| 云服务器 | `120.25.198.77`，root 用户 |
| SSH 密钥 | `~/.ssh/id_rsa_salesmind` |
| 后端路径 | `/opt/salesmind/backend/` |
| 后端服务 | `systemctl restart salesmind`（uvicorn，端口 8000，nginx 代理到 80） |
| 更新服务器 | `http://120.25.198.77/updates/latest.yml` |
| 构建命令 | `npm run vite:build:app && npm run electron:build:win` |
| 部署后端 | `scp -i ~/.ssh/id_rsa_salesmind ... root@120.25.198.77:/opt/salesmind/backend/api/` 然后 `ssh ... systemctl restart salesmind` |
| 部署更新 | `scp dist/LoveSalesWork-*-setup.exe dist/latest.yml dist/*.blockmap root@120.25.198.77:/opt/salesmind/updates/` |
| 数据库 | SQLite，路径 `/opt/salesmind/backend/salesmind.db`，WAL 模式 |
| 当前版本 | **12.1.29**（package.json） |

## 已完成（稳定的）

### 权限系统
- `backend/api/auth.py` — 统一权限模块（`get_current_user`, `require_admin`, `user_scope`, `ROLE_LEVEL`）
- 所有 API 模块从 `auth.py` 导入，不再各自实现
- 角色：admin / leader / sales

### 数据隔离
- 仪表盘 `mydashboard.py` — `_scope()` + admin 切换"我的/全公司"
- 客户管理 `customers.py` — `owner_id` 过滤
- AI 对话 `chat.py` — `user_id` 过滤
- 业绩统计 `performance_api.py` — `user_id` 过滤
- 企业查询 `enterprise.py` / `enterprise_phone.py` — 已加 auth

### 数据库
- `leads` 表（待清洗客户）— `id, company, phones(TEXT多行), douyin_id, legal_rep, address, biz_judgment, owner_id, source, status, extra_data`
- 所有主要表已有 `user_id`/`owner_id` 字段

### 前端新功能
- **仪表盘**：admin 可切换"我的/全公司"（`DashboardPage.tsx`）
- **企业查询**：左右分栏布局（`EnterprisePage.tsx`），左侧 OCR+搜索+待清洗列表，右侧结果编辑
- **待清洗客户列表**：`leadsApi` CRUD + convert to customer
- **阶段/月度目标卡片**：已重设计 UI（进度条更粗、字体更大、显示实际值）
- **客户详情**：加了录入时间、归属人、跟进记录
- **素材库**：加了文件重命名、已下载标记、打开下载文件夹
- **Tab 切换不中断**：企业查询 Tab 用 `hidden` 替代条件渲染

### 后端 API
- `POST /api/leads/` — 创建 lead
- `GET /api/leads/` — 列表（按用户过滤）
- `PUT /api/leads/{id}` — 编辑
- `DELETE /api/leads/{id}` — 删除
- `POST /api/leads/{id}/convert` — 录入客户管理

### OCR
- 服务器端 PaddleOCR 已配置：`enable_mkldnn=False`，模型缓存于 `/opt/salesmind/.paddlex/`
- 客户端 OCR 回退机制：先试 `localhost:5199`，失败走云 `/api/enterprise-phone/ocr`
- `backend/local_ocr_server.py` — 本地 OCR 服务（需 Python + paddleocr）

## 已知问题（待解决）

### 1. 企业查询采集逻辑不完整 ⚠️
**当前做法**：搜索走云 API `enterpriseApi.search()`，后端用 Playwright headless 爬风鸟。
**问题**：云服务器上 Playwright headless 容易被风鸟反爬，经常超时失败。
**query.pyw**（`D:\企业电话查询\部署包\query.pyw`）是本地的完整工作版本，用可见浏览器 + persistent context + cookie 登录。

**推荐方案**：把 query.pyw 的采集逻辑独立成一个可调用的模块，Electron 通过子进程调 Python 拿 JSON 结果。

### 2. Cookie 保存在服务端
当前 cookie 通过 Electron IPC `riskbird:get-cookies` 采集，但保存在 `userData/riskbird_cookies.json`。query.pyw 用 Playwright persistent context 自动管理。

### 3. 仪表盘时区问题
SQLite `CURRENT_TIMESTAMP` 存 UTC，Python `date.today()` 是 CST。`today_progress` 已改为用 SQLite `date('now')`，但 `_aggregate_range` 仍用 Python date。

### 4. Python 部署依赖
`local_ocr_server.py` 和 `rb_search.py` 需要 Python + paddleocr + playwright。当前没打包进安装包。`main.ts` 的 `startOcrServer()` 会尝试多个 Python 路径但找不到就静默跳过。

## 关键文件索引

```
SalesMind/
├── app/pages/
│   ├── dashboard/DashboardPage.tsx    ← 仪表盘（含"我的/全公司"切换）
│   ├── enterprise/EnterprisePage.tsx  ← 企业查询（左右分栏新 UI）
│   ├── customers/CustomerDetail.tsx   ← 客户详情（录入时间/归属人/跟进）
│   ├── performance/PerformancePage.tsx← 业绩统计
│   └── media/MediaPage.tsx            ← 素材库
├── app/lib/api.ts                     ← 前端 API 客户端（leadsApi, enterpriseApi 等）
├── app/stores/auth-store.ts           ← Zustand 认证状态
├── lib/main/main.ts                   ← Electron 主进程（干净版 v12.1.29）
├── lib/preload/preload.ts             ← Electron preload
├── backend/
│   ├── api/auth.py                    ← ★ 统一权限模块
│   ├── api/leads_api.py               ← Leads CRUD + convert
│   ├── api/mydashboard.py             ← 仪表盘数据（_scope 数据范围）
│   ├── api/customers.py               ← 客户管理（owner_id 过滤）
│   ├── api/enterprise.py              ← 企业查询搜索（风鸟）
│   ├── api/enterprise_phone.py        ← 企业电话查询（OCR/查重/记录）
│   ├── api/performance_api.py         ← 业绩统计
│   ├── api/chat.py                    ← AI 对话
│   ├── api/users.py                   ← 用户管理
│   ├── api/knowledge.py               ← 知识库
│   ├── api/products.py                ← 商品库
│   ├── api/media_api.py               ← 素材库
│   ├── local_ocr_server.py            ← 本地 OCR 服务（端口 5199）
│   ├── rb_search.py                   ← 风鸟采集 Python 脚本
│   └── database.py                    ← SQLite 建表 + 迁移
└── D:\企业电话查询\部署包\
    ├── query.pyw                      ← ★ 完整工作版本（tkinter GUI）
    └── 客户端/                         ← PaddleOCR 模型 + Playwright Chromium + config.json
```

## 部署流水线

1. 改代码 → `cd C:\Users\Administrator\SalesMind`
2. `npm run vite:build:app` → 编译 Vite
3. `npm run electron:build:win` → 打包 NSIS 安装包
4. `scp dist/LoveSalesWork-*-setup.exe dist/latest.yml dist/*.blockmap root@120.25.198.77:/opt/salesmind/updates/`
5. 改后端 → `scp backend/api/*.py root@120.25.198.77:/opt/salesmind/backend/api/`
6. `ssh root@120.25.198.77 "systemctl restart salesmind"`（**部署后必须清 .pyc 缓存**：`find /opt/salesmind/backend -name '*.pyc' -delete`）
7. 客户端关掉重开 → 自动检测更新
