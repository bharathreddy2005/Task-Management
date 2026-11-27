"""
Full System Live Verification Script
Tests the live FastAPI server at http://127.0.0.1:8000
"""

import httpx
import sys

BASE_URL = "http://127.0.0.1:8000"

def test_live_server():
    print(f"Connecting to live server at {BASE_URL}...")
    with httpx.Client(base_url=BASE_URL, timeout=10.0) as client:
        # 1. Health & Root
        res = client.get("/health")
        assert res.status_code == 200, f"Health check failed: {res.text}"
        print("  [OK] Health Check: OK")

        root = client.get("/")
        assert root.status_code == 200, f"Root endpoint failed: {root.text}"
        print(f"  [OK] Root API: {root.json().get('name')} v{root.json().get('version')}")

        # 2. Login Admin
        login_res = client.post("/api/auth/login", data={"username": "admin", "password": "password123"})
        assert login_res.status_code == 200, f"Admin login failed: {login_res.text}"
        admin_token = login_res.json()["access_token"]
        auth_headers = {"Authorization": f"Bearer {admin_token}"}
        print("  [OK] Auth Login (admin): OK")

        # 3. Current User Profile
        me_res = client.get("/api/auth/me", headers=auth_headers)
        assert me_res.status_code == 200, f"Get me failed: {me_res.text}"
        admin_user = me_res.json()
        print(f"  [OK] Profile: {admin_user['full_name']} ({admin_user['role']})")

        # 4. Employees & Teams
        emp_res = client.get("/api/employees", headers=auth_headers)
        assert emp_res.status_code == 200, f"List employees failed: {emp_res.text}"
        employees = emp_res.json()
        print(f"  [OK] Employees: {len(employees)} active members found")

        teams_res = client.get("/api/teams", headers=auth_headers)
        assert teams_res.status_code == 200, f"List teams failed: {teams_res.text}"
        teams = teams_res.json()
        print(f"  [OK] Teams: {len(teams)} teams found")

        # 5. Tasks & Events
        tasks_res = client.get("/api/tasks", headers=auth_headers)
        assert tasks_res.status_code == 200, f"List tasks failed: {tasks_res.text}"
        tasks = tasks_res.json()
        print(f"  [OK] Tasks: {len(tasks)} tasks found")

        # 6. Conversations & Messages
        convs_res = client.get("/api/conversations", headers=auth_headers)
        assert convs_res.status_code == 200, f"List conversations failed: {convs_res.text}"
        convs = convs_res.json()
        print(f"  [OK] Conversations: {len(convs)} rooms found")
        if convs:
            msgs_res = client.get(f"/api/conversations/{convs[0]['id']}/messages", headers=auth_headers)
            assert msgs_res.status_code == 200, f"List messages failed: {msgs_res.text}"
            print(f"  [OK] Messages in first room: {len(msgs_res.json())} messages")

        # 7. AI Policies & Follow-ups
        policies_res = client.get("/api/ai/policies", headers=auth_headers)
        assert policies_res.status_code == 200, f"List policies failed: {policies_res.text}"
        print(f"  [OK] AI Policies: {len(policies_res.json())} policies active")

        # 8. Phase 4 Search Endpoints
        search_all = client.get("/api/search/all?q=test", headers=auth_headers)
        assert search_all.status_code == 200, f"Search all failed: {search_all.text}"
        print("  [OK] Global Search (/api/search/all): OK")

        search_emp = client.get("/api/search/employees?q=manideep", headers=auth_headers)
        assert search_emp.status_code == 200, f"Search employees failed: {search_emp.text}"
        print("  [OK] Employee Search (/api/search/employees): OK")

        # 9. Presence & Status
        heartbeat = client.post("/api/presence/heartbeat", headers=auth_headers)
        assert heartbeat.status_code == 200, f"Presence heartbeat failed: {heartbeat.text}"
        print("  [OK] Presence Heartbeat: OK")

        status_res = client.put("/api/presence/status", json={"status_text": "Building features", "status_emoji": "rocket"}, headers=auth_headers)
        assert status_res.status_code == 200, f"Presence status update failed: {status_res.text}"
        print("  [OK] Custom Status Update: OK")

        # 10. Mentions
        mentions_count = client.get("/api/mentions/unread-count", headers=auth_headers)
        assert mentions_count.status_code == 200, f"Mentions unread count failed: {mentions_count.text}"
        print(f"  [OK] Mentions Unread Count: {mentions_count.json().get('unread_count', 0)}")

    print("\n>>> ALL LIVE SERVER SYSTEM CHECKS PASSED SUCCESSFULLY! <<<")

if __name__ == "__main__":
    try:
        test_live_server()
    except Exception as e:
        print(f"\n[FAIL] Error during verification: {e}")
        sys.exit(1)
