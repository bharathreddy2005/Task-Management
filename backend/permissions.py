from fastapi import HTTPException
from sqlalchemy import select, delete
import models


async def require_task_access(db, task_id, current):
    task = await db.get(models.Task, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="Task not found")
    allowed = current.role == models.EmployeeRole.admin or current.id in (task.creator_id, task.assignee_id)
    if not allowed and current.role == models.EmployeeRole.team_lead and task.team_id:
        team = await db.get(models.Team, task.team_id)
        allowed = team is not None and team.team_lead_id == current.id
    if not allowed:
        raise HTTPException(status_code=403, detail="Not authorized to access this task")
    return task


async def require_team_management(db, team_id, current):
    team = await db.get(models.Team, team_id)
    if team is None:
        raise HTTPException(status_code=404, detail="Team not found")
    if current.role != models.EmployeeRole.admin and team.team_lead_id != current.id:
        raise HTTPException(status_code=403, detail="Only this team's lead or an administrator can manage it")
    return team


async def sync_team_conversations(db, team_id):
    if team_id is None:
        return
    await db.flush()
    team = await db.get(models.Team, team_id)
    employee_ids = set((await db.execute(select(models.Employee.id).where(
        models.Employee.team_id == team_id, models.Employee.is_active == True))).scalars())
    if team and team.team_lead_id:
        employee_ids.add(team.team_lead_id)
    conversations = (await db.execute(select(models.Conversation).where(
        models.Conversation.team_id == team_id, models.Conversation.type == models.ConversationType.team))).scalars().all()
    for conv in conversations:
        existing = set((await db.execute(select(models.ConversationMember.employee_id).where(
            models.ConversationMember.conversation_id == conv.id))).scalars())
        # Team channels follow team membership; admin creation does not grant permanent access.
        for employee_id in existing - employee_ids:
            await db.execute(delete(models.ConversationMember).where(
                models.ConversationMember.conversation_id == conv.id,
                models.ConversationMember.employee_id == employee_id))
        for employee_id in employee_ids - existing:
            db.add(models.ConversationMember(conversation_id=conv.id, employee_id=employee_id))
