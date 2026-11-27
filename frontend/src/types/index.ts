export interface User {
  id: number;
  username: string;
  full_name?: string;
  email?: string;
  role?: string;
  department?: string;
  is_ai_agent?: boolean;
  is_online?: boolean;
  avatar?: string;
}

export type TaskStatus = 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'COMPLETED' | 'BLOCKED';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';

export interface Task {
  is_blocked?: boolean;
  blocked_reason?: string;
  expected_completion?: string;
  escalation_tier?: string;
  conversation_id?: number;
  source_conversation_id?: number;
  is_exempt?: boolean;
  id: number;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee_id?: number;
  assignee?: User;
  creator_id?: number;
  creator?: User;
  due_date?: string;
  created_at?: string;
  team_id?: number;
  tags?: string[];
  acceptance_status?: 'pending' | 'accepted' | 'rejected' | 'unassigned';
  rejection_reason?: string;
  accepted_at?: string;
}

export type TaskUpdateInput = Pick<Task, 'title' | 'description' | 'status' | 'priority'> & {
  assignee_id?: number;
  due_date?: string | null;
};

export interface ChatRoom {
  id: number;
  name: string;
  is_group: boolean;
  type?: 'direct' | 'group' | 'channel' | 'team' | 'task';
  task_id?: number;
  team_id?: number;
  members?: User[];
  description?: string;
  created_by_id?: number;
  unread_count?: number;
  last_message?: string;
  last_message_time?: string;
}


export interface Message {
  task_id?: number;
  read_by?: number[];
  id: number;
  content: string;
  timestamp: string;
  sender_id: number;
  sender_name?: string;
  room_id: number;
  is_ai?: boolean;
  attachments?: string[];
  attachment_url?: string;
  attachment_name?: string;
  attachment_type?: string;
}

export interface Team {
  id: number;
  name: string;
  description?: string;
  lead_id?: number;
  members_count?: number;
  members?: User[];
}

export interface CalendarMeeting {
  id: number;
  title: string;
  organizer_id: number;
  starts_at: string;
  duration_minutes: number;
  attendees: User[];
}

export interface CalendarMeetingCreate {
  title: string;
  starts_at: string;
  duration_minutes: number;
  attendee_ids: number[];
}

export interface AppNotification {
  id: number;
  title: string;
  message: string;
  type: 'info' | 'task' | 'chat' | 'mention' | 'warning' | 'call';
  read: boolean;
  timestamp: string;
  link?: string;
  task_id?: number;
  conversation_id?: number;
}

export interface WSEvent {
  type: string;
  payload?: any;
  user_id?: number;
  room_id?: number;
  is_typing?: boolean;
  message?: Message;
  task?: Task;
  notification?: AppNotification;
}

export interface IncomingCall {
  roomId: number;
  type: 'audio' | 'video';
  callerId: number;
}
