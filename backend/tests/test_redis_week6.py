import asyncio
import pytest
import fakeredis.aioredis
from redis_client import RedisService


@pytest.mark.asyncio
async def test_pubsub_reaches_another_instance_without_echo_and_presence_survives_one_disconnect():
    server = fakeredis.FakeServer()
    first, second = RedisService(), RedisService()
    for service in (first, second):
        service._redis = fakeredis.aioredis.FakeRedis(server=server, decode_responses=True)
        service._is_available = True
    events = []
    async def receive(channel, event, data): events.append((channel, event, data))
    listener = asyncio.create_task(second._listen(receive))
    try:
        for _ in range(100):
            if any(event == 'connection.resync' for _, event, _ in events): break
            await asyncio.sleep(.01)
        await first.publish_event('chat:conv:7', 'message.new', {'id':42})
        for _ in range(100):
            if any(event == 'message.new' for _, event, _ in events): break
            await asyncio.sleep(.01)
        assert ('chat:conv:7','message.new',{'id':42}) in events
        await second.publish_event('chat:conv:7','message.new',{'id':43})
        await asyncio.sleep(.03)
        assert not any(data.get('id') == 43 for _, _, data in events)
        await first.set_presence(2, True)
        await second.set_presence(2, True)
        await first.set_presence(2, False)
        assert await first.is_online(2)
        assert 2 in await first.get_online_employees()
        await second.set_presence(2, False)
        assert not await first.is_online(2)
        assert 2 not in await first.get_online_employees()
    finally:
        listener.cancel()
        try: await listener
        except asyncio.CancelledError: pass
        await first.close(); await second.close()
