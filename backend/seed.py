import asyncio
import os
from datetime import datetime, timedelta, timezone
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from database import AsyncSessionLocal, engine, Base
import models
from auth import get_password_hash


def utcnow():
    return datetime.now(timezone.utc)


async def seed():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        employee_exists = (await db.execute(select(models.Employee.id).limit(1))).scalar_one_or_none() is not None
        policy_exists = (await db.execute(select(models.AIPolicy.id).limit(1))).scalar_one_or_none() is not None

        if employee_exists and policy_exists:
            print("Database already seeded.")
            return

        print("Seeding database with comprehensive initial data...")

        # 1. AI Policy
        if not policy_exists:
            policy = models.AIPolicy(
                name="Default Follow-up Policy",
                description="Automatic follow-ups for due and overdue tasks with lead escalation",
                reminder_minutes_before=60,
                followup_interval_minutes=15,
                max_followups=3,
                escalate_after_followups=2,
                can_send_reminders=True,
                can_analyze_replies=True,
                can_escalate_to_lead=True,
                can_escalate_to_admin=True,
                can_mark_blocked=True,
                is_active=True,
            )
            db.add(policy)
            await db.commit()

        if employee_exists:
            print("Database has employees but is missing policy data; policy seeded.")
            return

        # 2. Employees
        pw_hash = get_password_hash("password123")

        admin = models.Employee(
            username="admin",
            full_name="System Admin",
            email="admin@iryax.com",
            hashed_password=pw_hash,
            role=models.EmployeeRole.admin,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=Admin",
        )
        tl_manideep = models.Employee(
            username="manideep",
            full_name="Manideep",
            email="manideep@iryax.com",
            hashed_password=pw_hash,
            role=models.EmployeeRole.team_lead,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=Manideep",
        )
        emp_rohith = models.Employee(
            username="rohith",
            full_name="Rohith",
            email="rohith@iryax.com",
            hashed_password=pw_hash,
            role=models.EmployeeRole.employee,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=Rohith",
        )
        emp_bharath = models.Employee(
            username="bharath",
            full_name="Bharath",
            email="bharath@iryax.com",
            hashed_password=pw_hash,
            role=models.EmployeeRole.employee,
            avatar_url="https://api.dicebear.com/7.x/avataaars/svg?seed=Bharath",
        )

        db.add_all([admin, tl_manideep, emp_rohith, emp_bharath])
        await db.commit()
        for e in [admin, tl_manideep, emp_rohith, emp_bharath]:
            await db.refresh(e)

        # 3. Teams
        eng_team = models.Team(
            name="Engineering Core",
            description="Core backend, architecture, and system development",
            team_lead_id=tl_manideep.id,
        )
        design_team = models.Team(
            name="UX & UI Design",
            description="Product design, dynamic aesthetics, and styling",
            team_lead_id=tl_manideep.id,
        )
        db.add_all([eng_team, design_team])
        await db.commit()
        await db.refresh(eng_team)
        await db.refresh(design_team)

        # Update employee teams
        tl_manideep.team_id = eng_team.id
        emp_rohith.team_id = eng_team.id
        emp_bharath.team_id = design_team.id
        await db.commit()

        # 4. Conversations
        general_group = models.Conversation(
            type=models.ConversationType.group,
            name="General Discussion",
            description="Company-wide announcements and general topics",
            created_by_id=admin.id,
        )
        eng_group = models.Conversation(
            type=models.ConversationType.team,
            name="Engineering Core",
            description="Team discussion for Engineering Core",
            team_id=eng_team.id,
            created_by_id=tl_manideep.id,
        )
        direct_m_r = models.Conversation(
            type=models.ConversationType.direct,
            name="Manideep, Rohith",
            created_by_id=tl_manideep.id,
        )

        db.add_all([general_group, eng_group, direct_m_r])
        await db.commit()
        await db.refresh(general_group)
        await db.refresh(eng_group)
        await db.refresh(direct_m_r)

        # 5. Conversation Members
        members = [
            models.ConversationMember(conversation_id=general_group.id, employee_id=admin.id),
            models.ConversationMember(conversation_id=general_group.id, employee_id=tl_manideep.id),
            models.ConversationMember(conversation_id=general_group.id, employee_id=emp_rohith.id),
            models.ConversationMember(conversation_id=general_group.id, employee_id=emp_bharath.id),

            models.ConversationMember(conversation_id=eng_group.id, employee_id=tl_manideep.id),
            models.ConversationMember(conversation_id=eng_group.id, employee_id=emp_rohith.id),

            models.ConversationMember(conversation_id=direct_m_r.id, employee_id=tl_manideep.id),
            models.ConversationMember(conversation_id=direct_m_r.id, employee_id=emp_rohith.id),
        ]
        db.add_all(members)
        await db.commit()

        # 6. Messages
        msg1 = models.Message(
            conversation_id=eng_group.id,
            sender_id=tl_manideep.id,
            content="Hey @rohith, please implement the PostgreSQL database migration scripts.",
        )
        msg2 = models.Message(
            conversation_id=eng_group.id,
            sender_id=emp_rohith.id,
            content="Working on it right now! Will complete the models and asyncpg adapter.",
        )
        db.add_all([msg1, msg2])
        await db.commit()

        # 7. Sample Tasks
        now = utcnow()
        task1 = models.Task(
            title="Implement DB Migration Scripts",
            description="Set up database tables and migration scripts for production database schema",
            assignee_id=emp_rohith.id,
            creator_id=tl_manideep.id,
            team_id=eng_team.id,
            status=models.TaskStatus.in_progress,
            priority=models.TaskPriority.high,
            due_date=now + timedelta(hours=4),
        )
        task2 = models.Task(
            title="Design System Micro-animations",
            description="Add subtle micro-animations to modern UI components",
            assignee_id=emp_bharath.id,
            creator_id=admin.id,
            team_id=design_team.id,
            status=models.TaskStatus.pending,
            priority=models.TaskPriority.medium,
            due_date=now + timedelta(days=1),
        )
        task3 = models.Task(
            title="API Security & Rate Limiting Audit",
            description="Audit rate limiting middleware and JWT token verification",
            assignee_id=emp_rohith.id,
            creator_id=tl_manideep.id,
            team_id=eng_team.id,
            status=models.TaskStatus.pending,
            priority=models.TaskPriority.critical,
            due_date=now - timedelta(minutes=30),  # Overdue task to test AI follow-up worker
        )
        db.add_all([task1, task2, task3])
        await db.commit()
        await db.refresh(task1)
        await db.refresh(task2)
        await db.refresh(task3)

        # 8. Link Task 1 to a task conversation
        task_conv = models.Conversation(
            type=models.ConversationType.task,
            name=f"Task: {task1.title}",
            task_id=task1.id,
            team_id=eng_team.id,
            created_by_id=tl_manideep.id,
        )
        db.add(task_conv)
        await db.commit()
        await db.refresh(task_conv)

        db.add_all([
            models.ConversationMember(conversation_id=task_conv.id, employee_id=tl_manideep.id),
            models.ConversationMember(conversation_id=task_conv.id, employee_id=emp_rohith.id),
        ])
        await db.commit()

        print("Database successfully seeded with standard test entities!")


if __name__ == "__main__":
    asyncio.run(seed())

