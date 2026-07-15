"""Settings API — simple OpenAI-compatible AI config."""

import json, os, httpx
from fastapi import APIRouter
from pydantic import BaseModel
from backend.schemas import ApiResponse

router = APIRouter()
SETTINGS_FILE = os.path.join(os.path.dirname(__file__), '..', 'settings.json')

DEFAULT = {
    "chat_base_url": "https://api.deepseek.com/v1", "chat_api_key": "", "chat_model": "deepseek-chat",
    "analyze_base_url": "https://api.deepseek.com/v1", "analyze_api_key": "", "analyze_model": "deepseek-chat",
    "knowledge_base_url": "https://api.deepseek.com/v1", "knowledge_api_key": "", "knowledge_model": "deepseek-chat",
}

def read_settings():
    if os.path.exists(SETTINGS_FILE):
        with open(SETTINGS_FILE, 'r', encoding='utf-8') as f:
            data = json.load(f)
            for k, v in DEFAULT.items():
                if k not in data: data[k] = v
            return data
    return dict(DEFAULT)

def write_settings(data):
    with open(SETTINGS_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

@router.get("/ai")
def get_ai_settings():
    return ApiResponse(data=read_settings()).model_dump()

class AiConfigUpdate(BaseModel):
    chat_base_url: str = ""
    chat_api_key: str = ""
    chat_model: str = ""
    analyze_base_url: str = ""
    analyze_api_key: str = ""
    analyze_model: str = ""
    knowledge_base_url: str = ""
    knowledge_api_key: str = ""
    knowledge_model: str = ""

@router.put("/ai")
def update_ai_settings(body: AiConfigUpdate):
    s = read_settings()
    for k, v in body.model_dump().items():
        if v: s[k] = v
    write_settings(s)
    return ApiResponse(data=s, message="已保存，重启后端生效").model_dump()

class FetchRequest(BaseModel):
    api_key: str
    base_url: str

@router.post("/ai/fetch-models")
def fetch_models(body: FetchRequest):
    url = body.base_url.rstrip('/') + "/models"
    try:
        resp = httpx.get(url, headers={"Authorization": f"Bearer {body.api_key}"}, timeout=10.0)
        if resp.status_code == 200:
            data = resp.json()
            models = [m["id"] for m in data.get("data", []) if m.get("id")]
            models.sort()
            return ApiResponse(data=models[:200]).model_dump()
        return ApiResponse(data=[], message=f"HTTP {resp.status_code}: {resp.text[:200]}").model_dump()
    except Exception as e:
        return ApiResponse(data=[], message=str(e)).model_dump()
