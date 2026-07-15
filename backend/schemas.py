"""Request and response schemas for SalesMind API."""

from pydantic import BaseModel, Field
from typing import Optional, Any
from datetime import datetime


# ── Unified Response ──
class ApiResponse(BaseModel):
    code: int = 0
    message: str = "success"
    data: Any = None


class PaginatedData(BaseModel):
    items: list
    total: int
    page: int
    page_size: int


# ── Customer Schemas ──
class CustomerCreate(BaseModel):
    name: str
    phone: Optional[str] = None
    company: Optional[str] = None
    position: Optional[str] = None
    gender: Optional[str] = None
    is_decision_maker: bool = False
    source: Optional[str] = None
    requirement: Optional[str] = None
    douyin_id: Optional[str] = None
    xiaohongshu_id: Optional[str] = None
    wechat_id: Optional[str] = None
    city: Optional[str] = None
    company_size: Optional[str] = None
    proficiency: Optional[str] = None
    communication_style: Optional[str] = None
    tags: Optional[str] = "[]"
    pool: str = "private"
    owner_id: Optional[int] = None


class CustomerUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    company: Optional[str] = None
    position: Optional[str] = None
    gender: Optional[str] = None
    is_decision_maker: Optional[bool] = None
    source: Optional[str] = None
    requirement: Optional[str] = None
    douyin_id: Optional[str] = None
    xiaohongshu_id: Optional[str] = None
    wechat_id: Optional[str] = None
    city: Optional[str] = None
    company_size: Optional[str] = None
    proficiency: Optional[str] = None
    communication_style: Optional[str] = None
    grade: Optional[str] = None
    profile: Optional[str] = None
    tags: Optional[str] = None
    pool: Optional[str] = None
    extra_data: Optional[str] = None
    # Extra fields stored in extra_data JSON — accepted as top-level keys
    stage: Optional[str] = None
    next_follow_up: Optional[str] = None
    estimated_amount: Optional[str] = None
    estimated_close_date: Optional[str] = None
    favorite: Optional[str] = None


class GradeRequest(BaseModel):
    customer_id: int


class ProfileRequest(BaseModel):
    customer_id: int


class TagsRequest(BaseModel):
    tags: str


# ── Batch Operation Schemas ──
class BatchUpdateRequest(BaseModel):
    customer_ids: list[int]
    stage: str = ""
    tags: str = ""
    owner_id: int = 0


class BatchDeleteRequest(BaseModel):
    customer_ids: list[int]


class BatchPoolRequest(BaseModel):
    customer_ids: list[int]
    pool: str = "public"


class PoolRequest(BaseModel):
    pool: str  # "private" | "public"


# ── Chat Schemas ──
class ConversationCreate(BaseModel):
    customer_id: int
    title: Optional[str] = None
    context: Optional[str] = "{}"


class MessageCreate(BaseModel):
    conversation_id: int
    role: str = "user"
    content: str


class MessageEdit(BaseModel):
    content: str


class RegenerateRequest(BaseModel):
    message_id: int


class StatusUpdate(BaseModel):
    status: str  # active, hung_up, won, lost


# ── Knowledge Schemas ──
class KnowledgeCreate(BaseModel):
    title: str
    content: str
    category: str = ""
    tags: str = "[]"
    team_id: int = 1
    file_url: str = ""


class KnowledgeUpdate(BaseModel):
    title: Optional[str] = None
    content: Optional[str] = None
    category: Optional[str] = None
    tags: Optional[str] = None
    file_url: Optional[str] = None


class KnowledgeSearch(BaseModel):
    query: str
    top_k: int = 5


# ── Product Schemas ──
class ProductCreate(BaseModel):
    name: str
    category: str = ""
    specs: str = "{}"
    price: float = 0
    monthly_rental_original: float = 0
    monthly_rental_manager: float = 0
    monthly_rental_promo: float = 0
    description: str = ""
    image_urls: str = "[]"
    detailed_specs: str = "{}"
    use_cases: str = "[]"


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    specs: Optional[str] = None
    price: Optional[float] = None
    monthly_rental_original: Optional[float] = None
    monthly_rental_manager: Optional[float] = None
    monthly_rental_promo: Optional[float] = None
    description: Optional[str] = None
    image_urls: Optional[str] = None
    detailed_specs: Optional[str] = None
    use_cases: Optional[str] = None


# ── Quote Schemas ──
class QuoteItemInput(BaseModel):
    product_id: int
    product_name: str = ""
    specs: str = "{}"
    monthly_rental_price: float = 0
    price_tier: str = "original"
    rental_period: int = 3
    quantity: int = 1
    subtotal: float = 0


class QuoteCreate(BaseModel):
    title: str = ""
    customer_id: Optional[int] = None
    company_name: str = ""
    quoter_name: str = ""
    contact_info: str = ""
    quote_date: str = ""
    items: list[QuoteItemInput]


class QuoteUpdate(BaseModel):
    title: Optional[str] = None
    company_name: Optional[str] = None
    quoter_name: Optional[str] = None
    contact_info: Optional[str] = None
    items: Optional[list[QuoteItemInput]] = None


# ── Follow-up Schemas ──
class FollowUpCreate(BaseModel):
    customer_id: int
    reminder_time: str
    note: Optional[str] = None
    operator: Optional[str] = ''
    type: Optional[str] = ''


class FollowUpUpdate(BaseModel):
    reminder_time: Optional[str] = None
    status: Optional[str] = None
    note: Optional[str] = None
    operator: Optional[str] = None
    type: Optional[str] = None


class SnoozeRequest(BaseModel):
    minutes: int = 30


# ── Enterprise Schemas ──
class EnterpriseSearch(BaseModel):
    company_name: str


class EnterpriseImport(BaseModel):
    name: str
    phone: Optional[str] = None
    address: Optional[str] = None
    owner_name: Optional[str] = None
    douyin_id: Optional[str] = None
    biz_judgment: Optional[str] = None


# ── User Schemas ──
class LoginRequest(BaseModel):
    email: str
    password: str


class UserUpdate(BaseModel):
    name: Optional[str] = None
    avatar: Optional[str] = None
    signature: Optional[str] = None
