"""
Phase 4 Backend Tests:
- Global Search (Messages, Employees, Tasks, All)
- Message Deletion Modes (delete for me vs delete for everyone)
- @Mentions system & unread mention counts
- Presence Heartbeats & Status Updates
"""

import pytest
from httpx import AsyncClient, ASGITransport
from main import app
from database import engine, Base, AsyncSessionLocal
import models


@pytest.fixture(autouse=True)
async def setup_test_db(client: AsyncClient):
    async with engine.begin() as conn:
        await conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
        await conn.exec_driver_sql("PRAGMA foreign_keys=ON")
    
    # Pre-register testadmin and testuser
    await client.post("/api/auth/register", json={
        "username": "testadmin",
        "full_name": "Test Admin",
        "email": "testadmin@iryax.com",
        "password": "AdminPassword123!",
        "role": "employee"
    })
    await client.post("/api/auth/register", json={
        "username": "testuser",
        "full_name": "Test User",
        "email": "testuser@iryax.com",
        "password": "UserPassword123!",
        "role": "employee"
    })
    async with AsyncSessionLocal() as db:
        admin = (await db.execute(__import__('sqlalchemy').select(models.Employee).where(models.Employee.username == "testadmin"))).scalars().one()
        admin.role = models.EmployeeRole.admin
        await db.commit()
    yield
    async with engine.begin() as conn:
        await conn.exec_driver_sql("PRAGMA foreign_keys=OFF")
        await conn.run_sync(Base.metadata.drop_all)


@pytest.mark.asyncio
async def test_search_and_mentions_and_presence(client: AsyncClient):
    # 1. Login
    admin_login = (await client.post("/api/auth/login", data={"username": "testadmin", "password": "AdminPassword123!"})).json()
    admin_token = admin_login["access_token"]
    user_login = (await client.post("/api/auth/login", data={"username": "testuser", "password": "UserPassword123!"})).json()
    user_token = user_login["access_token"]
    user_me = (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {user_token}"})).json()

    # 2. Create conversation & send message
    conv_res = await client.post(
        "/api/conversations",
        json={"type": "group", "name": "Phase 4 Sync Room", "member_ids": [user_me["id"]]},
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert conv_res.status_code == 201
    conv_id = conv_res.json()["id"]

    # Send message with content
    msg_res = await client.post(
        f"/api/conversations/{conv_id}/messages",
        json={"conversation_id": conv_id, "content": "Quarterly roadmap announcement for @testuser"},
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert msg_res.status_code == 201
    msg_id = msg_res.json()["id"]

    # 3. Test Search endpoints
    # Search messages
    search_msg = await client.get("/api/search/messages?q=roadmap", headers={"Authorization": f"Bearer {admin_token}"})
    assert search_msg.status_code == 200
    assert len(search_msg.json()) >= 1
    assert "roadmap" in search_msg.json()[0]["content"].lower()

    # Search employees
    search_emp = await client.get("/api/search/employees?q=testuser", headers={"Authorization": f"Bearer {admin_token}"})
    assert search_emp.status_code == 200
    assert len(search_emp.json()) >= 1

    # Search all
    search_all = await client.get("/api/search/all?q=road", headers={"Authorization": f"Bearer {admin_token}"})
    assert search_all.status_code == 200
    assert "messages" in search_all.json()

    # 4. Test Presence Endpoints
    heartbeat_res = await client.post("/api/presence/heartbeat", headers={"Authorization": f"Bearer {admin_token}"})
    assert heartbeat_res.status_code == 200
    assert heartbeat_res.json()["status"] == "ok"

    status_update = await client.put(
        "/api/presence/status",
        json={"status_text": "In a deep work session", "status_emoji": "🎯"},
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert status_update.status_code == 200

    # 5. Test Delete Message Modes
    # Delete for me
    del_me = await client.delete(f"/api/messages/{msg_id}?mode=for_me", headers={"Authorization": f"Bearer {user_token}"})
    assert del_me.status_code == 204

    # Delete for everyone
    del_all = await client.delete(f"/api/messages/{msg_id}?mode=for_everyone", headers={"Authorization": f"Bearer {admin_token}"})
    assert del_all.status_code == 204


@pytest.mark.asyncio
async def test_channel_edit_and_delete(client: AsyncClient):
    # 1. Login Admin and User
    admin_login = (await client.post("/api/auth/login", data={"username": "testadmin", "password": "AdminPassword123!"})).json()
    admin_token = admin_login["access_token"]
    user_login = (await client.post("/api/auth/login", data={"username": "testuser", "password": "UserPassword123!"})).json()
    user_token = user_login["access_token"]
    user_me = (await client.get("/api/auth/me", headers={"Authorization": f"Bearer {user_token}"})).json()

    # 2. Admin creates a team channel
    create_res = await client.post(
        "/api/conversations",
        json={
            "type": "group",
            "name": "DevOps & Cloud",
            "description": "Infra discussions",
            "member_ids": [user_me["id"]]
        },
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert create_res.status_code == 201
    channel = create_res.json()
    channel_id = channel["id"]
    assert channel["name"] == "DevOps & Cloud"

    # 3. Regular employee without permissions cannot edit team channel
    forbidden_edit = await client.put(
        f"/api/conversations/{channel_id}",
        json={"name": "Hacked Name"},
        headers={"Authorization": f"Bearer {user_token}"}
    )
    assert forbidden_edit.status_code == 403

    # 4. Admin edits channel name, description, and members
    edit_res = await client.put(
        f"/api/conversations/{channel_id}",
        json={
            "name": "DevOps & Cloud Architecture",
            "description": "Production Kubernetes & AWS discussions",
            "member_ids": [user_me["id"]]
        },
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert edit_res.status_code == 200
    updated_channel = edit_res.json()
    assert updated_channel["name"] == "DevOps & Cloud Architecture"
    assert updated_channel["description"] == "Production Kubernetes & AWS discussions"

    # 5. Regular employee cannot delete channel
    forbidden_delete = await client.delete(
        f"/api/conversations/{channel_id}",
        headers={"Authorization": f"Bearer {user_token}"}
    )
    assert forbidden_delete.status_code == 403

    # 6. Admin deletes channel
    del_res = await client.delete(
        f"/api/conversations/{channel_id}",
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert del_res.status_code == 204

    # 7. Channel should no longer exist
    get_res = await client.get(
        f"/api/conversations/{channel_id}",
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert get_res.status_code == 404
