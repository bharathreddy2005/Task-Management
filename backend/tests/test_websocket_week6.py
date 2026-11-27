import asyncio
import socket
import json
import pytest
import uvicorn
import websockets
from auth import create_access_token
from main import app
from test_week6 import isolated_database, headers


@pytest.fixture
async def socket_server():
    listener = socket.socket()
    listener.bind(('127.0.0.1', 0))
    listener.listen(128)
    port = listener.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, log_level='error', lifespan='off'))
    server.install_signal_handlers = lambda: None
    task = asyncio.create_task(server.serve(sockets=[listener]))
    for _ in range(100):
        if server.started: break
        await asyncio.sleep(.01)
    assert server.started
    yield port
    server.should_exit = True
    await asyncio.wait_for(task, 5)
    listener.close()


async def receive_event(ws, event):
    while True:
        data = json.loads(await asyncio.wait_for(ws.recv(), 3))
        if data['event'] == event:
            return data


@pytest.mark.asyncio
async def test_websocket_message_read_typing_and_removed_member(client, socket_server):
    conv = (await client.post('/api/conversations', headers=headers(1), json={'type':'group','name':'Test','member_ids':[2]})).json()
    cid = conv['id']
    owner = create_access_token({'sub':'1'})
    worker = create_access_token({'sub':'2'})
    base = f'ws://127.0.0.1:{socket_server}/ws/chat/{cid}?token='
    async with websockets.connect(base + owner) as first, websockets.connect(base + worker) as second:
        await receive_event(first, 'connection.ready'); await receive_event(second, 'connection.ready')
        await first.send(json.dumps({'event':'message.send','request_id':'ws-test','data':{'content':'Live message','idempotency_key':'ws-test'}}))
        ack = await receive_event(first, 'message.ack')
        delivered = await receive_event(second, 'message.new')
        assert ack['request_id'] == 'ws-test' and delivered['data']['id'] == ack['data']['id']
        await client.post(f'/api/conversations/{cid}/read', headers=headers(2))
        read = await receive_event(first, 'message.read')
        assert delivered['data']['id'] in read['data']['message_ids']
        await second.send(json.dumps({'event':'typing.start'}))
        assert (await receive_event(first, 'typing.start'))['data']['employee_id'] == 2
        assert (await client.put(f'/api/conversations/{cid}', headers=headers(1), json={'member_ids':[1]})).status_code == 200
        with pytest.raises(websockets.ConnectionClosed):
            await second.send(json.dumps({'event':'ping'}))
            while True: await asyncio.wait_for(second.recv(), 3)
    history = (await client.get(f'/api/conversations/{cid}/messages', headers=headers(1))).json()
    assert len(history) == 1 and 2 in history[0]['read_by']
