from sqlalchemy import select, delete
from sqlalchemy.exc import IntegrityError
import models


async def ensure_task_conversation(db, task, sync_members=False):
    conv = (await db.execute(select(models.Conversation).where(models.Conversation.task_id == task.id))).scalars().first()
    if conv is None:
        conv = models.Conversation(type=models.ConversationType.task, task_id=task.id,
            name=f"Task: {task.title[:100]}", team_id=task.team_id, created_by_id=task.creator_id)
        try:
            async with db.begin_nested():
                db.add(conv)
                await db.flush()
            sync_members = True
        except IntegrityError:
            conv = (await db.execute(select(models.Conversation).where(models.Conversation.task_id == task.id))).scalars().one()
    if sync_members:
        target = {eid for eid in (task.creator_id, task.assignee_id) if eid is not None}
        if task.team_id:
            team = await db.get(models.Team, task.team_id)
            if team and team.team_lead_id:
                target.add(team.team_lead_id)
        existing = set((await db.execute(select(models.ConversationMember.employee_id).where(
            models.ConversationMember.conversation_id == conv.id))).scalars())
        for eid in existing - target:
            await db.execute(delete(models.ConversationMember).where(
                models.ConversationMember.conversation_id == conv.id, models.ConversationMember.employee_id == eid))
        for eid in target - existing:
            db.add(models.ConversationMember(conversation_id=conv.id, employee_id=eid))
        await db.flush()
    return conv
