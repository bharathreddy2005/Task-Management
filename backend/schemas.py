"""
Iryax TMS - Pydantic Schemas
"""

from pydantic import BaseModel, EmailStr, Field, model_validator, field_serializer
from datetime import datetime, timezone
from typing import Optional, List, Any
from models import (
    ConversationType, TaskStatus, TaskPriority,
    FollowupStatus, NotificationType, EmployeeRole
)

def serialize_utc_datetime(dt: Optional[datetime]) -> Optional[str]:
    if dt is None:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


# ─────────────────────────── TOKEN ───────────────────────────

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"

class TokenData(BaseModel):
    employee_id: Optional[int] = None


# ─────────────────────────── EMPLOYEE ────────────────────────

class EmployeeBase(BaseModel):
    username: str
    full_name: str
    email: str
    role: EmployeeRole = EmployeeRole.employee
    avatar_url: Optional[str] = None
    team_id: Optional[int] = None

class EmployeeCreate(EmployeeBase):
    password: str

class EmployeeUpdate(BaseModel):
    full_name: Optional[str] = None
    email: Optional[str] = None
    avatar_url: Optional[str] = None
    team_id: Optional[int] = None
    role: Optional[EmployeeRole] = None

class EmployeeOut(EmployeeBase):
    id: int
    is_online: bool
    last_seen: Optional[datetime]
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}

class EmployeeShort(BaseModel):
    id: int
    username: str
    full_name: str
    avatar_url: Optional[str] = None
    is_online: bool

    model_config = {"from_attributes": True}


# ─────────────────────────── TEAM ────────────────────────────

class TeamBase(BaseModel):
    name: str
    description: Optional[str] = None
    team_lead_id: Optional[int] = None

class TeamCreate(TeamBase):
    pass

class TeamUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    team_lead_id: Optional[int] = None

class TeamOut(TeamBase):
    id: int
    created_at: datetime
    members: List[EmployeeShort] = []

    model_config = {"from_attributes": True}

class TeamShort(BaseModel):
    id: int
    name: str

    model_config = {"from_attributes": True}


# ─────────────────────────── MEETINGS ─────────────────────────

class MeetingCreate(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    starts_at: datetime
    duration_minutes: int = Field(default=45, ge=5, le=480)
    attendee_ids: List[int] = Field(default_factory=list)


class MeetingOut(BaseModel):
    id: int
    title: str
    organizer_id: int
    starts_at: datetime
    duration_minutes: int
    attendees: List[EmployeeShort] = []

    model_config = {"from_attributes": True}

    @field_serializer("starts_at", check_fields=False)
    def serialize_starts_at(self, dt: Optional[datetime], _info):
        return serialize_utc_datetime(dt)

    @model_validator(mode="before")
    @classmethod
    def unwrap_attendees(cls, data: Any) -> Any:
        raw = getattr(data, "attendees", None) if not isinstance(data, dict) else data.get("attendees")
        if raw is not None:
            if isinstance(raw, list):
                attendees = []
                for item in raw:
                    if hasattr(item, "employee"):
                        if item.employee is not None:
                            attendees.append(item.employee)
                    elif item is not None:
                        attendees.append(item)
            else:
                attendees = []

            if isinstance(data, dict):
                data = dict(data)
                data["attendees"] = attendees
                return data
            elif hasattr(data, "__dict__"):
                data.__dict__["attendees"] = attendees
        return data


# ─────────────────────────── CONVERSATION ────────────────────

class ConversationCreate(BaseModel):
    type: ConversationType = ConversationType.direct
    name: Optional[str] = None
    description: Optional[str] = None
    member_ids: List[int] = []
    team_id: Optional[int] = None
    task_id: Optional[int] = None

class ConversationUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    member_ids: Optional[List[int]] = None

class ConversationOut(BaseModel):
    id: int
    type: ConversationType
    name: Optional[str]
    description: Optional[str]
    avatar_url: Optional[str] = None
    team_id: Optional[int]
    task_id: Optional[int]
    created_by_id: Optional[int]
    created_at: datetime
    updated_at: datetime
    members: List[EmployeeShort] = []

    model_config = {"from_attributes": True}

    @field_serializer("created_at", "updated_at", check_fields=False)
    def serialize_dts(self, dt: Optional[datetime], _info):
        return serialize_utc_datetime(dt)

    @model_validator(mode='before')
    @classmethod
    def unwrap_members(cls, data: Any) -> Any:
        """ConversationMember ORM objects → EmployeeShort-compatible dicts."""
        if hasattr(data, 'members'):
            raw_members = getattr(data, 'members', []) or []
            unwrapped = []
            for m in raw_members:
                emp = getattr(m, 'employee', None)
                if emp is not None and hasattr(emp, 'username'):
                    unwrapped.append(emp)
                elif hasattr(m, 'username'):
                    unwrapped.append(m)
            if isinstance(data, dict):
                data['members'] = unwrapped
            elif hasattr(data, '__dict__'):
                data.__dict__['members'] = unwrapped
        return data


class ConversationShort(BaseModel):
    id: int
    type: ConversationType
    name: Optional[str]
    avatar_url: Optional[str]
    updated_at: datetime

    model_config = {"from_attributes": True}


# ─────────────────────────── MESSAGE ─────────────────────────

class MessageCreate(BaseModel):
    content: Optional[str] = Field(default=None, max_length=10000)
    conversation_id: Optional[int] = None  # Provided via URL path, optional in body
    attachment_url: Optional[str] = None
    attachment_name: Optional[str] = None
    attachment_type: Optional[str] = None
    idempotency_key: Optional[str] = Field(default=None, max_length=200)

class MessageOut(BaseModel):
    task_id: Optional[int] = None
    read_by: List[int] = Field(default_factory=list)
    id: int
    conversation_id: int
    sender_id: int
    content: Optional[str]
    attachment_url: Optional[str]
    attachment_name: Optional[str]
    attachment_type: Optional[str]
    is_ai_message: bool
    created_at: datetime
    is_deleted: bool
    sender: Optional[EmployeeShort] = None

    model_config = {"from_attributes": True}

    @field_serializer("created_at", check_fields=False)
    def serialize_created_at(self, dt: Optional[datetime], _info):
        return serialize_utc_datetime(dt)


# ─────────────────────────── MESSAGE READ ────────────────────

class MessageReadOut(BaseModel):
    id: int
    message_id: int
    employee_id: int
    read_at: datetime

    model_config = {"from_attributes": True}


# ─────────────────────────── TASK ────────────────────────────

class TaskCreate(BaseModel):
    title: str
    description: Optional[str] = None
    status: Optional[TaskStatus] = TaskStatus.pending
    priority: TaskPriority = TaskPriority.medium
    assignee_id: Optional[int] = None
    team_id: Optional[int] = None
    due_date: Optional[datetime] = None
    tags: Optional[List[str]] = None

    @model_validator(mode='before')
    @classmethod
    def normalize_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            p = data.get("priority")
            if isinstance(p, str):
                p_lower = p.strip().lower()
                if p_lower in ("urgent", "critical"):
                    data["priority"] = TaskPriority.critical
                elif p_lower in ("high", "medium", "low"):
                    data["priority"] = TaskPriority(p_lower)

            s = data.get("status")
            if isinstance(s, str):
                s_lower = s.strip().lower()
                if s_lower in ("todo", "pending"):
                    data["status"] = TaskStatus.pending
                elif s_lower in ("in_progress", "inprogress"):
                    data["status"] = TaskStatus.in_progress
                elif s_lower in ("completed", "done"):
                    data["status"] = TaskStatus.completed
                elif s_lower == "blocked":
                    data["status"] = TaskStatus.blocked
                elif s_lower == "cancelled":
                    data["status"] = TaskStatus.cancelled
        return data

class TaskUpdate(BaseModel):
    is_exempt: Optional[bool] = None
    title: Optional[str] = None
    description: Optional[str] = None
    status: Optional[TaskStatus] = None
    priority: Optional[TaskPriority] = None
    assignee_id: Optional[int] = None
    team_id: Optional[int] = None
    due_date: Optional[datetime] = None
    is_blocked: Optional[bool] = None
    blocked_reason: Optional[str] = None
    expected_completion: Optional[datetime] = None

    @model_validator(mode='before')
    @classmethod
    def normalize_fields(cls, data: Any) -> Any:
        if isinstance(data, dict):
            p = data.get("priority")
            if isinstance(p, str):
                p_lower = p.strip().lower()
                if p_lower in ("urgent", "critical"):
                    data["priority"] = TaskPriority.critical
                elif p_lower in ("high", "medium", "low"):
                    data["priority"] = TaskPriority(p_lower)

            s = data.get("status")
            if isinstance(s, str):
                s_lower = s.strip().lower()
                if s_lower in ("todo", "pending"):
                    data["status"] = TaskStatus.pending
                elif s_lower in ("in_progress", "inprogress"):
                    data["status"] = TaskStatus.in_progress
                elif s_lower in ("completed", "done"):
                    data["status"] = TaskStatus.completed
                elif s_lower == "blocked":
                    data["status"] = TaskStatus.blocked
                elif s_lower == "cancelled":
                    data["status"] = TaskStatus.cancelled
        return data

class TaskOut(BaseModel):
    is_escalated: bool = False
    escalation_tier: Optional[str] = None
    is_exempt: bool = False
    source_conversation_id: Optional[int] = None
    conversation_id: Optional[int] = None
    id: int
    title: str
    description: Optional[str]
    status: TaskStatus
    priority: TaskPriority
    assignee_id: Optional[int]
    creator_id: int
    team_id: Optional[int]
    due_date: Optional[datetime]
    completed_at: Optional[datetime]
    is_blocked: bool
    blocked_reason: Optional[str]
    expected_completion: Optional[datetime]
    acceptance_status: Optional[str] = "accepted"
    rejection_reason: Optional[str] = None
    accepted_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
    assignee: Optional[EmployeeShort] = None
    creator: Optional[EmployeeShort] = None

    model_config = {"from_attributes": True}

    @field_serializer("due_date", "completed_at", "expected_completion", "accepted_at", "created_at", "updated_at", check_fields=False)
    def serialize_dts(self, dt: Optional[datetime], _info):
        return serialize_utc_datetime(dt)

class TaskRejectRequest(BaseModel):
    reason: str

class ConvertToTask(BaseModel):
    message_id: int
    title: Optional[str] = None       # override extracted title
    assignee_id: Optional[int] = None
    due_date: Optional[datetime] = None
    priority: TaskPriority = TaskPriority.medium


# ─────────────────────────── TASK EVENT ──────────────────────

class TaskEventOut(BaseModel):
    id: int
    task_id: int
    event_type: str
    payload: Optional[str]
    actor_id: Optional[int]
    occurred_at: datetime

    model_config = {"from_attributes": True}


# ─────────────────────────── AI POLICY ───────────────────────

class AIPolicyCreate(BaseModel):
    response_grace_minutes: int = Field(default=60, ge=1, le=10080)
    admin_escalation_delay_minutes: int = Field(default=60, ge=1, le=10080)
    is_active: bool = True
    name: str
    description: Optional[str] = None
    reminder_minutes_before: int = Field(default=60, ge=1, le=10080)
    followup_interval_minutes: int = Field(default=15, ge=1, le=10080)
    max_followups: int = Field(default=3, ge=0, le=20)
    escalate_after_followups: int = Field(default=2, ge=1, le=20)
    can_send_reminders: bool = True
    can_analyze_replies: bool = True
    can_escalate_to_lead: bool = True
    can_escalate_to_admin: bool = False
    can_mark_blocked: bool = False

class AIPolicyOut(AIPolicyCreate):
    id: int
    is_active: bool
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


# ─────────────────────────── AI FOLLOWUP ─────────────────────

class AIFollowupOut(BaseModel):
    attempt_count: int = 0
    last_error: Optional[str] = None
    id: int
    task_id: int
    conversation_id: Optional[int]
    trigger_type: str
    followup_number: int
    status: FollowupStatus
    extracted_reason: Optional[str]
    extracted_expected_completion: Optional[datetime]
    response_sentiment: Optional[str]
    scheduled_at: datetime
    sent_at: Optional[datetime]
    responded_at: Optional[datetime]
    created_at: datetime

    model_config = {"from_attributes": True}


# ─────────────────────────── AI ACTIVITY LOG ─────────────────

class AIActivityLogOut(BaseModel):
    id: int
    action: str
    task_id: Optional[int]
    employee_id: Optional[int]
    followup_id: Optional[int]
    details: Optional[str]
    rule_applied: Optional[str]
    agent_model: Optional[str]
    created_at: datetime

    model_config = {"from_attributes": True}


# ─────────────────────────── NOTIFICATION ────────────────────

class NotificationOut(BaseModel):
    id: int
    employee_id: int
    type: NotificationType
    title: str
    body: Optional[str]
    conversation_id: Optional[int]
    task_id: Optional[int]
    message_id: Optional[int]
    is_read: bool
    created_at: datetime
    read_at: Optional[datetime]

    model_config = {"from_attributes": True}

    @field_serializer("created_at", "read_at", check_fields=False)
    def serialize_dts(self, dt: Optional[datetime], _info):
        return serialize_utc_datetime(dt)


# ─────────────────────────── WEBSOCKET EVENTS ────────────────

class WSEvent(BaseModel):
    """Base WebSocket event envelope."""
    event: str        # e.g. "message.new", "typing.start", "presence.update"
    data: dict
