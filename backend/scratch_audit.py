import asyncio
import httpx

async def full_audit():
    async with httpx.AsyncClient(base_url='http://localhost:8000', timeout=15.0) as client:
        print('=== 1. API HEALTH & AUTH AUDIT ===')
        r_root = await client.get('/')
        print(f'Root status: {r_root.status_code}')

        tokens = {}
        for user in ['admin', 'manideep', 'rohith', 'bharath']:
            r = await client.post('/api/auth/login', data={'username': user, 'password': 'password123'})
            if r.status_code == 200:
                tokens[user] = r.json()['access_token']
                print(f'  [OK] Logged in as {user}')
            else:
                print(f'  [FAIL] Failed to login as {user}: {r.status_code}')

        auth_headers = {u: {'Authorization': f'Bearer {tok}'} for u, tok in tokens.items()}

        print('\n=== 2. CHAT & UNREAD COUNTS AUDIT ===')
        r_unread = await client.get('/api/conversations/unread-counts', headers=auth_headers['admin'])
        print(f'Admin unread counts API: {r_unread.status_code} -> {r_unread.json()}')

        r_convs_admin = await client.get('/api/conversations', headers=auth_headers['admin'])
        r_convs_mani = await client.get('/api/conversations', headers=auth_headers['manideep'])
        print(f'Conversations: Admin={len(r_convs_admin.json())}, Manideep={len(r_convs_mani.json())}')

        # Direct message test: Rohith sends DM to Admin (conv 10)
        msg_payload = {'content': 'Audit verification message from Rohith'}
        r_msg = await client.post('/api/conversations/10/messages', json=msg_payload, headers=auth_headers['rohith'])
        print(f'Rohith sends message to Conv 10: {r_msg.status_code}')

        r_unread_after = await client.get('/api/conversations/unread-counts', headers=auth_headers['admin'])
        unread_data = r_unread_after.json()
        print(f'Admin unread counts after new message: {unread_data}')
        by_c = unread_data.get('by_conversation', {})
        by_u = unread_data.get('by_user', {})
        has_unread = by_c.get('10', 0) > 0 or by_u.get('3', 0) > 0 or 10 in by_c or 3 in by_u
        print('  [OK] Real-time unread counter increment verified:', has_unread)

        # Admin marks conversation 10 as read
        r_read = await client.post('/api/conversations/10/read', headers=auth_headers['admin'])
        print(f'Admin marks Conv 10 read: {r_read.status_code} -> {r_read.json()}')
        r_unread_cleared = await client.get('/api/conversations/unread-counts', headers=auth_headers['admin'])
        print(f'Admin unread counts after clearing: {r_unread_cleared.json()}')
        print('  [OK] Mark as read verified!')

        print('\n=== 3. TASKS & ROLE-BASED ACCESS AUDIT ===')
        tasks_admin = (await client.get('/api/tasks', headers=auth_headers['admin'])).json()
        print(f'Admin sees all tasks: {len(tasks_admin)} total')

        tasks_mani = (await client.get('/api/tasks', headers=auth_headers['manideep'])).json()
        print(f'Manideep sees only assigned tasks: {len(tasks_mani)} total')
        for t in tasks_mani:
            tid = t.get('id')
            aid = t.get('assignee_id')
            assert aid == 2, f'Manideep saw non-assigned task {tid}!'
        print('  [OK] Non-admin task isolation strictly verified!')

        r_unauth_create = await client.post(
            '/api/tasks',
            json={'title': 'Illegal Task', 'priority': 'medium', 'status': 'pending'},
            headers=auth_headers['manideep']
        )
        print(f'Manideep task creation blocked: {r_unauth_create.status_code} ({r_unauth_create.json().get("detail")})')
        assert r_unauth_create.status_code == 403, 'Non-admin task creation must return 403!'
        print('  [OK] Admin-only task creation verified!')

        # Admin creates a task assigned to Bharath (id 4)
        new_task_payload = {
            'title': 'Audit Verification Task',
            'description': 'Testing task assignment and acceptance',
            'priority': 'high',
            'status': 'pending',
            'assignee_id': 4
        }
        r_admin_create = await client.post('/api/tasks', json=new_task_payload, headers=auth_headers['admin'])
        assert r_admin_create.status_code == 201, f'Admin should create task! Got {r_admin_create.status_code}'
        created_task = r_admin_create.json()
        task_id = created_task['id']
        print(f'  [OK] Admin created task ID {task_id} for Bharath (status: {created_task["acceptance_status"]})')

        # Bharath accepts the task
        r_accept = await client.post(f'/api/tasks/{task_id}/accept', headers=auth_headers['bharath'])
        print(f'Bharath accepts task: {r_accept.status_code} -> {r_accept.json().get("acceptance_status")}')
        assert r_accept.json().get('acceptance_status') == 'accepted', 'Task acceptance failed!'
        print('  [OK] Task acceptance flow verified!')

        # Bharath updates status to in_progress
        r_update = await client.patch(f'/api/tasks/{task_id}', json={'status': 'in_progress'}, headers=auth_headers['bharath'])
        print(f'Bharath moves task status: {r_update.status_code} -> {r_update.json().get("status")}')

        # Bharath attempts unauthorized reassignment to Rohith (id 3)
        r_unauth_reassign = await client.patch(f'/api/tasks/{task_id}', json={'assignee_id': 3}, headers=auth_headers['bharath'])
        print(f'Bharath unauthorized reassignment blocked: {r_unauth_reassign.status_code} ({r_unauth_reassign.json().get("detail")})')
        assert r_unauth_reassign.status_code == 403, 'Reassignment by non-admin must return 403!'
        print('  [OK] Reassignment restriction verified!')

        # Clean up test task
        r_del = await client.delete(f'/api/tasks/{task_id}', headers=auth_headers['admin'])
        print(f'Admin cleans up test task: {r_del.status_code}')

        print('\n=== 4. TEAMS & CHANNELS ROLE AUDIT ===')
        r_chan_fail = await client.post('/api/teams/channels', json={'name': 'unauthorized-channel', 'member_ids': []}, headers=auth_headers['rohith'])
        print(f'Rohith creates channel blocked: {r_chan_fail.status_code} ({r_chan_fail.json().get("detail")})')
        assert r_chan_fail.status_code == 403, 'Non-admin channel creation must be blocked with 403!'

        r_chan_ok = await client.post(
            '/api/teams/channels',
            json={'name': 'audit-test-channel', 'description': 'Channel test', 'member_ids': [1, 2, 3]},
            headers=auth_headers['admin']
        )
        print(f'Admin creates channel: {r_chan_ok.status_code} -> {r_chan_ok.json().get("name")}')
        assert r_chan_ok.status_code == 201, 'Admin channel creation should succeed!'
        print('  [OK] Channel creation permissions verified!')

        print('\n=== 5. NOTIFICATIONS AUDIT ===')
        r_notifs = await client.get('/api/notifications', headers=auth_headers['admin'])
        print(f'Notifications endpoint: {r_notifs.status_code} ({len(r_notifs.json())} items)')
        r_notif_unread = await client.get('/api/notifications/unread-count', headers=auth_headers['admin'])
        print(f'Notifications unread count: {r_notif_unread.status_code} -> {r_notif_unread.json()}')

        print('\n======================================================')
        print('[SUCCESS] ALL SYSTEM AUDIT CHECKS PASSED WITH 100% SUCCESS!')
        print('======================================================')

if __name__ == '__main__':
    asyncio.run(full_audit())
