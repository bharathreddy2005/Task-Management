import type { User, Task, TaskStatus, TaskPriority, TaskUpdateInput, ChatRoom, Message, Team, CalendarMeeting, CalendarMeetingCreate, AppNotification } from '../types';

export const API_BASE = '';


// ─── Token Storage ────────────────────────────────────────────
export const tokenStorage = {
  get: (): string | null => localStorage.getItem('auth_token'),
  set: (token: string) => localStorage.setItem('auth_token', token),
  clear: () => localStorage.removeItem('auth_token'),
};

// ─── Core Request Helper ──────────────────────────────────────
async function request<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const url = `${API_BASE}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;
  const token = tokenStorage.get();
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    const errText = await res.text();
    let message = `API Error [${res.status}]: ${errText}`;
    try {
      const parsed = JSON.parse(errText);
      if (parsed && parsed.detail) {
        message = typeof parsed.detail === 'string' ? parsed.detail : JSON.stringify(parsed.detail);
      }
    } catch {
      // Keep default message
    }
    throw new Error(message);
  }
  // 204 No Content
  if (res.status === 204) return undefined as unknown as T;
  return res.json();
}

// ─── Auth ─────────────────────────────────────────────────────
export const authService = {
  login: async (username: string, password: string): Promise<{ access_token: string; token_type: string }> => {
    const formData = new URLSearchParams();
    formData.append('username', username);
    formData.append('password', password);
    const res = await fetch(`${API_BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: formData.toString(),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Login failed [${res.status}]: ${errText}`);
    }
    const data = await res.json();
    tokenStorage.set(data.access_token);
    return data;
  },

  getMe: async (): Promise<User> => {
    return request<User>('/api/auth/me');
  },

  logout: () => {
    fetch("/api/auth/logout", { method: "POST" }).catch(console.error);
    tokenStorage.clear();
  },
};

// ─── Map backend Employee → frontend User ─────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapEmployee(emp: any): User {
  return {
    id: emp.id,
    username: emp.username,
    full_name: emp.full_name || emp.username,
    email: emp.email,
    role: emp.role,
    department: emp.team_id ? `Team ${emp.team_id}` : undefined,
    is_ai_agent: emp.is_ai_agent ?? false,
    is_online: emp.is_online ?? false,
    avatar: emp.avatar_url,
  };
}

// Helper to safely parse JWT base64url payload
function getCurrentUserId(): number | null {
  const token = tokenStorage.get();
  if (!token) return null;
  try {
    const base64Url = token.split('.')[1];
    if (!base64Url) return null;
    let base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const payload = JSON.parse(jsonPayload);
    return parseInt(payload.sub, 10);
  } catch {
    return null;
  }
}


// ─── Map backend Conversation → frontend ChatRoom ─────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mapConversation(conv: any): ChatRoom {
  const members: User[] = (conv.members || []).map((m: any) =>
    m.employee ? mapEmployee(m.employee) : mapEmployee(m)
  );

  let name = conv.name;
  if (!name || name === 'Direct Message') {
    if (conv.type === 'direct' && members.length > 0) {
      const currentUserId = getCurrentUserId();
      const otherMember = members.find((m: User) => m.id !== currentUserId);
      if (otherMember) {
        name = otherMember.full_name || otherMember.username;
      } else {
        name = 'Direct Message';
      }
    } else {
      name = conv.name || 'Direct Message';
    }
  }

  return {
    id: conv.id,
    name,
    is_group: conv.type !== 'direct',
    type: conv.type,
    task_id: conv.task_id,
    team_id: conv.team_id,
    members,
    description: conv.description,
    created_by_id: conv.created_by_id,
  };
}


// ─── UTC Timestamp Normalization ──────────────────────────────
export function ensureUtcIso(dateStr?: string | null): string {
  if (!dateStr) return new Date().toISOString();
  const trimmed = String(dateStr).trim();
  if (trimmed.endsWith('Z') || /[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed}Z`;
}

// ─── Map backend Message → frontend Message ───────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapMessage(msg: any): Message {
  return {
    id: msg.id,
    content: msg.content || '',
    timestamp: ensureUtcIso(msg.created_at || msg.timestamp),
    sender_id: msg.sender_id,
    sender_name: msg.sender?.full_name || msg.sender?.username,
    room_id: msg.conversation_id || msg.room_id,
    task_id: msg.task_id,
    read_by: msg.read_by || [],
    is_ai: msg.is_ai ?? msg.is_ai_message ?? false,
    attachment_url: msg.attachment_url?.replace(/^\/uploads\//, "/api/attachments/"),
    attachment_name: msg.attachment_name,
    attachment_type: msg.attachment_type,
  };
}

// ─── Map backend Task → frontend Task ────────────────────────
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapTask(t: any): Task {
  let status: TaskStatus = 'TODO';
  const rawStatus = (t.status || '').toUpperCase();
  if (rawStatus === 'IN_PROGRESS' || rawStatus === 'INPROGRESS') {
    status = 'IN_PROGRESS';
  } else if (rawStatus === 'COMPLETED' || rawStatus === 'DONE') {
    status = 'COMPLETED';
  } else if (rawStatus === 'BLOCKED') {
    status = 'BLOCKED';
  } else if (rawStatus === 'IN_REVIEW') {
    status = 'IN_REVIEW';
  } else {
    status = 'TODO';
  }

  let priority: TaskPriority = 'MEDIUM';
  const rawPriority = (t.priority || '').toUpperCase();
  if (rawPriority === 'URGENT' || rawPriority === 'CRITICAL') {
    priority = 'URGENT';
  } else if (rawPriority === 'HIGH') {
    priority = 'HIGH';
  } else if (rawPriority === 'LOW') {
    priority = 'LOW';
  } else {
    priority = 'MEDIUM';
  }

  return {
    id: t.id,
    conversation_id: t.conversation_id,
    source_conversation_id: t.source_conversation_id,
    is_exempt: t.is_exempt,
    is_blocked: t.is_blocked,
    blocked_reason: t.blocked_reason,
    expected_completion: t.expected_completion ? ensureUtcIso(t.expected_completion) : undefined,
    escalation_tier: t.escalation_tier,
    title: t.title || 'Untitled Task',
    description: t.description || '',
    status,
    priority,
    assignee_id: t.assignee_id,
    assignee: t.assignee ? mapEmployee(t.assignee) : undefined,
    creator_id: t.creator_id,
    creator: t.creator ? mapEmployee(t.creator) : undefined,
    due_date: t.due_date ? ensureUtcIso(t.due_date) : undefined,
    created_at: ensureUtcIso(t.created_at),
    team_id: t.team_id,
    tags: t.tags || ['Task'],
    acceptance_status: t.acceptance_status || 'accepted',
    rejection_reason: t.rejection_reason || undefined,
    accepted_at: t.accepted_at ? ensureUtcIso(t.accepted_at) : undefined,
  };
}

export const apiService = {
  // ── Users / Employees ─────────────────────────────────────
  getUsers: async (): Promise<User[]> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await request<any[]>('/api/employees');
      return data.map(mapEmployee);
    } catch {
      // Fallback mock users if not authenticated yet
      return [
        { id: 1, username: 'alex_dev', email: 'alex@iryax.com', role: 'Senior Lead', is_online: true },
        { id: 2, username: 'sarah_pm', email: 'sarah@iryax.com', role: 'Product Manager', is_online: true },
        { id: 3, username: 'devon_design', email: 'devon@iryax.com', role: 'UI/UX Designer', is_online: false },
        { id: 4, username: 'iryax_ai', email: 'ai@iryax.com', role: 'AI Task Assistant', is_ai_agent: true, is_online: true },
      ];
    }
  },

  // ── Conversations / Rooms ─────────────────────────────────
  getRooms: async (): Promise<ChatRoom[]> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await request<any[]>('/api/conversations');
      return data.map(mapConversation);
    } catch (error) {
      console.warn('Could not load conversations', error);
      return [];
    }
  },

  getDirectRoom: async (currentUserId: number, targetUserId: number): Promise<ChatRoom> => {
    // POST /api/conversations with type=direct and member_ids
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = await request<any>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({
        type: 'direct',
        member_ids: [currentUserId, targetUserId],
      }),
    });
    return mapConversation(data);
  },

  createChannel: async (name: string, description?: string, memberIds?: number[]): Promise<ChatRoom> => {
    // POST /api/conversations with type=team
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const data = await request<any>('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({
        name,
        description: description || null,
        type: 'team',
        member_ids: memberIds || [],
      }),
    });
    return mapConversation(data);
  },

  updateChannel: async (
    conversationId: number,
    data: { name?: string; description?: string; memberIds?: number[] }
  ): Promise<ChatRoom> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await request<any>(`/api/conversations/${conversationId}`, {
      method: 'PUT',
      body: JSON.stringify({
        name: data.name,
        description: data.description,
        member_ids: data.memberIds,
      }),
    });
    return mapConversation(res);
  },

  deleteChannel: async (conversationId: number): Promise<void> => {
    await request(`/api/conversations/${conversationId}`, {
      method: 'DELETE',
    });
  },

  openTaskDiscussion: async (taskId: number): Promise<ChatRoom> => {
    const conv = await request<any>(`/api/tasks/${taskId}/discussion`, { method: 'POST' });
    return mapConversation(conv);
  },

  previewMessageTask: (messageId: number) => request<any>('/api/tasks/preview-from-message', {
    method: 'POST', body: JSON.stringify({ message_id: messageId }),
  }),

  getPolicies: () => request<any[]>('/api/ai/policies'),
  getAiAnalyses: () => request<any[]>('/api/ai/analyses'),
  getAiActivity: () => request<any[]>('/api/ai/activity'),
  reviewAiAnalysis: (id: number) => request(`/api/ai/analyses/${id}/review`, { method:'POST' }),
  savePolicy: (policy: any) => request<any>(policy.id ? `/api/ai/policies/${policy.id}` : '/api/ai/policies', {
    method: policy.id ? 'PUT' : 'POST', body: JSON.stringify(policy),
  }),
  setTaskExempt: (id: number, isExempt: boolean) => request(`/api/tasks/${id}`, {
    method: 'PATCH', body: JSON.stringify({ is_exempt: isExempt }),
  }),
  clearTaskBlocker: (id: number) => request(`/api/tasks/${id}`, {
    method:'PATCH', body:JSON.stringify({ is_blocked:false, blocked_reason:null, status:'in_progress' }),
  }),

  getUnreadCounts: async (): Promise<{ by_conversation: Record<number, number>; by_user: Record<number, number> }> => {
    try {
      return await request<{ by_conversation: Record<number, number>; by_user: Record<number, number> }>('/api/conversations/unread-counts');
    } catch {
      return { by_conversation: {}, by_user: {} };
    }
  },

  markConversationRead: async (conversationId: number): Promise<void> => {
    try {
      await request(`/api/conversations/${conversationId}/read`, { method: 'POST' });
    } catch (e) {
      console.warn('Failed to mark conversation read', e);
    }
  },

  // ── Messages ──────────────────────────────────────────────
  getMessages: async (roomId: number): Promise<Message[]> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await request<any[]>(`/api/conversations/${roomId}/messages`);
      return data.map(mapMessage);
    } catch {
      return [];
    }
  },

  sendMessage: async (
    roomId: number,
    _senderId: number,
    content: string,
    attachment?: { url: string; name: string; type: string },
    idempotencyKey?: string
  ): Promise<Message> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const payload: any = { content: content || '', idempotency_key: idempotencyKey || crypto.randomUUID() };
    if (attachment) {
      payload.attachment_url = attachment.url;
      payload.attachment_name = attachment.name;
      payload.attachment_type = attachment.type;
    }
    const data = await request<any>(`/api/conversations/${roomId}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return mapMessage(data);
  },

  uploadFile: async (file: File, conversationId: number): Promise<{ url: string; filename: string; content_type: string; size_bytes: number }> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('conversation_id', String(conversationId));
    const token = tokenStorage.get();
    const url = `${API_BASE}/api/attachments/upload`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: formData,
    });
    if (!res.ok) {
      let errDetail = 'Upload failed';
      try {
        const errJson = await res.json();
        errDetail = errJson.detail || errDetail;
      } catch {
        errDetail = await res.text();
      }
      throw new Error(errDetail);
    }
    return res.json();
  },

  // ── Tasks ─────────────────────────────────────────────────
  getTasks: async (): Promise<Task[]> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await request<any[]>('/api/tasks');
      return data.map(mapTask);
    } catch (err) {
      console.warn('Failed to load tasks from backend:', err);
      return [];
    }
  },

  createTask: async (task: Partial<Task>): Promise<Task> => {
    const payload = {
      title: task.title,
      description: task.description || '',
      status: task.status ? (task.status === 'TODO' ? 'pending' : task.status.toLowerCase()) : 'pending',
      priority: task.priority ? (task.priority === 'URGENT' ? 'critical' : task.priority.toLowerCase()) : 'medium',
      assignee_id: task.assignee_id,
      due_date: task.due_date ? new Date(task.due_date).toISOString() : null,
      team_id: task.team_id,
      tags: task.tags,
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await request<any>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return mapTask(res);
  },

  updateTaskStatus: async (taskId: number, status: Task['status']): Promise<Task> => {
    const backendStatus = status === 'TODO' ? 'pending' : status.toLowerCase();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await request<any>(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: backendStatus }),
    });
    return mapTask(res);
  },

  updateTask: async (taskId: number, task: TaskUpdateInput): Promise<Task> => {
    const payload = {
      title: task.title,
      description: task.description,
      status: task.status === 'TODO' ? 'pending' : task.status.toLowerCase(),
      priority: task.priority === 'URGENT' ? 'critical' : task.priority.toLowerCase(),
      assignee_id: task.assignee_id,
      due_date: task.due_date === null ? null : task.due_date ? new Date(task.due_date).toISOString() : undefined,
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await request<any>(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
    return mapTask(res);
  },

  convertMessageToTask: async (payload: {
    message_id: number;
    title?: string;
    assignee_id?: number;
    due_date?: string;
    priority?: TaskPriority;
  }): Promise<Task> => {
    const backendPriority = payload.priority ? (payload.priority === 'URGENT' ? 'critical' : payload.priority.toLowerCase()) : 'medium';
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await request<any>('/api/tasks/convert-from-message', {
      method: 'POST',
      body: JSON.stringify({
        message_id: payload.message_id,
        title: payload.title,
        assignee_id: payload.assignee_id,
        due_date: payload.due_date ? new Date(payload.due_date).toISOString() : null,
        priority: backendPriority,
      }),
    });
    return mapTask(res);
  },

  acceptTask: async (taskId: number): Promise<Task> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await request<any>(`/api/tasks/${taskId}/accept`, {
      method: 'POST',
    });
    return mapTask(res);
  },

  rejectTask: async (taskId: number, reason: string): Promise<Task> => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await request<any>(`/api/tasks/${taskId}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    return mapTask(res);
  },

  deleteTask: async (taskId: number): Promise<void> => {
    await request(`/api/tasks/${taskId}`, {
      method: 'DELETE',
    });
  },

  deleteMessage: async (messageId: number, mode: 'for_me' | 'for_everyone' = 'for_everyone'): Promise<void> => {
    await request(`/api/messages/${messageId}?mode=${mode}`, {
      method: 'DELETE',
    });
  },

  // ── Search ─────────────────────────────────────────────────
  searchMessages: async (q: string, conversationId?: number): Promise<Message[]> => {
    try {
      const params = new URLSearchParams({ q });
      if (conversationId) params.append('conversation_id', String(conversationId));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await request<any[]>(`/api/search/messages?${params}`);
      return data.map(mapMessage);
    } catch {
      return [];
    }
  },

  searchEmployees: async (q: string): Promise<User[]> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await request<any[]>(`/api/search/employees?q=${encodeURIComponent(q)}`);
      return data.map(mapEmployee);
    } catch {
      return [];
    }
  },

  searchTasks: async (q: string): Promise<Task[]> => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data = await request<any[]>(`/api/search/tasks?q=${encodeURIComponent(q)}`);
      return data.map(mapTask);
    } catch {
      return [];
    }
  },

  // ── Teams ─────────────────────────────────────────────────
  getTeams: async (): Promise<Team[]> => {
    try {
      return await request<Team[]>('/api/teams');
    } catch {
      return [
        { id: 1, name: 'Core Engineering', description: 'Backend APIs, Database & Real-Time Stack', lead_id: 1, members_count: 5 },
        { id: 2, name: 'Product & Design', description: 'UI Architecture, UX Flows, Design Systems', lead_id: 2, members_count: 3 },
        { id: 3, name: 'AI & Data Science', description: 'Automated Copilot, Natural Language Queries', lead_id: 4, members_count: 2 },
      ];
    }
  },

  getMeetings: async (): Promise<CalendarMeeting[]> => {
    return request<CalendarMeeting[]>('/api/meetings');
  },

  createMeeting: async (meeting: CalendarMeetingCreate): Promise<CalendarMeeting> => {
    return request<CalendarMeeting>('/api/meetings', {
      method: 'POST',
      body: JSON.stringify(meeting),
    });
  },

  deleteMeeting: async (id: number): Promise<void> => {
    return request<void>(`/api/meetings/${id}`, {
      method: 'DELETE',
    });
  },

  // ── Notifications ─────────────────────────────────────────
  getNotifications: async (): Promise<AppNotification[]> => {
    try {
      const data = await request<any[]>('/api/notifications');
      if (Array.isArray(data)) {
        return data.map(n => {
          let mappedType: AppNotification['type'] = 'info';
          if (n.type === 'message') mappedType = 'chat';
          else if (n.type === 'meeting_reminder') mappedType = 'info';
          else if (n.type?.startsWith('task')) mappedType = 'task';
          else if (n.type === 'mention') mappedType = 'mention';
          else if (n.type === 'call') mappedType = 'call';
          else if (n.type === 'warning' || n.type === 'escalation') mappedType = 'warning';

          return {
            id: n.id,
            title: n.title,
            message: n.body || n.message || '',
            type: mappedType,
            read: Boolean(n.is_read ?? n.read),
            timestamp: ensureUtcIso(n.created_at || n.timestamp),
            task_id: n.task_id,
            conversation_id: n.conversation_id,
          };
        });
      }
      return [];
    } catch {
      return [];
    }
  },

  markNotificationRead: async (id: number): Promise<void> => {
    try {
      await request(`/api/notifications/${id}/read`, { method: 'POST' });
    } catch (e) {
      console.warn('Failed to mark notification read on backend', e);
    }
  },

  markAllNotificationsRead: async (): Promise<void> => {
    try {
      await request('/api/notifications/read-all', { method: 'POST' });
    } catch (e) {
      console.warn('Failed to mark all notifications read on backend', e);
    }
  },

  clearNotifications: async (): Promise<void> => {
    try {
      await request('/api/notifications', { method: 'DELETE' });
    } catch (e) {
      console.warn('Failed to clear notifications on backend', e);
    }
  },

  deleteNotification: async (id: number): Promise<void> => {
    try {
      await request(`/api/notifications/${id}`, { method: 'DELETE' });
    } catch (e) {
      console.warn('Failed to delete notification on backend', e);
    }
  },

  // ── AI Assistance ─────────────────────────────────────────
  askAiCopilot: async (prompt: string): Promise<{ response: string }> => {
    try {
      return await request<{ response: string }>('/api/ai/query', {
        method: 'POST',
        body: JSON.stringify({ prompt }),
      });
    } catch {
      return { response: 'The workspace summary is unavailable. Please retry when the server connection is restored.' };
    }
  },
};
