from datetime import datetime
from uuid import UUID
from pydantic import BaseModel
from decimal import Decimal

class HouseholdCreate(BaseModel):
    name: str
    display_name: str


class HouseholdOut(BaseModel):
    id: UUID
    name: str
    created_at: datetime

class MemberOut(BaseModel):
    id: UUID
    household_id: UUID
    display_name: str
    is_admin: bool
    joined_at: datetime
    firebase_uid: str 
    left_at: datetime | None = None

class InviteCreate(BaseModel):
    invited_name: str | None = None

class InviteOut(BaseModel):
    code: str
    expires_at: datetime
    invited_name: str | None = None

class InviteAccept(BaseModel):
    display_name: str

class BalanceOut(BaseModel):
    from_member_id: UUID
    to_member_id: UUID
    amount: Decimal

class OutstandingDebtItem(BaseModel):
    source: str
    name: str
    share_amount: Decimal

class OutstandingDebtOut(BaseModel):
    total: Decimal
    items: list[OutstandingDebtItem]

class SettlementCreate(BaseModel):
    from_member_id: UUID
    to_member_id: UUID  
    amount: Decimal