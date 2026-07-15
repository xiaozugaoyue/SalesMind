"""AI Provider abstraction layer for SalesMind.

Supports OpenAI-compatible APIs (Tongyi Qianwen, DeepSeek, Ollama, etc.).
Configure via environment variables:
    AI_API_KEY, AI_BASE_URL, AI_MODEL
"""

import os
import json
import httpx
from typing import Optional

# Read from settings.json first, fall back to env vars
import os, json
_settings = {}
_settings_path = os.path.join(os.path.dirname(__file__), 'settings.json')
if os.path.exists(_settings_path):
    try:
        with open(_settings_path, 'r', encoding='utf-8') as f:
            _settings = json.load(f)
    except: pass

def _get_cfg(prefix):
    """Get API config for a specific model slot."""
    return {
        "api_key": os.getenv(f"{prefix}_API_KEY") or _settings.get(f"{prefix}_api_key") or "",
        "base_url": os.getenv(f"{prefix}_BASE_URL") or _settings.get(f"{prefix}_base_url") or "https://api.openai.com/v1",
        "model": os.getenv(f"{prefix}_MODEL") or _settings.get(f"{prefix}_model") or "gpt-4o-mini",
    }

CHAT_CFG = _get_cfg("chat")
ANALYZE_CFG = _get_cfg("analyze")
KNOWLEDGE_CFG = _get_cfg("knowledge")

SALES_SYSTEM_PROMPT = """你是一名专业销售顾问，你的任务是帮助销售人员与客户进行高效沟通。

你的回复风格：
- 专业、真诚、以客户为中心
- 简洁有力，不啰嗦
- 善于倾听客户需求，针对性推荐
- 遇到价格等敏感问题时，先强调价值再谈价格
- 保持积极但不激进

当提供知识库上下文时，请结合其中的信息来增强你的回复。
当提供客户画像时，请根据客户特征调整你的沟通风格。"""


class AIProvider:
    """Unified AI calling interface."""

    def __init__(self, api_key: str = "", base_url: str = "", model: str = ""):
        self.api_key = api_key or "sk-your-api-key"
        self.base_url = base_url or "https://api.openai.com/v1"
        self.model = model or "gpt-4o-mini"

    async def _chat_completion(self, messages: list[dict], max_tokens: int = 1024) -> str:
        """Make a chat completion request to the AI API."""
        url = f"{self.base_url}/chat/completions"
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }
        payload = {
            "model": self.model,
            "messages": messages,
            "max_tokens": max_tokens,
            "temperature": 0.7,
        }
        async with httpx.AsyncClient(timeout=30.0) as client:
            try:
                resp = await client.post(url, headers=headers, json=payload)
                resp.raise_for_status()
                data = resp.json()
                return data["choices"][0]["message"]["content"]
            except Exception as e:
                return f"[AI Error: {str(e)}]"

    async def generate_opening(self, client_info: dict) -> str:
        """Generate an opening message for a new client."""
        messages = [
            {"role": "system", "content": SALES_SYSTEM_PROMPT},
            {"role": "user", "content": f"""请为以下客户生成一段开场白。这是第一次联系，要简短有力，建立信任感。

客户信息：
- 姓名：{client_info.get('name', '未知')}
- 公司：{client_info.get('company', '未知')}
- 职位：{client_info.get('position', '未知')}
- 电话：{client_info.get('phone', '未知')}

要求：2-3句话，表明身份和来意，留下好的第一印象。"""},
        ]
        return await self._chat_completion(messages)

    async def generate_reply(
        self,
        user_message: str,
        conversation_history: list[dict],
        knowledge_context: str = "",
        customer_profile: str = "",
        product_context: str = "",
    ) -> str:
        """Generate a reply message based on full context."""
        system_parts = [SALES_SYSTEM_PROMPT]
        if knowledge_context:
            system_parts.append(f"\n\n【知识库参考】\n{knowledge_context}")
        if customer_profile:
            system_parts.append(f"\n\n【客户画像】\n{customer_profile}")
        if product_context:
            system_parts.append(f"\n\n【相关商品】\n{product_context}")

        messages = [{"role": "system", "content": "\n".join(system_parts)}]
        # Add recent conversation history (last 20 messages)
        messages.extend(conversation_history[-20:])
        messages.append({"role": "user", "content": user_message})

        return await self._chat_completion(messages, max_tokens=512)

    async def generate_profile(self, conversation_history: list[dict]) -> dict:
        """Generate a customer profile from conversation history."""
        history_text = "\n".join(
            f"{m['role']}: {m['content']}" for m in conversation_history
        )
        messages = [
            {"role": "system", "content": """你是一名客户分析专家。请根据对话历史分析客户特征。
返回JSON格式（只返回JSON，不要其他内容）：
{
  "summary": "客户特征一句话总结",
  "style": "客户沟通风格",
  "concerns": ["关注点1", "关注点2"],
  "objections": ["抗拒点1"],
  "strategy": "建议跟进策略",
  "personality": "性格特点"
}"""},
            {"role": "user", "content": f"对话历史：\n{history_text}"},
        ]
        response = await self._chat_completion(messages, max_tokens=512)
        try:
            # Extract JSON from response
            start = response.find("{")
            end = response.rfind("}") + 1
            if start >= 0 and end > start:
                return json.loads(response[start:end])
        except json.JSONDecodeError:
            pass
        return {"summary": response, "style": "", "concerns": [], "objections": [], "strategy": "", "personality": ""}

    async def auto_grade(self, profile: str, history_text: str) -> tuple[str, str]:
        """Grade a customer A/B/C/D based on profile and conversation history."""
        messages = [
            {"role": "system", "content": """根据客户画像和对话历史，评估客户成交概率，给出等级。
A级：高意向，本周可成交（明确购买意向、询问价格和采购流程）
B级：有兴趣，需跟进（积极回应但还想对比）
C级：潜在客户，需培育（有基本需求但暂无急迫性）
D级：暂时无意向（明确拒绝、不回复、或只是看看）

返回格式（只返回JSON）：
{"grade": "A", "reason": "客户已明确表示这周要购买，正在询问付款方式"}"""},
            {"role": "user", "content": f"客户画像：{profile}\n\n对话历史：{history_text}"},
        ]
        response = await self._chat_completion(messages, max_tokens=256)
        try:
            start = response.find("{")
            end = response.rfind("}") + 1
            if start >= 0 and end > start:
                data = json.loads(response[start:end])
                return data.get("grade", "C"), data.get("reason", "")
        except json.JSONDecodeError:
            pass
        return "C", response

    async def suggest_followup(self, conversation_history: list[dict]) -> str:
        """Generate a follow-up suggestion."""
        history_text = "\n".join(
            f"{m['role']}: {m['content']}" for m in conversation_history[-10:]
        )
        messages = [
            {"role": "system", "content": "根据对话历史，生成一段跟进话术建议。简洁有力，推动下一步行动。"},
            {"role": "user", "content": f"对话历史：\n{history_text}"},
        ]
        return await self._chat_completion(messages, max_tokens=256)

    async def search_relevant_knowledge(self, query: str, knowledge_items: list[dict]) -> list[dict]:
        """Use AI to rank knowledge items by relevance to the query."""
        if not knowledge_items:
            return []
        items_text = "\n---\n".join(
            f"[{i}] {item['title']}: {item['content'][:200]}"
            for i, item in enumerate(knowledge_items[:10])
        )
        messages = [
            {"role": "system", "content": "从以下知识库中选出与查询最相关的项目。返回JSON数组，包含项目索引号。最多3个。只返回JSON。"},
            {"role": "user", "content": f"查询：{query}\n\n知识库：\n{items_text}"},
        ]
        response = await self._chat_completion(messages, max_tokens=128)
        try:
            start = response.find("[")
            end = response.rfind("]") + 1
            if start >= 0 and end > start:
                indices = json.loads(response[start:end])
                return [knowledge_items[i] for i in indices if 0 <= i < len(knowledge_items)]
        except (json.JSONDecodeError, IndexError):
            pass
        return knowledge_items[:3]

    async def simulate_customer(self, system_prompt: str, user_message: str, history: list[dict] | None = None) -> str:
        """Simulate a customer for sales training. Uses the provided system prompt as the customer role."""
        messages = [{"role": "system", "content": system_prompt}]
        if history:
            messages.extend(history)
        messages.append({"role": "user", "content": user_message})
        return await self._chat_completion(messages, max_tokens=256)


# Global instances for each role
chat_ai = AIProvider(CHAT_CFG["api_key"], CHAT_CFG["base_url"], CHAT_CFG["model"])
analyze_ai = AIProvider(ANALYZE_CFG["api_key"], ANALYZE_CFG["base_url"], ANALYZE_CFG["model"])
knowledge_ai = AIProvider(KNOWLEDGE_CFG["api_key"], KNOWLEDGE_CFG["base_url"], KNOWLEDGE_CFG["model"])

# Backward compat
ai_provider = chat_ai
