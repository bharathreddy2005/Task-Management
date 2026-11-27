"""
Iryax TMS - Database Models
Covers: employees, teams, conversations, messages, tasks, AI agent tables, notifications
"""

from sqlalchemy import (
    Column, Integer, String, Boolean, ForeignKey,
    DateTime, Text, Enum, UniqueConstraint, Index, text
)
from sqlalchemy.orm import relationship
from datetime import datetime, timezone
import enum

from database import Base


# ─────────────────────────── ENUMS ───────────────────────────

class ConversationType(str, enum.Enum):
    direct = "direct"
    group = "group"
    team = "team"
    task = "task"


class TaskStatus(str, enum.Enum):
    pending = "pending"
    in_progress = "in_progress"
    blocked = "blocked"
    completed = "completed"
    cancelled = "cancelled"


class TaskPriority(str, enum.Enum):
    low = "low"
    medium = "medium"
    high = "high"
    critical = "critical"


class FollowupStatus(str, enum.Enum):
    pending = "pending"
    sent = "sent"
    responded = "responded"
    escalated = "escalated"
    cancelled = "cancelled"
    failed = "failed"


class NotificationType(str, enum.Enum):
    message = "message"
    meeting_reminder = "meeting_reminder"
    meeting_created = "meeting_created"
    task_assigned = "task_assigned"
    task_due_soon = "task_due_soon"
    task_overdue = "task_overdue"
    ai_followup = "ai_followup"
    escalation = "escalation"
    mention = "mention"
    task_accepted = "task_accepted"
    task_rejected = "task_rejected"


class EmployeeRole(str, enum.Enum):
    admin = "admin"
    team_lead = "team_lead"
    employee = "employee"


# ─────────────────────────── HELPERS ─────────────────────────

def utcnow():
    return datetime.now(timezone.utc)


# ─────────────────────────── EMPLOYEE ────────────────────────

class Employee(Base):
    __tablename__ = "employees"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(100), unique=True, index=True, nullable=False)
    full_name = Column(String(200), nullable=False)
    email = Column(String(200), unique=True, index=True, nullable=False)
    hashed_password = Column(String(300), nullable=False)
    role = Column(Enum(EmployeeRole), default=EmployeeRole.employee, nullable=False)
    avatar_url = Column(String(500), nullable=True)
    is_online = Column(Boolean, default=False)
    last_seen = Column(DateTime(timezone=True), default=utcnow)
    status_text = Column(String(255), nullable=True)
    status_emoji = Column(String(50), nullable=True)
    team_id = Column(Integer, ForeignKey("teams.id"), nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    team = relationship("Team", back_populates="members", foreign_keys=[team_id])
    led_teams = relationship("Team", back_populates="team_lead", foreign_keys="Team.team_lead_id")
    sent_messages = relationship("Message", back_populates="sender")
    conversation_memberships = relationship("ConversationMember", back_populates="employee")
    assigned_tasks = relationship("Task", back_populates="assignee", foreign_keys="Task.assignee_id")
    created_tasks = relationship("Task", back_populates="creator", foreign_keys="Task.creator_id")
    notifications = relationship("Notification", back_populates="employee")
    message_reads = relationship("MessageRead", back_populates="employee")


# ─────────────────────────── TEAM ────────────────────────────

class Team(Base):
    __tablename__ = "teams"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), unique=True, nullable=False, index=True)
    description = Column(Text, nullable=True)
    team_lead_id = Column(Integer, ForeignKey("employees.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    members = relationship("Employee", back_populates="team", foreign_keys="Employee.team_id")
    team_lead = relationship("Employee", back_populates="led_teams", foreign_keys=[team_lead_id])
    conversations = relationship("Conversation", back_populates="team")


# ─────────────────────────── CONVERSATION ────────────────────

class Conversation(Base):
    __tablename__ = "conversations"
    __table_args__ = (UniqueConstraint("task_id", name="uq_task_conversation"),)

    id = Column(Integer, primary_key=True, index=True)
    type = Column(Enum(ConversationType), nullable=False, default=ConversationType.direct)
    name = Column(String(200), nullable=True)
    description = Column(Text, nullable=True)
    avatar_url = Column(String(500), nullable=True)
    team_id = Column(Integer, ForeignKey("teams.id"), nullable=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)
    created_by_id = Column(Integer, ForeignKey("employees.id"), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    team = relationship("Team", back_populates="conversations")
    task = relationship("Task", back_populates="conversation", foreign_keys=[task_id])
    members = relationship("ConversationMember", back_populates="conversation", cascade="all, delete-orphan")
    messages = relationship("Message", back_populates="conversation", cascade="all, delete-orphan")
    created_by = relationship("Employee", foreign_keys=[created_by_id])


# ─────────────────────────── CONVERSATION MEMBER ─────────────

class ConversationMember(Base):
    __tablename__ = "conversation_members"

    id = Column(Integer, primary_key=True, index=True)
    conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False)
    is_muted = Column(Boolean, default=False)
    joined_at = Column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (
        UniqueConstraint("conversation_id", "employee_id", name="uq_conv_member"),
    )

    conversation = relationship("Conversation", back_populates="members")
    employee = relationship("Employee", back_populates="conversation_memberships")


# ─────────────────────────── MESSAGE ─────────────────────────

class Message(Base):
    __tablename__ = "messages"

    id = Column(Integer, primary_key=True, index=True)
    conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False)
    sender_id = Column(Integer, ForeignKey("employees.id"), nullable=False)
    content = Column(Text, nullable=True)
    attachment_url = Column(String(500), nullable=True)
    attachment_name = Column(String(300), nullable=True)
    attachment_type = Column(String(100), nullable=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)
    is_ai_message = Column(Boolean, default=False)
    idempotency_key = Column(String(200), nullable=True, unique=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    is_deleted = Column(Boolean, default=False)

    conversation = relationship("Conversation", back_populates="messages")
    sender = relationship("Employee", back_populates="sent_messages")
    reads = relationship("MessageRead", back_populates="message", cascade="all, delete-orphan")

    @property
    def read_by(self):
        # Responses that don't load receipts still avoid async lazy-loading.
        return [read.employee_id for read in self.__dict__.get("reads", [])]


# ─────────────────────────── MESSAGE READ ────────────────────

class MessageRead(Base):
    __tablename__ = "message_reads"

    id = Column(Integer, primary_key=True, index=True)
    message_id = Column(Integer, ForeignKey("messages.id", ondelete="CASCADE"), nullable=False)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False)
    read_at = Column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (
        UniqueConstraint("message_id", "employee_id", name="uq_message_read"),
    )

    message = relationship("Message", back_populates="reads")
    employee = relationship("Employee", back_populates="message_reads")


# ─────────────────────────── MESSAGE DELETION (DELETE FOR ME) ──

class MessageDeletion(Base):
    __tablename__ = "message_deletions"

    id = Column(Integer, primary_key=True, index=True)
    message_id = Column(Integer, ForeignKey("messages.id", ondelete="CASCADE"), nullable=False)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (
        UniqueConstraint("message_id", "employee_id", name="uq_message_deletion"),
    )


# ─────────────────────────── MEETINGS ─────────────────────────

class Meeting(Base):
    __tablename__ = "meetings"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    organizer_id = Column(Integer, ForeignKey("employees.id"), nullable=False)
    starts_at = Column(DateTime(timezone=True), nullable=False, index=True)
    duration_minutes = Column(Integer, nullable=False, default=45)
    reminder_sent_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    organizer = relationship("Employee", foreign_keys=[organizer_id])
    attendees = relationship("MeetingAttendee", back_populates="meeting", cascade="all, delete-orphan")


class MeetingAttendee(Base):
    __tablename__ = "meeting_attendees"

    id = Column(Integer, primary_key=True, index=True)
    meeting_id = Column(Integer, ForeignKey("meetings.id", ondelete="CASCADE"), nullable=False)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False)

    __table_args__ = (
        UniqueConstraint("meeting_id", "employee_id", name="uq_meeting_attendee"),
    )

    meeting = relationship("Meeting", back_populates="attendees")
    employee = relationship("Employee")


# ─────────────────────────── TASK ────────────────────────────

class Task(Base):
    __tablename__ = "tasks"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(500), nullable=False)
    description = Column(Text, nullable=True)
    status = Column(Enum(TaskStatus), default=TaskStatus.pending, nullable=False)
    priority = Column(Enum(TaskPriority), default=TaskPriority.medium, nullable=False)
    assignee_id = Column(Integer, ForeignKey("employees.id"), nullable=True)
    creator_id = Column(Integer, ForeignKey("employees.id"), nullable=False)
    team_id = Column(Integer, ForeignKey("teams.id"), nullable=True)
    due_date = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    is_blocked = Column(Boolean, default=False)
    is_exempt = Column(Boolean, default=False, nullable=False, server_default="0")
    source_conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True)
    blocked_reason = Column(Text, nullable=True)
    expected_completion = Column(DateTime(timezone=True), nullable=True)
    is_escalated = Column(Boolean, default=False)
    escalation_tier = Column(String(50), nullable=True)
    acceptance_status = Column(String(50), default="accepted", nullable=False)
    rejection_reason = Column(Text, nullable=True)
    accepted_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    assignee = relationship("Employee", back_populates="assigned_tasks", foreign_keys=[assignee_id])
    creator = relationship("Employee", back_populates="created_tasks", foreign_keys=[creator_id])
    team = relationship("Team")
    events = relationship("TaskEvent", back_populates="task", cascade="all, delete-orphan")
    conversation = relationship("Conversation", back_populates="task", foreign_keys="Conversation.task_id", uselist=False)
    ai_followups = relationship("AIFollowup", back_populates="task", cascade="all, delete-orphan")

    @property
    def conversation_id(self):
        conv = self.__dict__.get("conversation")
        return conv.id if conv else None


# ─────────────────────────── TASK EVENT ──────────────────────

class TaskEvent(Base):
    __tablename__ = "task_events"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    event_type = Column(String(100), nullable=False)
    payload = Column(Text, nullable=True)
    actor_id = Column(Integer, ForeignKey("employees.id"), nullable=True)
    occurred_at = Column(DateTime(timezone=True), default=utcnow)

    task = relationship("Task", back_populates="events")
    actor = relationship("Employee")


# ─────────────────────────── AI POLICY ───────────────────────

class AIPolicy(Base):
    __tablename__ = "ai_policies"
    __table_args__ = (Index("uq_one_active_policy", "is_active", unique=True,
        sqlite_where=text("is_active = 1"), postgresql_where=text("is_active = true")),)

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String(200), nullable=False, unique=True)
    description = Column(Text, nullable=True)
    reminder_minutes_before = Column(Integer, default=60)
    followup_interval_minutes = Column(Integer, default=15)
    max_followups = Column(Integer, default=3)
    escalate_after_followups = Column(Integer, default=2)
    response_grace_minutes = Column(Integer, default=60, nullable=False, server_default="60")
    admin_escalation_delay_minutes = Column(Integer, default=60, nullable=False, server_default="60")
    can_send_reminders = Column(Boolean, default=True)
    can_analyze_replies = Column(Boolean, default=True)
    can_escalate_to_lead = Column(Boolean, default=True)
    can_escalate_to_admin = Column(Boolean, default=False)
    can_mark_blocked = Column(Boolean, default=False)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)


# ─────────────────────────── AI FOLLOWUP ─────────────────────

class AIFollowup(Base):
    __tablename__ = "ai_followups"

    id = Column(Integer, primary_key=True, index=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    conversation_id = Column(Integer, ForeignKey("conversations.id"), nullable=True)
    message_id = Column(Integer, ForeignKey("messages.id"), nullable=True)
    trigger_type = Column(String(100), nullable=False)
    followup_number = Column(Integer, default=1)
    status = Column(Enum(FollowupStatus), default=FollowupStatus.pending)
    response_message_id = Column(Integer, ForeignKey("messages.id"), nullable=True)
    extracted_reason = Column(Text, nullable=True)
    extracted_expected_completion = Column(DateTime(timezone=True), nullable=True)
    response_sentiment = Column(String(50), nullable=True)
    idempotency_key = Column(String(200), unique=True, nullable=False)
    scheduled_at = Column(DateTime(timezone=True), nullable=False)
    deadline_at = Column(DateTime(timezone=True), nullable=True)
    attempt_count = Column(Integer, default=0, nullable=False, server_default="0")
    last_error = Column(Text, nullable=True)
    sent_at = Column(DateTime(timezone=True), nullable=True)
    responded_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    task = relationship("Task", back_populates="ai_followups")
    conversation = relationship("Conversation")
    message = relationship("Message", foreign_keys=[message_id])
    response_message = relationship("Message", foreign_keys=[response_message_id])


class EventOutbox(Base):
    __tablename__ = "event_outbox"
    id = Column(Integer, primary_key=True)
    target_type = Column(String(30), nullable=False)
    target_id = Column(Integer, nullable=True)
    event = Column(String(100), nullable=False)
    payload = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    delivered_at = Column(DateTime(timezone=True), nullable=True)


class AIReplyAnalysis(Base):
    __tablename__ = "ai_reply_analyses"
    __table_args__ = (UniqueConstraint("task_id", "message_id", name="uq_task_reply_analysis"),)
    id = Column(Integer, primary_key=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False)
    message_id = Column(Integer, ForeignKey("messages.id", ondelete="CASCADE"), nullable=False)
    followup_id = Column(Integer, ForeignKey("ai_followups.id", ondelete="SET NULL"), nullable=True)
    payload = Column(Text, nullable=False)
    backend = Column(String(100), nullable=False)
    needs_review = Column(Boolean, default=False, nullable=False)
    reviewed_by = Column(Integer, ForeignKey("employees.id", ondelete="SET NULL"), nullable=True)
    reviewed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)


class Attachment(Base):
    __tablename__ = "attachments"
    filename = Column(String(100), primary_key=True)
    owner_id = Column(Integer, ForeignKey("employees.id"), nullable=False)
    conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="CASCADE"), nullable=False)
    original_name = Column(String(300), nullable=False)
    content_type = Column(String(100), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)


# ─────────────────────────── AI ACTIVITY LOG ─────────────────

class AIActivityLog(Base):
    __tablename__ = "ai_activity_logs"

    id = Column(Integer, primary_key=True, index=True)
    action = Column(String(200), nullable=False)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)
    employee_id = Column(Integer, ForeignKey("employees.id"), nullable=True)
    followup_id = Column(Integer, ForeignKey("ai_followups.id", ondelete="SET NULL"), nullable=True)
    details = Column(Text, nullable=True)
    rule_applied = Column(String(200), nullable=True)
    agent_model = Column(String(100), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow)

    task = relationship("Task")
    employee = relationship("Employee")
    followup = relationship("AIFollowup")


# ─────────────────────────── NOTIFICATION ────────────────────

class Notification(Base):
    __tablename__ = "notifications"

    id = Column(Integer, primary_key=True, index=True)
    employee_id = Column(Integer, ForeignKey("employees.id", ondelete="CASCADE"), nullable=False)
    type = Column(Enum(NotificationType), nullable=False)
    title = Column(String(300), nullable=False)
    body = Column(Text, nullable=True)
    conversation_id = Column(Integer, ForeignKey("conversations.id", ondelete="SET NULL"), nullable=True)
    task_id = Column(Integer, ForeignKey("tasks.id", ondelete="SET NULL"), nullable=True)
    message_id = Column(Integer, ForeignKey("messages.id", ondelete="SET NULL"), nullable=True)
    is_read = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utcnow)
    read_at = Column(DateTime(timezone=True), nullable=True)

    employee = relationship("Employee", back_populates="notifications")
    conversation = relationship("Conversation")
    task = relationship("Task")
    message = relationship("Message")
