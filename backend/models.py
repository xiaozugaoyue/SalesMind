"""Pydantic models for SalesMind data structures."""

from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime


# ── User ──
class UserBase(BaseModel):
    name: str
    role: str = "sales"
    team_id: int = 1
    avatar: Optional[str] = None
    email: Optional[str] = None


class User(UserBase):
    id: int
    created_at: datetime
    updated_at: datetime


# ── Customer ──
class CustomerBase(BaseModel):
    name: str
    phone: Optional[str] = None
    company: Optional[str] = None
    position: Optional[str] = None
    grade: str = "C"
    profile: Optional[str] = None
    tags: str = "[]"
    pool: str = "private"
    owner_id: Optional[int] = None
    extra_data: str = "{}"


class Customer(CustomerBase):
    id: int
    created_at: datetime
    updated_at: datetime


# ── Conversation ──
class ConversationBase(BaseModel):
    customer_id: int
    title: str
    status: str = "active"
    context: str = "{}"


class Conversation(ConversationBase):
    id: int
    created_at: datetime
    updated_at: datetime


# ── Message ──
class MessageBase(BaseModel):
    conversation_id: int
    role: str
    content: str


class Message(MessageBase):
    id: int
    edited: int = 0
    created_at: datetime


# ── Follow-up ──
class FollowUpBase(BaseModel):
    customer_id: int
    reminder_time: str
    status: str = "pending"
    note: Optional[str] = None


class FollowUp(FollowUpBase):
    id: int
    created_at: datetime


# ── Product ──
class ProductBase(BaseModel):
    name: str
    category: str = ""
    specs: str = "{}"
    price: float = 0
    description: str = ""
    extra_data: str = "{}"


class Product(ProductBase):
    id: int
    created_at: datetime
    updated_at: datetime


# ── Knowledge ──
class KnowledgeBase(BaseModel):
    title: str
    content: str
    category: str = ""
    tags: str = "[]"
    team_id: int = 1
    extra_data: str = "{}"


class Knowledge(KnowledgeBase):
    id: int
    created_at: datetime
    updated_at: datetime


# ── Audit ──
class AuditLog(BaseModel):
    id: int
    user_id: Optional[int]
    action: str
    entity_type: str
    entity_id: Optional[int]
    details: str
    created_at: datetime
