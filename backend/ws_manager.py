"""
Iryax TMS - WebSocket Connection Manager

Handles:
  - Per-conversation WebSocket connections
  - Presence tracking (online/offline)
  - Typing indicators
  - Broadcasting events (message.new, message.read, typing.start, typing.stop,
    presence.update, task.updated, notification.new)
"""

import json
import asyncio
from collections import defaultdict
from typing import Dict, List, Set

from fastapi import WebSocket


from redis_client import redis_service


class ConnectionManager:
    def __init__(self):
        # conversation_id -> list of (employee_id, WebSocket)
        self._conv_connections: Dict[int, List[tuple]] = defaultdict(list)
        # meeting_id -> list of (employee_id, WebSocket)
        self._meeting_connections: Dict[int, List[tuple]] = defaultdict(list)
        # employee_id -> set of WebSocket (for presence/notification broadcasts)
        self._employee_connections: Dict[int, Set[WebSocket]] = defaultdict(set)

    # ─── Connection lifecycle ───

    async def connect(self, websocket: WebSocket, conversation_id: int, employee_id: int):
        await websocket.accept()
        self._conv_connections[conversation_id].append((employee_id, websocket))
        self._employee_connections[employee_id].add(websocket)
        await redis_service.set_presence(employee_id, True)

    def disconnect(self, websocket: WebSocket, conversation_id: int, employee_id: int):
        self._conv_connections[conversation_id] = [
            (eid, ws) for eid, ws in self._conv_connections[conversation_id]
            if ws is not websocket
        ]
        if not self._conv_connections[conversation_id]:
            del self._conv_connections[conversation_id]
        self._employee_connections[employee_id].discard(websocket)

        if not self._employee_connections.get(employee_id):
            asyncio.create_task(redis_service.set_presence(employee_id, False))

    async def connect_meeting(self, websocket: WebSocket, meeting_id: int, employee_id: int):
        await websocket.accept()
        self._meeting_connections[meeting_id].append((employee_id, websocket))
        self._employee_connections[employee_id].add(websocket)
        await redis_service.set_presence(employee_id, True)

    def disconnect_meeting(self, websocket: WebSocket, meeting_id: int, employee_id: int):
        self._meeting_connections[meeting_id] = [
            (eid, ws) for eid, ws in self._meeting_connections[meeting_id]
            if ws is not websocket
        ]
        if not self._meeting_connections[meeting_id]:
            del self._meeting_connections[meeting_id]
        self._employee_connections[employee_id].discard(websocket)

        if not self._employee_connections.get(employee_id):
            asyncio.create_task(redis_service.set_presence(employee_id, False))

    # ─── Broadcast helpers ───

    async def _send(self, websocket: WebSocket, payload: dict):
        try:
            await websocket.send_json(payload)
        except Exception:
            pass

    async def _authorized_conversation_sockets(self, conversation_id):
        from database import AsyncSessionLocal
        from sqlalchemy import select
        import models
        async with AsyncSessionLocal() as db:
            members = set((await db.execute(select(models.ConversationMember.employee_id).join(models.Employee,
                models.Employee.id == models.ConversationMember.employee_id).where(
                models.ConversationMember.conversation_id == conversation_id, models.Employee.is_active == True))).scalars())
        for eid, ws in list(self._conv_connections.get(conversation_id, [])):
            if eid in members:
                yield eid, ws
            else:
                await ws.close(code=4003)

    async def receive_redis_event(self, channel, event, data):
        """Deliver a remote instance's event locally without publishing it again."""
        payload = {"event": event, "data": data}
        if channel.startswith("chat:conv:"):
            async for _, ws in self._authorized_conversation_sockets(int(channel.rsplit(":", 1)[1])):
                await self._send(ws, payload)
        elif channel.startswith("chat:emp:"):
            for ws in list(self._employee_connections.get(int(channel.rsplit(":", 1)[1]), set())):
                await self._send(ws, payload)
        elif channel.startswith("meeting:"):
            for _, ws in list(self._meeting_connections.get(int(channel.rsplit(":", 1)[1]), [])):
                await self._send(ws, payload)
        else:
            sockets = {ws for group in self._employee_connections.values() for ws in group}
            await asyncio.gather(*(self._send(ws, payload) for ws in sockets), return_exceptions=True)

    async def broadcast_to_conversation(self, conversation_id: int, event: str, data: dict, exclude_ws: WebSocket = None):
        """Send an event to all members in a conversation and publish to Redis Pub/Sub."""
        payload = {"event": event, "data": data}
        async for eid, ws in self._authorized_conversation_sockets(conversation_id):
            if ws is not exclude_ws:
                await self._send(ws, payload)

        await redis_service.publish_event(f"chat:conv:{conversation_id}", event, data)

    async def broadcast_to_meeting(self, meeting_id: int, event: str, data: dict, exclude_ws: WebSocket = None):
        """Send an event to all attendees in a meeting call and publish to Redis Pub/Sub."""
        payload = {"event": event, "data": data}
        for eid, ws in list(self._meeting_connections.get(meeting_id, [])):
            if ws is not exclude_ws:
                await self._send(ws, payload)

        await redis_service.publish_event(f"meeting:{meeting_id}", event, data)

    async def send_to_employee(self, employee_id: int, event: str, data: dict):
        """Send a direct event to all connections of a specific employee."""
        payload = {"event": event, "data": data}
        for ws in list(self._employee_connections.get(employee_id, set())):
            await self._send(ws, payload)

        await redis_service.publish_event(f"chat:emp:{employee_id}", event, data)

    # ─── Presence ───

    def get_online_employee_ids(self) -> Set[int]:
        return {eid for eid, sockets in self._employee_connections.items() if sockets}

    def is_employee_online(self, employee_id: int) -> bool:
        return bool(self._employee_connections.get(employee_id))

    async def broadcast_presence(self, employee_id: int, is_online: bool):
        """Notify ALL connected employees about a presence change and update Redis."""
        await redis_service.set_presence(employee_id, is_online)
        is_online = await redis_service.is_online(employee_id)
        payload = {"event": "presence.update", "data": {"employee_id": employee_id, "is_online": is_online}}
        all_sockets = [ws for sockets in self._employee_connections.values() for ws in sockets]
        await asyncio.gather(*[self._send(ws, payload) for ws in all_sockets], return_exceptions=True)
        await redis_service.publish_event("chat:presence", "presence.update", {"employee_id": employee_id, "is_online": is_online})

    async def broadcast_to_all(self, event: str, data: dict):
        """Send an event to ALL currently connected employees across the system."""
        payload = {"event": event, "data": data}
        all_sockets = [ws for sockets in self._employee_connections.values() for ws in sockets]
        if all_sockets:
            await asyncio.gather(*[self._send(ws, payload) for ws in all_sockets], return_exceptions=True)
        await redis_service.publish_event("chat:all", event, data)


# Singleton instance
manager = ConnectionManager()

