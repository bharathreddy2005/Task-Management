import json
from datetime import datetime, timezone

from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload
from sqlalchemy import and_
from jose import JWTError, jwt

from database import AsyncSessionLocal
import models
from ws_manager import manager
from config import get_settings

settings = get_settings()

router = APIRouter(tags=['websocket'])

# In-memory storage for active calls per conversation
# {conversation_id: {"type": str, "initiator_id": int, "initiator_name": str, "participants": set[int], "started_at": str}}
active_calls: dict[int, dict] = {}

# In-memory storage for active calls per meeting
# {meeting_id: {"type": str, "initiator_id": int, "initiator_name": str, "participants": set[int], "started_at": str}}
active_meeting_calls: dict[int, dict] = {}


async def _get_employee_from_token(token: str) -> models.Employee | None:
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        employee_id = int(payload.get('sub'))
    except (JWTError, TypeError, ValueError):
        return None

    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(models.Employee).where(models.Employee.id == employee_id)
        )
        employee = result.scalars().first()
        return employee if employee and employee.is_active else None


async def _get_room_members(room_id: int) -> list[int]:
    async with AsyncSessionLocal() as db:
        members_res = await db.execute(
            select(models.ConversationMember.employee_id).where(
                models.ConversationMember.conversation_id == room_id
            )
        )
        member_ids = [row[0] for row in members_res.all()]
        if member_ids:
            return member_ids

        # Check if room_id is a meeting ID
        meeting_res = await db.execute(
            select(models.Meeting)
            .options(selectinload(models.Meeting.attendees))
            .where(models.Meeting.id == room_id)
        )
        meeting = meeting_res.scalars().first()
        if meeting:
            m_ids = [meeting.organizer_id]
            for a in meeting.attendees:
                if a.employee_id not in m_ids:
                    m_ids.append(a.employee_id)
            return m_ids
        return []


async def _get_meeting_members(meeting_id: int) -> list[int]:
    async with AsyncSessionLocal() as db:
        meeting_res = await db.execute(
            select(models.Meeting)
            .options(selectinload(models.Meeting.attendees))
            .where(models.Meeting.id == meeting_id)
        )
        meeting = meeting_res.scalars().first()
        if not meeting:
            return []
        m_ids = [meeting.organizer_id]
        for a in meeting.attendees:
            if a.employee_id not in m_ids:
                m_ids.append(a.employee_id)
        return m_ids


async def _is_member(conversation_id: int, employee_id: int) -> bool:
    async with AsyncSessionLocal() as db:
        member = await db.execute(select(models.ConversationMember.id).join(models.Employee,
            models.Employee.id == models.ConversationMember.employee_id).where(
            models.ConversationMember.conversation_id == conversation_id,
            models.ConversationMember.employee_id == employee_id, models.Employee.is_active == True))
        return member.first() is not None


async def _set_online(employee_id: int, is_online: bool):
    async with AsyncSessionLocal() as db:
        result = await db.execute(select(models.Employee).where(models.Employee.id == employee_id))
        emp = result.scalars().first()
        if emp:
            emp.is_online = is_online
            emp.last_seen = datetime.now(timezone.utc)
            await db.commit()


@router.websocket('/ws/chat/{conversation_id}')
async def websocket_chat(
    websocket: WebSocket,
    conversation_id: int,
    token: str = Query(...)
):
    employee = await _get_employee_from_token(token)
    if not employee:
        await websocket.close(code=4001)
        return

    if not await _is_member(conversation_id, employee.id):
        await websocket.close(code=4003)
        return

    await manager.connect(websocket, conversation_id, employee.id)

    await _set_online(employee.id, True)
    await manager.broadcast_presence(employee.id, True)

    await websocket.send_json({
        'event': 'connection.ready',
        'data': {
            'employee_id': employee.id,
            'conversation_id': conversation_id,
            'timestamp': datetime.now(timezone.utc).isoformat()
        }
    })

    try:
        while True:
            raw = await websocket.receive_text()
            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                continue

            if not isinstance(data, dict):
                continue
            if not await _is_member(conversation_id, employee.id):
                await websocket.close(code=4003)
                raise WebSocketDisconnect(code=4003)
            event_data = data.get('data') or {}
            target_id = event_data.get('conversation_id', conversation_id) if isinstance(event_data, dict) else conversation_id
            if target_id != conversation_id and not await _is_member(target_id, employee.id):
                await websocket.send_json({'event': 'error', 'data': {'message': 'Conversation membership required'}})
                continue
            event_type = data.get('event', '')

            if event_type == 'message.send':
                from routers.conversations import send_message
                from redis_client import redis_service
                from fastapi import HTTPException
                from pydantic import ValidationError
                import schemas
                request_id = data.get('request_id')
                try:
                    if not await redis_service.check_rate_limit(f"ws-message:{employee.id}", settings.RATE_LIMIT_MESSAGES_PER_MINUTE):
                        raise HTTPException(status_code=429, detail="Message rate limit exceeded")
                    async with AsyncSessionLocal() as db:
                        current = await db.get(models.Employee, employee.id)
                        if not current or not current.is_active:
                            raise HTTPException(status_code=403, detail="Inactive employee")
                        message = await send_message(conversation_id, schemas.MessageCreate(**event_data), db, current)
                        output = schemas.MessageOut.model_validate(message).model_dump(mode="json")
                    await websocket.send_json({'event': 'message.ack', 'data': output, 'request_id': request_id})
                except (HTTPException, ValidationError) as exc:
                    await websocket.send_json({'event': 'message.error', 'request_id': request_id,
                        'data': {'message': str(getattr(exc, 'detail', exc))}})
                except Exception:
                    await websocket.send_json({'event': 'message.error', 'request_id': request_id,
                        'data': {'message': 'Message delivery failed; retry with the same idempotency key'}})
            elif event_type == 'typing.start':
                await manager.broadcast_to_conversation(
                    conversation_id,
                    'typing.start',
                    {'employee_id': employee.id, 'conversation_id': conversation_id},
                    exclude_ws=websocket
                )

            elif event_type == 'typing.stop':
                await manager.broadcast_to_conversation(
                    conversation_id,
                    'typing.stop',
                    {'employee_id': employee.id, 'conversation_id': conversation_id},
                    exclude_ws=websocket
                )

            elif event_type == 'call.start':
                event_payload = data.get('data', {}) if isinstance(data, dict) else {}
                call_type = event_payload.get('type', 'video') if isinstance(event_payload, dict) else 'video'
                target_conv_id = event_payload.get('conversation_id') or conversation_id
                
                # Register active call in memory
                active_calls[target_conv_id] = {
                    'type': call_type,
                    'initiator_id': employee.id,
                    'initiator_name': employee.full_name or employee.username,
                    'participants': {employee.id},
                    'started_at': datetime.now(timezone.utc).isoformat()
                }

                member_ids = await _get_room_members(target_conv_id)

                target_sockets = set()
                all_member_sockets = set()
                for eid, ws in manager._conv_connections.get(target_conv_id, []):
                    all_member_sockets.add(ws)
                    if ws is not websocket:
                        target_sockets.add(ws)
                for target_id in member_ids:
                    for ws in manager._employee_connections.get(target_id, set()):
                        all_member_sockets.add(ws)
                        if target_id != employee.id and ws is not websocket:
                            target_sockets.add(ws)

                # Ring other participants
                caller_name = employee.full_name or employee.username
                payload = {
                    'event': 'call.incoming',
                    'data': {'employee_id': employee.id, 'conversation_id': target_conv_id, 'type': call_type, 'initiator_name': caller_name}
                }
                for ws in target_sockets:
                    await manager._send(ws, payload)

                # Send in-app notification to all conversation members (except caller)
                for target_id in member_ids:
                    if target_id != employee.id:
                        await manager.send_to_employee(target_id, 'notification.new', {
                            'title': f'Incoming {call_type.title()} Call',
                            'message': f'{caller_name} is calling you',
                            'type': 'call',
                            'conversation_id': target_conv_id,
                        })

                # Notify ALL members that a call is now active in this room
                status_payload = {
                    'event': 'call.status',
                    'data': {
                        'conversation_id': target_conv_id,
                        'is_active': True,
                        'type': call_type,
                        'initiator_id': employee.id,
                        'initiator_name': employee.full_name or employee.username,
                        'participant_count': 1,
                        'participants': [employee.id]
                    }
                }
                for ws in all_member_sockets:
                    await manager._send(ws, status_payload)

            elif event_type in ('call.signal', 'call.accept', 'call.reject', 'call.end', 'call.leave', 'call.ready', 'call.screenshare', 'call.get_status'):
                event_data = data.get('data', {}) if isinstance(data, dict) else {}
                target_conv_id = event_data.get('conversation_id') or conversation_id
                
                member_ids = await _get_room_members(target_conv_id)

                target_sockets = set()
                all_member_sockets = set()
                for eid, ws in manager._conv_connections.get(target_conv_id, []):
                    all_member_sockets.add(ws)
                    if ws is not websocket:
                        target_sockets.add(ws)
                for target_id in member_ids:
                    for ws in manager._employee_connections.get(target_id, set()):
                        all_member_sockets.add(ws)
                        if target_id != employee.id and ws is not websocket:
                            target_sockets.add(ws)

                if event_type in ('call.accept', 'call.ready'):
                    if target_conv_id in active_calls:
                        active_calls[target_conv_id]['participants'].add(employee.id)
                    else:
                        active_calls[target_conv_id] = {
                            'type': event_data.get('type', 'video'),
                            'initiator_id': employee.id,
                            'initiator_name': employee.full_name or employee.username,
                            'participants': {employee.id},
                            'started_at': datetime.now(timezone.utc).isoformat()
                        }
                    # Broadcast active call status
                    status_payload = {
                        'event': 'call.status',
                        'data': {
                            'conversation_id': target_conv_id,
                            'is_active': True,
                            'type': active_calls[target_conv_id]['type'],
                            'initiator_name': active_calls[target_conv_id].get('initiator_name'),
                            'participant_count': len(active_calls[target_conv_id]['participants']),
                            'participants': list(active_calls[target_conv_id]['participants'])
                        }
                    }
                    for ws in all_member_sockets:
                        await manager._send(ws, status_payload)

                elif event_type == 'call.leave':
                    if target_conv_id in active_calls:
                        active_calls[target_conv_id]['participants'].discard(employee.id)
                        remaining = len(active_calls[target_conv_id]['participants'])
                        if remaining > 0:
                            # CALL IS STILL ACTIVE! Show "Join Call" in chatbox and notify remaining peer
                            left_notice = {
                                'event': 'call.participant_left',
                                'data': {
                                    'employee_id': employee.id,
                                    'conversation_id': target_conv_id,
                                    'employee_name': employee.full_name or employee.username,
                                    'is_active': True,
                                    'remaining_count': remaining,
                                    'participants': list(active_calls[target_conv_id]['participants']),
                                    'type': active_calls[target_conv_id].get('type', 'video'),
                                    'initiator_name': active_calls[target_conv_id].get('initiator_name'),
                                }
                            }
                            for ws in all_member_sockets:
                                await manager._send(ws, left_notice)

                            status_payload = {
                                'event': 'call.status',
                                'data': {
                                    'conversation_id': target_conv_id,
                                    'is_active': True,
                                    'type': active_calls[target_conv_id].get('type', 'video'),
                                    'initiator_name': active_calls[target_conv_id].get('initiator_name'),
                                    'participant_count': remaining,
                                    'participants': list(active_calls[target_conv_id]['participants'])
                                }
                            }
                            for ws in all_member_sockets:
                                await manager._send(ws, status_payload)
                        else:
                            active_calls.pop(target_conv_id, None)
                            status_payload = {
                                'event': 'call.status',
                                'data': {'conversation_id': target_conv_id, 'is_active': False, 'participants': []}
                            }
                            for ws in all_member_sockets:
                                await manager._send(ws, status_payload)

                elif event_type == 'call.end':
                    active_calls.pop(target_conv_id, None)
                    status_payload = {
                        'event': 'call.status',
                        'data': {'conversation_id': target_conv_id, 'is_active': False, 'participants': []}
                    }
                    for ws in all_member_sockets:
                        await manager._send(ws, status_payload)

                elif event_type == 'call.get_status':
                    call_info = active_calls.get(target_conv_id)
                    await websocket.send_json({
                        'event': 'call.status',
                        'data': {
                            'conversation_id': target_conv_id,
                            'is_active': bool(call_info),
                            'type': call_info.get('type', 'video') if call_info else 'video',
                            'initiator_name': call_info.get('initiator_name') if call_info else None,
                            'participant_count': len(call_info.get('participants', [])) if call_info else 0,
                            'participants': list(call_info.get('participants', [])) if call_info else []
                        }
                    })

                # Forward standard WebRTC signaling payloads to peer sockets
                if event_type in ('call.signal', 'call.accept', 'call.reject', 'call.end', 'call.ready', 'call.screenshare'):
                    payload = {
                        'event': event_type,
                        'data': {'employee_id': employee.id, 'conversation_id': target_conv_id, **event_data}
                    }
                    target_employee_id = event_data.get('target_id')
                    if target_employee_id is not None:
                        try:
                            tid = int(target_employee_id)
                        except (ValueError, TypeError):
                            tid = target_employee_id
                        found_target_sockets = set(manager._employee_connections.get(tid, set()))
                        for eid, ws in manager._conv_connections.get(target_conv_id, []):
                            if eid == tid:
                                found_target_sockets.add(ws)
                        for ws in found_target_sockets:
                            if ws is not websocket:
                                await manager._send(ws, payload)
                    else:
                        for ws in target_sockets:
                            await manager._send(ws, payload)


            elif event_type == 'ping':
                from redis_client import redis_service
                await redis_service.set_presence(employee.id, True)
                await websocket.send_json({'event': 'pong', 'data': {}})

    except WebSocketDisconnect:
        manager.disconnect(websocket, conversation_id, employee.id)

        # Handle sudden disconnect if employee was on a call
        for cid, cinfo in list(active_calls.items()):
            if employee.id in cinfo.get('participants', set()):
                cinfo['participants'].discard(employee.id)
                remaining = len(cinfo['participants'])
                if remaining > 0:
                    left_notice = {
                        'employee_id': employee.id,
                        'conversation_id': cid,
                        'employee_name': employee.full_name or employee.username,
                        'is_active': True,
                        'remaining_count': remaining,
                        'participants': list(cinfo['participants']),
                        'type': cinfo.get('type', 'video'),
                        'initiator_name': cinfo.get('initiator_name'),
                    }
                    status_payload = {
                        'conversation_id': cid,
                        'is_active': True,
                        'type': cinfo.get('type', 'video'),
                        'initiator_name': cinfo.get('initiator_name'),
                        'participant_count': remaining,
                        'participants': list(cinfo['participants']),
                    }
                    import asyncio
                    asyncio.create_task(manager.broadcast_to_conversation(cid, 'call.participant_left', left_notice))
                    asyncio.create_task(manager.broadcast_to_conversation(cid, 'call.status', status_payload))
                else:
                    active_calls.pop(cid, None)
                    import asyncio
                    asyncio.create_task(manager.broadcast_to_conversation(cid, 'call.status', {'conversation_id': cid, 'is_active': False}))

        if not manager.is_employee_online(employee.id):
            await _set_online(employee.id, False)
            await manager.broadcast_presence(employee.id, False)


@router.websocket('/ws/meeting/{meeting_id}')
async def websocket_meeting(
    websocket: WebSocket,
    meeting_id: int,
    token: str = Query(...)
):
    employee = await _get_employee_from_token(token)
    if not employee:
        await websocket.close(code=4001)
        return

    member_ids = await _get_meeting_members(meeting_id)
    async with AsyncSessionLocal() as db:
        m_exists = await db.execute(select(models.Meeting.id).where(models.Meeting.id == meeting_id))
        if not m_exists.scalars().first():
            await websocket.close(code=4004)
            return

    if not employee.is_active:
        await websocket.close(code=4003)
        return

    if employee.id not in member_ids:
        member_ids.append(employee.id)

    await manager.connect_meeting(websocket, meeting_id, employee.id)
    await _set_online(employee.id, True)
    await manager.broadcast_presence(employee.id, True)

    await websocket.send_json({
        'event': 'connection.ready',
        'data': {
            'employee_id': employee.id,
            'meeting_id': meeting_id,
            'timestamp': datetime.now(timezone.utc).isoformat()
        }
    })

    # Send current meeting call status if one exists
    call_info = active_meeting_calls.get(meeting_id)
    if call_info:
        await websocket.send_json({
            'event': 'call.status',
            'data': {
                'meeting_id': meeting_id,
                'is_active': True,
                'type': call_info.get('type', 'video'),
                'initiator_name': call_info.get('initiator_name'),
                'participant_count': len(call_info.get('participants', set())),
                'participants': list(call_info.get('participants', set()))
            }
        })

    try:
        while True:
            raw = await websocket.receive_text()
            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                continue

            event_type = data.get('event', '')
            event_data = data.get('data', {}) if isinstance(data, dict) else {}

            target_sockets = set()
            all_attendee_sockets = set()
            for eid, ws in manager._meeting_connections.get(meeting_id, []):
                all_attendee_sockets.add(ws)
                if ws is not websocket:
                    target_sockets.add(ws)
            for target_id in member_ids:
                for ws in manager._employee_connections.get(target_id, set()):
                    all_attendee_sockets.add(ws)
                    if target_id != employee.id and ws is not websocket:
                        target_sockets.add(ws)

            if event_type in ('call.accept', 'call.ready'):
                if meeting_id in active_meeting_calls:
                    active_meeting_calls[meeting_id]['participants'].add(employee.id)
                else:
                    active_meeting_calls[meeting_id] = {
                        'type': event_data.get('type', 'video'),
                        'initiator_id': employee.id,
                        'initiator_name': employee.full_name or employee.username,
                        'participants': {employee.id},
                        'started_at': datetime.now(timezone.utc).isoformat()
                    }
                status_payload = {
                    'event': 'call.status',
                    'data': {
                        'meeting_id': meeting_id,
                        'is_active': True,
                        'type': active_meeting_calls[meeting_id]['type'],
                        'initiator_name': active_meeting_calls[meeting_id].get('initiator_name'),
                        'participant_count': len(active_meeting_calls[meeting_id]['participants']),
                        'participants': list(active_meeting_calls[meeting_id]['participants'])
                    }
                }
                for ws in all_attendee_sockets:
                    await manager._send(ws, status_payload)

            elif event_type == 'call.leave':
                if meeting_id in active_meeting_calls:
                    active_meeting_calls[meeting_id]['participants'].discard(employee.id)
                    remaining = len(active_meeting_calls[meeting_id]['participants'])
                    if remaining > 0:
                        left_notice = {
                            'event': 'call.participant_left',
                            'data': {
                                'employee_id': employee.id,
                                'meeting_id': meeting_id,
                                'employee_name': employee.full_name or employee.username,
                                'is_active': True,
                                'remaining_count': remaining,
                                'participants': list(active_meeting_calls[meeting_id]['participants']),
                                'type': active_meeting_calls[meeting_id].get('type', 'video'),
                                'initiator_name': active_meeting_calls[meeting_id].get('initiator_name'),
                            }
                        }
                        for ws in all_attendee_sockets:
                            await manager._send(ws, left_notice)

                        status_payload = {
                            'event': 'call.status',
                            'data': {
                                'meeting_id': meeting_id,
                                'is_active': True,
                                'type': active_meeting_calls[meeting_id].get('type', 'video'),
                                'initiator_name': active_meeting_calls[meeting_id].get('initiator_name'),
                                'participant_count': remaining,
                                'participants': list(active_meeting_calls[meeting_id]['participants'])
                            }
                        }
                        for ws in all_attendee_sockets:
                            await manager._send(ws, status_payload)
                    else:
                        active_meeting_calls.pop(meeting_id, None)
                        status_payload = {
                            'event': 'call.status',
                            'data': {'meeting_id': meeting_id, 'is_active': False, 'participants': []}
                        }
                        for ws in all_attendee_sockets:
                            await manager._send(ws, status_payload)

            elif event_type == 'call.end':
                active_meeting_calls.pop(meeting_id, None)
                status_payload = {
                    'event': 'call.status',
                    'data': {'meeting_id': meeting_id, 'is_active': False, 'participants': []}
                }
                for ws in all_attendee_sockets:
                    await manager._send(ws, status_payload)

            elif event_type == 'call.get_status':
                c_info = active_meeting_calls.get(meeting_id)
                await websocket.send_json({
                    'event': 'call.status',
                    'data': {
                        'meeting_id': meeting_id,
                        'is_active': bool(c_info),
                        'type': c_info.get('type', 'video') if c_info else 'video',
                        'initiator_name': c_info.get('initiator_name') if c_info else None,
                        'participant_count': len(c_info.get('participants', [])) if c_info else 0,
                        'participants': list(c_info.get('participants', [])) if c_info else []
                    }
                })

            # Forward WebRTC signaling to targeted peer or all peers
            if event_type in ('call.signal', 'call.accept', 'call.reject', 'call.ready', 'call.screenshare', 'call.end'):
                payload = {
                    'event': event_type,
                    'data': {'employee_id': employee.id, 'meeting_id': meeting_id, **event_data}
                }
                target_employee_id = event_data.get('target_id')
                if target_employee_id is not None:
                    try:
                        tid = int(target_employee_id)
                    except (ValueError, TypeError):
                        tid = target_employee_id
                    peer_sent = False
                    for eid, ws in manager._meeting_connections.get(meeting_id, []):
                        if eid == tid and ws is not websocket:
                            await manager._send(ws, payload)
                            peer_sent = True
                    if not peer_sent:
                        for ws in manager._employee_connections.get(tid, set()):
                            if ws is not websocket:
                                await manager._send(ws, payload)
                else:
                    for ws in target_sockets:
                        await manager._send(ws, payload)

    except WebSocketDisconnect:
        pass
    finally:
        manager.disconnect_meeting(websocket, meeting_id, employee.id)
        if meeting_id in active_meeting_calls:
            active_meeting_calls[meeting_id]['participants'].discard(employee.id)
            remaining = len(active_meeting_calls[meeting_id]['participants'])
            if remaining == 0:
                active_meeting_calls.pop(meeting_id, None)
                status_payload = {
                    'event': 'call.status',
                    'data': {'meeting_id': meeting_id, 'is_active': False, 'participants': []}
                }
                for eid, ws in manager._meeting_connections.get(meeting_id, []):
                    await manager._send(ws, status_payload)
            else:
                left_notice = {
                    'event': 'call.participant_left',
                    'data': {
                        'employee_id': employee.id,
                        'meeting_id': meeting_id,
                        'employee_name': employee.full_name or employee.username,
                        'is_active': True,
                        'remaining_count': remaining,
                        'participants': list(active_meeting_calls[meeting_id]['participants']),
                    }
                }
                for eid, ws in manager._meeting_connections.get(meeting_id, []):
                    await manager._send(ws, left_notice)

        if not manager.is_employee_online(employee.id):
            await _set_online(employee.id, False)
            await manager.broadcast_presence(employee.id, False)


@router.websocket('/ws/notifications')
async def websocket_notifications(
    websocket: WebSocket,
    token: str = Query(...)
):
    employee = await _get_employee_from_token(token)
    if not employee:
        await websocket.close(code=4001)
        return

    await manager.connect(websocket, conversation_id=0, employee_id=employee.id)
    await _set_online(employee.id, True)
    await manager.broadcast_presence(employee.id, True)

    await websocket.send_json({
        'event': 'notifications.ready',
        'data': {
            'employee_id': employee.id,
            'timestamp': datetime.now(timezone.utc).isoformat()
        }
    })

    try:
        while True:
            raw = await websocket.receive_text()
            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                continue

            if isinstance(data, dict) and data.get('event') == 'ping':
                from redis_client import redis_service
                await redis_service.set_presence(employee.id, True)
                await websocket.send_json({'event': 'pong', 'data': {}})

    except WebSocketDisconnect:
        manager.disconnect(websocket, conversation_id=0, employee_id=employee.id)
        if not manager.is_employee_online(employee.id):
            from redis_client import redis_service
            await redis_service.set_presence(employee.id, False)
            still_online = await redis_service.is_online(employee.id)
            await _set_online(employee.id, still_online)
            await manager.broadcast_presence(employee.id, False)
