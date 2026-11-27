import React, { useRef, useEffect, useState } from 'react';
import {
  Send, MessageSquare, Phone, Video, Search, Monitor, Menu,
  Smile, CornerUpLeft, Copy, Paperclip, FileText, Upload, X, CheckSquare, Plus,
  Download, Loader2, CheckCircle2, Clock, Calendar, ArrowRight, ArrowLeft, RotateCcw, AlertTriangle, Filter,
  Trash2, User, Users, AtSign, MoreVertical, Edit3, CheckCheck
} from 'lucide-react';
import { useChat } from '../context/ChatContext';
import { useAuth } from '../context/AuthContext';
import { useTasks } from '../context/TaskContext';
import { useNotifications } from '../context/NotificationContext';
import { apiService, ensureUtcIso } from '../services/api';
import { GlobalSearchModal } from '../components/common/GlobalSearchModal';
import { DeclineTaskModal } from '../components/common/DeclineTaskModal';
import { EditChannelModal } from '../components/common/EditChannelModal';
import { DeleteChannelModal } from '../components/common/DeleteChannelModal';
import { ScheduleMeetingModal } from '../components/common/ScheduleMeetingModal';
import type { ActiveTab } from '../components/layout/AppShell';
import type { Task, TaskPriority, TaskStatus, ChatRoom } from '../types';

const AV_COLORS = ['#059669', '#0284c7', '#0d9488', '#2563eb', '#10b981', '#0369a1'];

function getInitials(name: string) {
  return name.split(/[\s_]+/).map(p => p[0]).join('').toUpperCase().slice(0, 2);
}

function formatDatePill(isoString: string): string {
  try {
    const date = new Date(ensureUtcIso(isoString));
    if (isNaN(date.getTime())) return '';
    const now = new Date();
    const isToday = date.toDateString() === now.toDateString();
    if (isToday) return 'TODAY';

    const yesterday = new Date();
    yesterday.setDate(now.getDate() - 1);
    if (date.toDateString() === yesterday.toDateString()) return 'YESTERDAY';

    return date.toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).toUpperCase();
  } catch {
    return '';
  }
}

function formatMessageContent(content: string) {
  const assignmentDatesFormatted = content.replace(/^Due date: (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) UTC$/gm, (line, timestamp: string) => {
    const utcDate = new Date(`${timestamp.replace(' ', 'T')}:00Z`);
    if (Number.isNaN(utcDate.getTime())) return line;

    const istDate = new Date(utcDate.getTime() + 330 * 60 * 1000);
    return `Due date: ${istDate.toISOString().slice(0, 16).replace('T', ' ')} IST`;
  });

  return assignmentDatesFormatted.replace(
    /\b(\d{2}) ([A-Z][a-z]{2}) (\d{4}) (\d{2}):(\d{2}) UTC\b/g,
    (match, day: string, month: string, year: string, hour: string, minute: string) => {
      const monthIndex = new Date(`${month} 1, 2000`).getMonth();
      if (Number.isNaN(monthIndex)) return match;
      const utcDate = new Date(Date.UTC(Number(year), monthIndex, Number(day), Number(hour), Number(minute)));
      const istDate = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(utcDate);
      return `${istDate} IST`;
    },
  );
}

function formatBytes(bytes: number, decimals = 1) {
  if (!+bytes) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

interface ThreadReply {
  id: string;
  senderName: string;
  senderId: number;
  content: string;
  timestamp: string;
}

interface MessageReaction {
  emoji: string;
  count: number;
  users: string[];
}

interface ChatPageProps {
  setActiveTab?: (tab: ActiveTab) => void;
  openCreateTaskModal?: () => void;
}

export const ChatPage: React.FC<ChatPageProps> = ({ setActiveTab: setParentActiveTab, openCreateTaskModal }) => {
  const {
    activeRoom, setActiveRoom, rooms, messages, typingUsers, sendMessage, sendTyping, openTaskChat,
    startCall, activeRoomCalls, joinActiveCall, activeCall, deleteMessage, setMobileDrawerOpen
  } = useChat();
  const { currentUser, users } = useAuth();
  const { tasks, convertMessageToTask, updateStatus, acceptTask } = useTasks();
  const { addNotification } = useNotifications();
  const isAdmin = currentUser?.role === 'admin';

  // Automatically select first room if none is selected
  useEffect(() => {
    if (!activeRoom && rooms && rooms.length > 0) {
      setActiveRoom(rooms[0]);
    }
  }, [activeRoom, rooms, setActiveRoom]);

  // Convert Message to Task modal state
  const [convertingMsg, setConvertingMsg] = useState<any | null>(null);
  const [convertTitle, setConvertTitle] = useState('');
  const [convertAssigneeId, setConvertAssigneeId] = useState<number | undefined>(undefined);
  const [convertPriority, setConvertPriority] = useState<TaskPriority>('MEDIUM');
  const [convertDueDate, setConvertDueDate] = useState('');
  const [isConverting, setIsConverting] = useState(false);

  // Decline task modal state & accept loading state
  const [decliningTask, setDecliningTask] = useState<Task | null>(null);
  const [isAcceptingTaskId, setIsAcceptingTaskId] = useState<number | null>(null);

  // Message deletion modal state
  const [messageToDelete, setMessageToDelete] = useState<any | null>(null);
  const [isDeletingMessage, setIsDeletingMessage] = useState(false);

  // Planner board search & filters
  const [plannerFilter, setPlannerFilter] = useState('');
  const [plannerOnlyMine, setPlannerOnlyMine] = useState(false);
  const [updatingTaskId, setUpdatingTaskId] = useState<number | null>(null);

  const roomCall = activeRoom ? activeRoomCalls[activeRoom.id] : null;
  const isCallActiveInThisRoom = Boolean(roomCall?.isActive);
  const isUserInCall = Boolean(activeCall && activeCall.room.id === activeRoom?.id);
  const showJoinCallBanner = isCallActiveInThisRoom && !isUserInCall;

  const [input, setInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isUploadingTabFile, setIsUploadingTabFile] = useState(false);

  const [activeTab, setActiveTab] = useState<'posts' | 'files' | 'notes' | 'planner'>('posts');
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [channelToEdit, setChannelToEdit] = useState<ChatRoom | null>(null);
  const [channelToDelete, setChannelToDelete] = useState<ChatRoom | null>(null);
  const [channelHeaderMenuOpen, setChannelHeaderMenuOpen] = useState(false);
  const [isScheduleMeetingOpen, setIsScheduleMeetingOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' ? window.innerWidth <= 1024 : false);

  const handleMeetingCreatedInChat = async (meeting: any) => {
    try {
      const startTimeFormatted = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(meeting.starts_at));

      await sendMessage(`📅 **Meeting Scheduled: ${meeting.title}**\n🕒 Starts: ${startTimeFormatted} (${meeting.duration_minutes}m)\n🔗 View or join anytime from the Calendar tab.`);

      addNotification({
        title: 'Meeting Scheduled',
        message: `"${meeting.title}" scheduled for ${startTimeFormatted}`,
        type: 'info',
      });
    } catch (e) {
      console.warn('Could not post meeting announcement to chat:', e);
    }
  };

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 1024);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    if (!channelHeaderMenuOpen) return;
    const handleDocClick = () => setChannelHeaderMenuOpen(false);
    window.addEventListener('click', handleDocClick);
    return () => window.removeEventListener('click', handleDocClick);
  }, [channelHeaderMenuOpen]);
  const [activeThreadMsgId, setActiveThreadMsgId] = useState<number | null>(null);
  const [threadReplies, setThreadReplies] = useState<Record<number, ThreadReply[]>>({
    1: [
      { id: 'tr1', senderName: 'Rohith', senderId: 3, content: 'Checking the deployment logs now. Looks clean!', timestamp: new Date().toISOString() }
    ]
  });
  const [threadInput, setThreadInput] = useState('');
  const [reactionsMap, setReactionsMap] = useState<Record<number, MessageReaction[]>>({
    1: [{ emoji: '👍', count: 2, users: ['Manideep', 'Rohith'] }, { emoji: '🔥', count: 1, users: ['Bharath'] }]
  });

  const [filesList] = useState([
    { name: 'Architecture_Blueprint_v2.pdf', size: '3.1 MB', uploader: 'Manideep', date: 'Oct 02, 2026' },
    { name: 'Database_Indexes_Summary.xlsx', size: '850 KB', uploader: 'Rohith', date: 'Oct 01, 2026' },
    { name: 'UI_Design_Tokens_Teams.json', size: '120 KB', uploader: 'Bharath', date: 'Sep 29, 2026' }
  ]);

  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const threadBottomRef = useRef<HTMLDivElement>(null);
  const typingTimer = useRef<any>(null);
  const chatFileInputRef = useRef<HTMLInputElement>(null);
  const tabFileInputRef = useRef<HTMLInputElement>(null);
  const chatInputRef = useRef<HTMLInputElement>(null);

  // @mention autocomplete state
  const [mentionQuery, setMentionQuery] = useState('');
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionStart, setMentionStart] = useState(-1);

  useEffect(() => {
    if (messagesContainerRef.current) {
      messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
    }
  }, [messages, typingUsers, activeTab]);

  useEffect(() => {
    if (threadBottomRef.current) {
      threadBottomRef.current.scrollTop = threadBottomRef.current.scrollHeight;
    }
  }, [threadReplies, activeThreadMsgId]);

  const handleInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInput(val);
    sendTyping(true);
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => sendTyping(false), 2000);

    // Detect @mention trigger
    const cursor = e.target.selectionStart ?? val.length;
    const textBefore = val.slice(0, cursor);
    const mentionMatch = textBefore.match(/@(\w*)$/);
    if (mentionMatch) {
      setMentionQuery(mentionMatch[1].toLowerCase());
      setMentionStart(cursor - mentionMatch[0].length);
      setMentionOpen(true);
    } else {
      setMentionOpen(false);
      setMentionQuery('');
      setMentionStart(-1);
    }
  };

  const insertMention = (username: string) => {
    if (mentionStart === -1) return;
    const before = input.slice(0, mentionStart);
    const after = input.slice(chatInputRef.current?.selectionStart ?? input.length);
    const newVal = `${before}@${username} ${after}`;
    setInput(newVal);
    setMentionOpen(false);
    setMentionQuery('');
    setMentionStart(-1);
    setTimeout(() => chatInputRef.current?.focus(), 0);
  };

  const filteredMentionUsers = users.filter(u =>
    !mentionQuery || u.username.toLowerCase().includes(mentionQuery) || (u.full_name || '').toLowerCase().includes(mentionQuery)
  ).slice(0, 6);

  const handleChatFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setSelectedFile(file);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() && !selectedFile) return;
    const text = input;
    setInput('');
    sendTyping(false);

    let attachmentPayload: { url: string; name: string; type: string } | undefined = undefined;

    if (selectedFile) {
      setIsUploading(true);
      try {
        const uploadRes = await apiService.uploadFile(selectedFile, activeRoom!.id);
        attachmentPayload = {
          url: uploadRes.url,
          name: uploadRes.filename,
          type: uploadRes.content_type,
        };
        setSelectedFile(null);
        if (chatFileInputRef.current) chatFileInputRef.current.value = '';
      } catch (err: any) {
        console.error('File upload failed:', err);
        addNotification({
          title: 'Upload Failed',
          message: err.message || 'Could not upload file.',
          type: 'warning',
        });
        setIsUploading(false);
        return;
      } finally {
        setIsUploading(false);
      }
    }

    await sendMessage(text, attachmentPayload);
  };

  const handleAddReaction = (msgId: number, emoji: string) => {
    const currentUserName = currentUser?.full_name || currentUser?.username || 'You';
    setReactionsMap(prev => {
      const existing = prev[msgId] || [];
      const found = existing.find(r => r.emoji === emoji);
      let updated: MessageReaction[];
      if (found) {
        if (found.users.includes(currentUserName)) {
          updated = existing.map(r => r.emoji === emoji ? { ...r, count: r.count - 1, users: r.users.filter(u => u !== currentUserName) } : r).filter(r => r.count > 0);
        } else {
          updated = existing.map(r => r.emoji === emoji ? { ...r, count: r.count + 1, users: [...r.users, currentUserName] } : r);
        }
      } else {
        updated = [...existing, { emoji, count: 1, users: [currentUserName] }];
      }
      return { ...prev, [msgId]: updated };
    });
  };

  const conversionPreview = useRef(0);
  const handleOpenConvertModal = async (msg: any) => {
    const previewId = ++conversionPreview.current;
    setConvertingMsg(msg);
    const defaultTitle = msg.content
      ? (msg.content.length > 70 ? msg.content.slice(0, 67) + '...' : msg.content)
      : (msg.attachment_name ? `Review file: ${msg.attachment_name}` : 'Task from chat');
    setConvertTitle(defaultTitle);

    // Intelligently default assignee: in DMs, suggest the other person; otherwise default to current user
    let defaultAssignee = currentUser?.id;
    if (activeRoom?.members && activeRoom.members.length > 0) {
      const otherUser = activeRoom.members.find(m => m.id !== currentUser?.id);
      if (otherUser) {
        defaultAssignee = otherUser.id;
      }
    } else if (msg.sender_id && msg.sender_id !== currentUser?.id) {
      defaultAssignee = msg.sender_id;
    }
    setConvertAssigneeId(defaultAssignee);
    setConvertPriority('MEDIUM');
    setConvertDueDate('');
    try {
      const preview = await apiService.previewMessageTask(msg.id);
      if (previewId !== conversionPreview.current) return;
      setConvertTitle(preview.title);
      if (preview.assignee_id) setConvertAssigneeId(preview.assignee_id);
      setConvertPriority(preview.priority === 'critical' ? 'URGENT' : preview.priority.toUpperCase());
      if (preview.due_date) {
        const date = new Date(preview.due_date);
        const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
        setConvertDueDate(local.toISOString().slice(0, 16));
      }
      if (preview.notes?.length) addNotification({ title: 'Review task suggestions', message: preview.notes.join(' '), type: 'info' });
    } catch (error) { console.warn('Could not suggest task fields', error); }
  };

  const handleConfirmConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertingMsg || !convertTitle.trim()) return;
    setIsConverting(true);
    try {
      const newTask = await convertMessageToTask({
        message_id: convertingMsg.id,
        title: convertTitle.trim(),
        assignee_id: convertAssigneeId,
        due_date: convertDueDate ? new Date(convertDueDate).toISOString() : undefined,
        priority: convertPriority,
      });
      addNotification({
        title: 'Task Created from Message',
        message: `"${newTask.title}" has been successfully created and linked!`,
        type: 'task',
      });
      setConvertingMsg(null);
    } catch (err: any) {
      addNotification({
        title: 'Failed to create task',
        message: err.message || 'Could not convert message to task.',
        type: 'warning',
      });
    } finally {
      setIsConverting(false);
    }
  };

  const handleUpdateTaskStatus = async (taskId: number, newStatus: TaskStatus) => {
    setUpdatingTaskId(taskId);
    try {
      await updateStatus(taskId, newStatus);
      addNotification({
        title: 'Task Status Updated',
        message: `Task moved to ${newStatus.replace('_', ' ')}.`,
        type: 'info',
      });
    } catch (err: any) {
      addNotification({
        title: 'Update Failed',
        message: err.message || 'Could not update task status.',
        type: 'warning',
      });
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleAcceptTask = async (task: Task) => {
    setIsAcceptingTaskId(task.id);
    try {
      await acceptTask(task.id);
      addNotification({
        title: 'Task Accepted',
        message: `You accepted "${task.title}". The task creator was notified.`,
        type: 'task',
      });
    } catch (err: any) {
      addNotification({
        title: 'Failed to accept task',
        message: err.message || 'Could not accept task.',
        type: 'warning',
      });
    } finally {
      setIsAcceptingTaskId(null);
    }
  };

  const handleSendThreadReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!threadInput.trim() || activeThreadMsgId === null) return;

    const newReply: ThreadReply = {
      id: Date.now().toString(),
      senderName: currentUser?.full_name || currentUser?.username || 'You',
      senderId: currentUser?.id || 0,
      content: threadInput,
      timestamp: new Date().toISOString()
    };

    setThreadReplies(prev => ({
      ...prev,
      [activeThreadMsgId]: [...(prev[activeThreadMsgId] || []), newReply]
    }));
    setThreadInput('');
  };

  const handleTabFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeRoom) return;

    setIsUploadingTabFile(true);
    try {
      const uploadRes = await apiService.uploadFile(file, activeRoom!.id);
      await sendMessage(`Shared a file: ${uploadRes.filename}`, {
        url: uploadRes.url,
        name: uploadRes.filename,
        type: uploadRes.content_type,
      });
      addNotification({
        title: 'File Uploaded',
        message: `${uploadRes.filename} was uploaded to #${activeRoom.name}`,
        type: 'info',
      });
    } catch (err: any) {
      console.error('File upload failed:', err);
      addNotification({
        title: 'Upload Failed',
        message: err.message || 'Could not upload file.',
        type: 'warning',
      });
    } finally {
      setIsUploadingTabFile(false);
      if (tabFileInputRef.current) tabFileInputRef.current.value = '';
    }
  };

  const insertFormatting = (prefix: string, suffix: string = '') => {
    setInput(prev => `${prev}${prefix}${suffix}`);
  };

  if (!activeRoom) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, height: '100%', background: 'var(--teams-bg)', overflow: 'hidden' }}>
        {/* Fallback header so header is never missing */}
        <div className="chat-header-bar" style={{
          height: 48,
          minHeight: 48,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          padding: isMobile ? '0 10px' : '0 20px',
          borderBottom: '1px solid var(--teams-border)',
          background: 'var(--teams-panel)',
          width: '100%',
          boxSizing: 'border-box',
          flexShrink: 0,
          position: 'sticky',
          top: 0,
          zIndex: 100,
        }}>
          {isMobile && (
            <button
              onClick={() => setMobileDrawerOpen(true)}
              style={{
                background: 'rgba(123, 104, 238, 0.18)',
                border: '1px solid rgba(123, 104, 238, 0.4)',
                color: '#fff',
                borderRadius: 7,
                padding: '6px 10px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <Menu size={16} />
              <span>Channels</span>
            </button>
          )}
          <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-main)' }}>
            Team Chat
          </span>
        </div>

        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 16, color: 'var(--text-subtle)', height: '100%' }}>
          <MessageSquare size={52} strokeWidth={1} color="var(--primary)" />
          <div style={{ textAlign: 'center' }}>
            <p style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-main)', marginBottom: 6 }}>
              Select a conversation
            </p>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', marginBottom: 14 }}>Choose a channel or direct message to chat and start calls</p>
            {isMobile && (
              <button
                onClick={() => setMobileDrawerOpen(true)}
                style={{
                  background: 'var(--primary)',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 8,
                  padding: '8px 16px',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Menu size={16} />
                <span>Open Conversations</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const targetThreadMsg = messages.find(m => m.id === activeThreadMsgId);

  return (
    <div style={{ display: 'flex', flex: 1, height: '100%', background: 'var(--teams-bg)', overflow: 'hidden', position: 'relative' }}>

      {/* Main Channel / Chat Column */}
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', minWidth: 0 }}>

        {/* Teams Header with Calling Controls */}
        {/* WhatsApp Chat Header */}
        <div className="chat-header-bar" style={{
          height: 59,
          minHeight: 59,
          display: 'flex',
          alignItems: 'center',
          gap: isMobile ? 8 : 12,
          padding: isMobile ? '0 10px' : '0 18px',
          borderBottom: '1px solid #d1d7db',
          background: '#f0f2f5',
          width: '100%',
          maxWidth: '100%',
          boxSizing: 'border-box',
          flexShrink: 0,
          position: 'sticky',
          top: 0,
          zIndex: 100,
        }}>
          {/* Mobile drawer toggle */}
          <button
            className="mobile-menu-btn"
            onClick={() => setMobileDrawerOpen(true)}
            title="Channels & Teammates"
            style={{
              background: 'transparent',
              border: 'none',
              cursor: 'pointer',
              color: '#54656f',
              padding: 6,
              borderRadius: 6,
              display: isMobile ? 'inline-flex' : 'none',
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 2,
              flexShrink: 0,
            }}
          >
            <Menu size={18} />
          </button>

          {/* WhatsApp Circular Avatar with Online dot */}
          <div style={{ position: 'relative', width: 40, height: 40, flexShrink: 0 }}>
            <div style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              background: activeRoom.is_group ? '#e1f5fe' : '#d9fdd3',
              color: activeRoom.is_group ? '#0284c7' : '#00a884',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: 14,
            }}>
              {activeRoom.is_group ? <Users size={18} /> : getInitials(activeRoom.name)}
            </div>
            {!activeRoom.is_group && (
              <span style={{
                position: 'absolute',
                bottom: 1,
                right: 1,
                width: 10,
                height: 10,
                borderRadius: '50%',
                background: '#25d366',
                border: '2px solid #f0f2f5',
              }} />
            )}
          </div>

          {/* Contact / Channel Name and Status */}
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 }}>
            <span style={{
              fontSize: 16,
              fontWeight: 600,
              color: '#111b21',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: isMobile ? 130 : 280,
            }}>
              {activeRoom.name}
            </span>
            <span style={{
              fontSize: 12,
              color: '#667781',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: isMobile ? 130 : 320,
            }}>
              {activeRoom.is_group
                ? (activeRoom.members ? `${activeRoom.members.length} participants` : (activeRoom.description || 'Channel'))
                : 'online'}
            </span>
          </div>

          {/* Action icons (Video, Voice, Screen, Schedule, Search) */}
          <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 4 : 6, flexShrink: 0 }}>
            <button
              className="header-call-btn header-call-video"
              onClick={() => startCall('video')}
              title="Start video call"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                background: 'transparent',
                border: 'none',
                color: '#54656f',
                borderRadius: 20,
                padding: isMobile ? '6px' : '6px 10px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = '#e9edef'; e.currentTarget.style.color = '#00a884'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#54656f'; }}
            >
              <Video size={18} />
              <span style={{ display: isMobile ? 'none' : 'inline' }}>Video</span>
            </button>

            <button
              className="header-call-btn header-call-audio"
              onClick={() => startCall('audio')}
              title="Start voice call"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                background: 'transparent',
                border: 'none',
                color: '#54656f',
                borderRadius: 20,
                padding: isMobile ? '6px' : '6px 10px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = '#e9edef'; e.currentTarget.style.color = '#00a884'; }}
              onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#54656f'; }}
            >
              <Phone size={17} />
              <span style={{ display: isMobile ? 'none' : 'inline' }}>Voice</span>
            </button>

            {!isMobile && (
              <button
                className="header-btn-screenshare"
                onClick={() => startCall('video', undefined, true)}
                title="Share Screen & Call"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 5,
                  background: 'transparent',
                  border: 'none',
                  color: '#54656f',
                  borderRadius: 20,
                  padding: '6px 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
                onMouseEnter={e => { e.currentTarget.style.background = '#e9edef'; e.currentTarget.style.color = '#00a884'; }}
                onMouseLeave={e => { e.currentTarget.style.background = 'transparent'; e.currentTarget.style.color = '#54656f'; }}
              >
                <Monitor size={17} />
                <span>Screen</span>
              </button>
            )}

            <button
              className="header-call-btn header-btn-schedule"
              onClick={() => setIsScheduleMeetingOpen(true)}
              title="Schedule a Meeting"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 5,
                background: '#00a884',
                border: 'none',
                color: '#ffffff',
                borderRadius: 18,
                padding: isMobile ? '6px 10px' : '6px 12px',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 1px 3px rgba(0, 168, 132, 0.3)',
                transition: 'all 0.15s ease',
              }}
              onMouseEnter={e => (e.currentTarget.style.background = '#008069')}
              onMouseLeave={e => (e.currentTarget.style.background = '#00a884')}
            >
              <Calendar size={15} />
              <span style={{ display: isMobile ? 'none' : 'inline' }}>Schedule</span>
            </button>

            {!isMobile && (
              <button
                onClick={() => setShowSearchModal(true)}
                title="Search messages & items"
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: '#54656f',
                  display: 'flex',
                  padding: 8,
                  borderRadius: '50%',
                  transition: 'background 0.15s ease',
                }}
                onMouseEnter={e => (e.currentTarget.style.background = '#e9edef')}
                onMouseLeave={e => (e.currentTarget.style.background = 'none')}
              >
                <Search size={18} />
              </button>
            )}
          </div>

          {/* Channel Management Menu (For team/group channels) */}
          {activeRoom.is_group && (currentUser?.role === 'admin' || currentUser?.role === 'team_lead' || activeRoom.created_by_id === currentUser?.id) && (
            <div style={{ position: 'relative' }}>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setChannelHeaderMenuOpen(prev => !prev);
                }}
                title="Channel Options (Edit / Delete)"
                style={{
                  background: channelHeaderMenuOpen ? 'var(--teams-hover)' : 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: channelHeaderMenuOpen ? 'var(--primary)' : '#64748b',
                  display: 'flex',
                  padding: 6,
                  borderRadius: 6,
                  transition: 'all 0.12s ease',
                }}
                onMouseEnter={e => (e.currentTarget.style.background = 'var(--teams-hover)')}
                onMouseLeave={e => (e.currentTarget.style.background = channelHeaderMenuOpen ? 'var(--teams-hover)' : 'none')}
              >
                <MoreVertical size={16} />
              </button>

              {channelHeaderMenuOpen && (
                <div
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: '100%',
                    marginTop: 6,
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderRadius: 8,
                    boxShadow: '0 10px 25px rgba(15, 23, 42, 0.12)',
                    padding: 4,
                    zIndex: 999,
                    minWidth: 150,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                  }}
                  onClick={e => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setChannelHeaderMenuOpen(false);
                      setChannelToEdit(activeRoom);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '7px 12px',
                      background: 'transparent',
                      border: 'none',
                      borderRadius: 6,
                      color: 'var(--text-main)',
                      fontSize: 12.5,
                      fontWeight: 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                      width: '100%',
                      transition: 'all 0.12s ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'var(--teams-hover)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <Edit3 size={14} color="var(--primary)" />
                    <span>Edit Channel</span>
                  </button>

                  <div style={{ height: 1, background: '#e2e8f0', margin: '2px 4px' }} />

                  <button
                    type="button"
                    onClick={() => {
                      setChannelHeaderMenuOpen(false);
                      setChannelToDelete(activeRoom);
                    }}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '7px 12px',
                      background: 'transparent',
                      border: 'none',
                      borderRadius: 6,
                      color: '#e11d48',
                      fontSize: 12.5,
                      fontWeight: 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                      width: '100%',
                      transition: 'all 0.12s ease',
                    }}
                    onMouseEnter={e => (e.currentTarget.style.background = 'rgba(225, 29, 72, 0.08)')}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    <Trash2 size={14} color="#e11d48" />
                    <span>Delete Channel</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Active Call In Progress Banner */}
        {showJoinCallBanner && (
          <div style={{
            background: 'linear-gradient(90deg, rgba(16, 185, 129, 0.16) 0%, rgba(5, 150, 105, 0.12) 50%, rgba(16, 185, 129, 0.06) 100%)',
            borderBottom: '1px solid rgba(16, 185, 129, 0.35)',
            boxShadow: '0 4px 18px rgba(0, 0, 0, 0.2)',
            padding: '10px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            zIndex: 10,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                background: 'rgba(16, 185, 129, 0.22)',
                border: '1.5px solid rgba(16, 185, 129, 0.6)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#10b981',
                boxShadow: '0 0 14px rgba(16, 185, 129, 0.35)',
                position: 'relative',
                flexShrink: 0,
              }}>
                {roomCall?.type === 'audio' ? <Phone size={17} /> : <Video size={17} />}
                <span style={{
                  position: 'absolute',
                  top: -2,
                  right: -2,
                  width: 10,
                  height: 10,
                  borderRadius: '50%',
                  background: '#10b981',
                  border: '2px solid #161517',
                  boxShadow: '0 0 6px #10b981',
                }} />
              </div>

              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 14, fontWeight: 700, color: '#fff', letterSpacing: 0.2 }}>
                    Call in progress
                  </span>
                  <span style={{
                    fontSize: 11,
                    fontWeight: 700,
                    color: '#10b981',
                    background: 'rgba(16, 185, 129, 0.16)',
                    padding: '2px 8px',
                    borderRadius: 10,
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                  }}>
                    LIVE
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: 'rgba(255,255,255,0.7)', marginTop: 2 }}>
                  {roomCall?.initiatorName
                    ? `${roomCall.initiatorName} is in the call`
                    : 'Call is active in this conversation'} • Click Join to connect
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <button
                onClick={() => joinActiveCall(activeRoom, roomCall?.type)}
                style={{
                  background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                  border: 'none',
                  color: '#ffffff',
                  padding: '8px 18px',
                  borderRadius: 8,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  boxShadow: '0 4px 14px rgba(16, 185, 129, 0.45)',
                  transition: 'all 0.15s ease',
                }}
                onMouseEnter={e => {
                  e.currentTarget.style.transform = 'translateY(-1px)';
                  e.currentTarget.style.boxShadow = '0 6px 18px rgba(16, 185, 129, 0.6)';
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.transform = 'none';
                  e.currentTarget.style.boxShadow = '0 4px 14px rgba(16, 185, 129, 0.45)';
                }}
              >
                {roomCall?.type === 'audio' ? <Phone size={15} /> : <Video size={15} />}
                <span>Join Call</span>
              </button>
            </div>
          </div>
        )}

        {/* Navigation Tabs (Chat | Tasks / Planner | Files | Notes) - WhatsApp clean styling */}
        <div style={{
          display: 'flex',
          gap: isMobile ? 12 : 24,
          padding: isMobile ? '0 10px' : '0 20px',
          borderBottom: '1px solid #d1d7db',
          background: '#f0f2f5',
          overflowX: 'auto',
          whiteSpace: 'nowrap',
          scrollbarWidth: 'none',
          flexShrink: 0,
        }}>
          {[
            { id: 'posts', label: 'Chat' },
            { id: 'planner', label: 'Tasks / Planner' },
            { id: 'files', label: 'Files' },
            { id: 'notes', label: 'Notes' },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              style={{
                background: 'none',
                border: 'none',
                padding: '9px 4px',
                borderBottom: activeTab === tab.id ? '2.5px solid #00a884' : '2.5px solid transparent',
                color: activeTab === tab.id ? '#008069' : '#54656f',
                fontWeight: activeTab === tab.id ? 700 : 500,
                fontSize: 13,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* TAB 1: POSTS (Messages view) */}
        {activeTab === 'posts' && (() => {
          const roomMessages = messages.filter(m => !m.room_id || m.room_id === activeRoom.id);
          return (
            <>
              <div ref={messagesContainerRef} className="chat-messages-area" style={{ flex: 1, overflowY: 'auto', padding: isMobile ? '12px 8px' : '16px 24px' }}>
                {roomMessages.length === 0 && (
                  <div className="empty-state" style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', gap: 10 }}>
                    <MessageSquare size={48} strokeWidth={1} color="#00a884" />
                    <p style={{ color: '#667781', fontSize: 14 }}>No messages yet. Send a message to start chatting in {activeRoom.name}!</p>
                  </div>
                )}

                {roomMessages.map((msg, index) => {
                  const prevMsg = index > 0 ? roomMessages[index - 1] : null;
                  const currentDateStr = new Date(ensureUtcIso(msg.timestamp)).toDateString();
                  const prevDateStr = prevMsg ? new Date(ensureUtcIso(prevMsg.timestamp)).toDateString() : null;
                  const isNewDay = !prevDateStr || currentDateStr !== prevDateStr;

                  const isCallEvent = msg.content.includes('call ended') || msg.content.includes('call started') || msg.content.includes('Participant left') || msg.content.startsWith('📞') || msg.content.startsWith('📹');

                  if (isCallEvent) {
                    const isActive = isCallActiveInThisRoom && !msg.content.includes('ended');
                    return (
                      <React.Fragment key={msg.id}>
                        {isNewDay && (
                          <div key={`date-${msg.id}`} className="wa-date-pill-wrap">
                            <span className="wa-date-pill">{formatDatePill(msg.timestamp)}</span>
                          </div>
                        )}
                        <div className="wa-call-pill-wrap">
                          <div className="wa-call-pill">
                            {msg.content.includes('Voice') || msg.content.startsWith('📞') ? <Phone size={13} color="#00a884" /> : <Video size={13} color="#00a884" />}
                            <span>{msg.content.replace(/^[📞📹]\s*/, '')}</span>
                            <span style={{ fontSize: 11, color: '#667781', marginLeft: 4 }}>
                              {new Date(ensureUtcIso(msg.timestamp)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                            {isActive && !isUserInCall && (
                              <button
                                onClick={() => joinActiveCall(activeRoom, roomCall?.type)}
                                style={{
                                  marginLeft: 6,
                                  background: '#00a884',
                                  border: 'none',
                                  color: '#fff',
                                  padding: '2px 10px',
                                  borderRadius: 12,
                                  fontSize: 11,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                Join
                              </button>
                            )}
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  }

                  const sender = users.find(u => u.id === msg.sender_id);
                  const isSelf = msg.sender_id === currentUser?.id;
                  const linkedTask = tasks.find(t => t.id === msg.task_id);
                  const senderName = sender?.full_name || sender?.username || 'Unknown';
                  const avColor = AV_COLORS[msg.sender_id % AV_COLORS.length];
                  const reactions = reactionsMap[msg.id] || [];
                  const replies = threadReplies[msg.id] || [];
                  const isRead = (msg.read_by || []).some(id => id !== currentUser?.id);
                  const formattedTime = new Date(ensureUtcIso(msg.timestamp)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                  return (
                    <React.Fragment key={msg.id}>
                      {isNewDay && (
                        <div key={`date-${msg.id}`} className="wa-date-pill-wrap">
                          <span className="wa-date-pill">{formatDatePill(msg.timestamp)}</span>
                        </div>
                      )}

                      <div
                        className={`wa-msg-row ${isSelf ? 'is-self' : 'is-other'}`}
                        style={{
                          display: 'flex',
                          justifyContent: isSelf ? 'flex-end' : 'flex-start',
                          marginBottom: 4,
                          padding: isMobile ? '0 4px' : '0 12px',
                          position: 'relative',
                        }}
                      >
                        <div
                          className={`wa-bubble ${isSelf ? 'is-self' : 'is-other'}`}
                          style={{
                            position: 'relative',
                            maxWidth: isMobile ? '88%' : '65%',
                            minWidth: 100,
                            background: isSelf ? '#d9fdd3' : '#ffffff',
                            borderRadius: isSelf ? '8px 8px 0px 8px' : '8px 8px 8px 0px',
                            boxShadow: '0 1px 0.5px rgba(11, 20, 26, 0.13)',
                            padding: '6px 9px 8px 9px',
                            wordBreak: 'break-word',
                          }}
                        >
                          {/* Sender name on group chats for other users */}
                          {!isSelf && (
                            <div style={{
                              fontSize: 12.5,
                              fontWeight: 700,
                              color: msg.is_ai ? '#047857' : avColor,
                              marginBottom: 3,
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                            }}>
                              <span>{msg.is_ai ? 'Task Assistant' : senderName}</span>
                              {msg.is_ai && (
                                <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, background: 'rgba(5, 150, 105, 0.12)', color: '#047857', fontWeight: 600 }}>AI</span>
                              )}
                            </div>
                          )}

                          {/* Linked Task Card */}
                          {msg.task_id && (
                            <div style={{
                              padding: '8px 10px',
                              margin: '4px 0 6px 0',
                              borderRadius: 6,
                              borderLeft: '3px solid #00a884',
                              background: isSelf ? 'rgba(0, 168, 132, 0.08)' : '#f8fafc',
                              fontSize: 12.5,
                            }}>
                              <strong style={{ color: '#111b21', display: 'block', fontSize: 13 }}>{linkedTask?.title || `Task #${msg.task_id}`}</strong>
                              {linkedTask && (
                                <div style={{ fontSize: 11, color: '#667781', marginTop: 2 }}>
                                  {linkedTask.status.replace('_', ' ')} • {linkedTask.priority}{linkedTask.due_date ? ` • Due ${new Date(linkedTask.due_date).toLocaleString()}` : ''}
                                </div>
                              )}
                              <button
                                onClick={() => openTaskChat(msg.task_id!).catch(err => addNotification({ title: 'Could not open task chat', message: String(err), type: 'warning' }))}
                                style={{
                                  marginTop: 6,
                                  background: '#00a884',
                                  color: '#ffffff',
                                  border: 'none',
                                  borderRadius: 4,
                                  padding: '3px 8px',
                                  fontSize: 11,
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                Open task discussion
                              </button>
                            </div>
                          )}

                          {/* Message Content */}
                          {msg.content && (
                            <div style={{
                              fontSize: 14.2,
                              color: '#111b21',
                              lineHeight: 1.45,
                              fontWeight: 400,
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word',
                              display: 'inline',
                            }}>
                              {formatMessageContent(msg.content)}
                            </div>
                          )}

                          {/* Attachment Preview Card */}
                          {msg.attachment_url && (
                            <div style={{ marginTop: msg.content ? 6 : 2 }}>
                              {msg.attachment_type?.startsWith('image/') || /\.(png|jpe?g|gif|webp|svg)$/i.test(msg.attachment_url) ? (
                                <div style={{ borderRadius: 6, overflow: 'hidden', maxWidth: 320, background: '#000000' }}>
                                  <a href={msg.attachment_url} target="_blank" rel="noopener noreferrer">
                                    <img
                                      src={msg.attachment_url}
                                      alt={msg.attachment_name || 'Attachment'}
                                      style={{ display: 'block', width: '100%', maxHeight: 240, objectFit: 'cover' }}
                                    />
                                  </a>
                                  <div style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'space-between',
                                    padding: '4px 8px',
                                    fontSize: 11.5,
                                    background: isSelf ? '#d9fdd3' : '#ffffff',
                                    color: '#111b21',
                                  }}>
                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 200, fontWeight: 500 }}>
                                      {msg.attachment_name || 'Image'}
                                    </span>
                                    <a href={msg.attachment_url} download={msg.attachment_name || 'image'} style={{ color: '#00a884', display: 'flex', alignItems: 'center' }}>
                                      <Download size={13} />
                                    </a>
                                  </div>
                                </div>
                              ) : (
                                <div style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 8,
                                  padding: '8px 12px',
                                  borderRadius: 6,
                                  background: isSelf ? '#c7f6bd' : '#f0f2f5',
                                  maxWidth: 320,
                                }}>
                                  <FileText size={18} color="#00a884" />
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontSize: 12.5, fontWeight: 600, color: '#111b21', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {msg.attachment_name || 'Document'}
                                    </div>
                                    <div style={{ fontSize: 10.5, color: '#667781' }}>{msg.attachment_type || 'Attachment'}</div>
                                  </div>
                                  <a href={msg.attachment_url} download target="_blank" rel="noopener noreferrer" style={{ color: '#00a884', display: 'flex' }}>
                                    <Download size={14} />
                                  </a>
                                </div>
                              )}
                            </div>
                          )}

                          {/* WhatsApp Timestamp & Blue Read Ticks Floated Bottom-Right */}
                          <div style={{
                            float: 'right',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                            marginLeft: 10,
                            marginTop: 4,
                            fontSize: 11,
                            color: '#667781',
                            fontWeight: 400,
                            userSelect: 'none',
                            verticalAlign: 'bottom',
                          }}>
                            <span>{formattedTime}</span>
                            {isSelf && (
                              <CheckCheck
                                size={15}
                                color={isRead ? '#53bdeb' : '#8696a0'}
                                strokeWidth={2.2}
                                style={{ marginLeft: 1 }}
                              />
                            )}
                          </div>

                          {/* Reactions Pill (Attached below bubble) */}
                          {reactions.length > 0 && (
                            <div style={{
                              position: 'relative',
                              marginTop: 4,
                              display: 'inline-flex',
                              gap: 4,
                              background: '#ffffff',
                              border: '1px solid #e9edef',
                              borderRadius: 12,
                              padding: '1px 6px',
                              boxShadow: '0 1px 2px rgba(11, 20, 26, 0.1)',
                            }}>
                              {reactions.map((r, ri) => (
                                <button
                                  key={ri}
                                  onClick={() => handleAddReaction(msg.id, r.emoji)}
                                  style={{
                                    background: 'none',
                                    border: 'none',
                                    fontSize: 11.5,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    padding: 0,
                                  }}
                                >
                                  <span>{r.emoji}</span>
                                  <span style={{ fontWeight: 600, color: '#667781', fontSize: 10.5 }}>{r.count}</span>
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Thread reply & Task Convert button */}
                          {(replies.length > 0 || isAdmin) && (
                            <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5 }}>
                              {replies.length > 0 && (
                                <button
                                  onClick={() => setActiveThreadMsgId(msg.id)}
                                  style={{
                                    background: 'none',
                                    border: 'none',
                                    color: '#00a884',
                                    fontSize: 11.5,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    padding: 0,
                                  }}
                                >
                                  <CornerUpLeft size={12} />
                                  <span>{replies.length} {replies.length === 1 ? 'reply' : 'replies'}</span>
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  onClick={() => handleOpenConvertModal(msg)}
                                  style={{
                                    background: 'none',
                                    border: 'none',
                                    color: '#0284c7',
                                    fontSize: 11,
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    padding: '1px 4px',
                                    borderRadius: 4,
                                  }}
                                  title="Convert this chat message into a tracked task"
                                >
                                  <CheckSquare size={11} />
                                  <span>Task</span>
                                </button>
                              )}
                            </div>
                          )}

                          {/* WhatsApp Hover Toolbar */}
                          <div className="wa-hover-toolbar" style={{
                            position: 'absolute',
                            top: -14,
                            right: isSelf ? 8 : 'auto',
                            left: !isSelf ? 8 : 'auto',
                            background: '#ffffff',
                            border: '1px solid #e9edef',
                            borderRadius: 18,
                            boxShadow: '0 2px 10px rgba(11, 20, 26, 0.12)',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 2,
                            padding: '2px 6px',
                            zIndex: 30,
                          }}>
                            {['👍', '❤️', '😂', '😮', '🔥'].map(emoji => (
                              <button
                                key={emoji}
                                onClick={() => handleAddReaction(msg.id, emoji)}
                                style={{ background: 'none', border: 'none', fontSize: 13, padding: '2px 4px', cursor: 'pointer' }}
                              >
                                {emoji}
                              </button>
                            ))}
                            <div style={{ width: 1, height: 14, background: '#e9edef', margin: '0 2px' }} />
                            <button
                              onClick={() => setActiveThreadMsgId(msg.id)}
                              title="Reply in thread"
                              style={{ background: 'none', border: 'none', color: '#54656f', padding: '3px 4px', cursor: 'pointer', display: 'flex' }}
                            >
                              <CornerUpLeft size={13} />
                            </button>
                            <button
                              onClick={() => navigator.clipboard.writeText(msg.content)}
                              title="Copy text"
                              style={{ background: 'none', border: 'none', color: '#54656f', padding: '3px 4px', cursor: 'pointer', display: 'flex' }}
                            >
                              <Copy size={13} />
                            </button>
                            {isAdmin && (
                              <button
                                onClick={() => handleOpenConvertModal(msg)}
                                title="Convert to Task"
                                style={{ background: 'none', border: 'none', color: '#00a884', padding: '3px 4px', cursor: 'pointer', display: 'flex' }}
                              >
                                <CheckSquare size={13} />
                              </button>
                            )}
                            <button
                              onClick={() => setMessageToDelete(msg)}
                              title="Delete message"
                              style={{ background: 'none', border: 'none', color: '#ea4335', padding: '3px 4px', cursor: 'pointer', display: 'flex' }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      </div>
                    </React.Fragment>
                  );
                })}

              {/* Typing indicator */}
              {typingUsers.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 0', color: 'var(--text-muted)', fontSize: 12 }}>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <div className="typing-dot" />
                    <div className="typing-dot" />
                    <div className="typing-dot" />
                  </div>
                  Someone is typing…
                </div>
              )}

              <div ref={bottomRef} />
            </div>

            {/* WhatsApp Chat Input Bar */}
            <div className="chat-input-bar" style={{
              background: '#f0f2f5',
              borderTop: '1px solid #d1d7db',
              padding: '8px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              position: 'relative',
            }}>
              {/* Attachment Preview Chip */}
              {selectedFile && (
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 12px',
                  background: '#ffffff',
                  border: '1px solid #00a884',
                  borderRadius: 8,
                  width: 'fit-content',
                  maxWidth: '100%',
                }}>
                  <FileText size={16} color="#00a884" />
                  <span style={{ fontSize: 13, color: '#111b21', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 280, fontWeight: 500 }}>
                    {selectedFile.name} ({formatBytes(selectedFile.size)})
                  </span>
                  {isUploading ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: '#00a884' }}>
                      <Loader2 size={13} className="spin" />
                      <span>Uploading...</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFile(null);
                        if (chatFileInputRef.current) chatFileInputRef.current.value = '';
                      }}
                      style={{ background: 'none', border: 'none', color: '#667781', cursor: 'pointer', padding: 2, display: 'flex' }}
                      title="Remove attachment"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              )}

              {/* Hidden file input */}
              <input
                type="file"
                ref={chatFileInputRef}
                style={{ display: 'none' }}
                onChange={handleChatFileSelect}
              />

              {/* @Mention Autocomplete Dropdown */}
              {mentionOpen && filteredMentionUsers.length > 0 && (
                <div style={{
                  position: 'absolute',
                  bottom: '100%',
                  left: 16,
                  right: 16,
                  marginBottom: 6,
                  background: '#ffffff',
                  border: '1px solid #d1d7db',
                  borderRadius: 10,
                  boxShadow: '0 -4px 20px rgba(11, 20, 26, 0.12)',
                  overflow: 'hidden',
                  zIndex: 200,
                }}>
                  <div style={{
                    padding: '8px 14px',
                    fontSize: 11,
                    fontWeight: 700,
                    color: '#667781',
                    textTransform: 'uppercase',
                    letterSpacing: '0.06em',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    borderBottom: '1px solid #e9edef',
                    background: '#f0f2f5',
                  }}>
                    <AtSign size={12} color="#00a884" /> Mention someone
                  </div>
                  {filteredMentionUsers.map((u, idx) => {
                    const color = AV_COLORS[u.id % AV_COLORS.length];
                    const name = u.full_name || u.username;
                    return (
                      <div
                        key={u.id}
                        onMouseDown={e => { e.preventDefault(); insertMention(u.username); }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: '8px 14px',
                          cursor: 'pointer',
                          transition: 'background 0.1s ease',
                          borderBottom: idx < filteredMentionUsers.length - 1 ? '1px solid #f0f2f5' : 'none',
                        }}
                        onMouseEnter={e => (e.currentTarget.style.background = '#f5f6f6')}
                        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                      >
                        <div style={{
                          width: 28, height: 28, borderRadius: '50%', background: color,
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          fontSize: 11, fontWeight: 700, color: '#fff', flexShrink: 0,
                        }}>
                          {name.split(/[\s_]+/).map((p: string) => p[0]).join('').toUpperCase().slice(0, 2)}
                        </div>
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 600, color: '#111b21' }}>{name}</div>
                          <div style={{ fontSize: 11, color: '#667781' }}>@{u.username} • {u.role?.replace('_', ' ').toUpperCase() || 'MEMBER'}</div>
                        </div>
                        <div style={{ marginLeft: 'auto', fontSize: 11, color: '#00a884', fontWeight: 600 }}>↵ insert</div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* WhatsApp bottom control bar (Emoji, Paperclip, White pill input, Round green Send button) */}
              <form onSubmit={handleSend} style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
                {/* Emoji button */}
                <button
                  type="button"
                  title="Emoji"
                  onClick={() => insertFormatting('😊')}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: '#54656f',
                    cursor: 'pointer',
                    padding: 6,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.color = '#00a884')}
                  onMouseLeave={e => (e.currentTarget.style.color = '#54656f')}
                >
                  <Smile size={23} />
                </button>

                {/* Attach file button */}
                <button
                  type="button"
                  title="Attach File"
                  onClick={() => chatFileInputRef.current?.click()}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: selectedFile ? '#00a884' : '#54656f',
                    cursor: 'pointer',
                    padding: 6,
                    borderRadius: '50%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.color = '#00a884')}
                  onMouseLeave={e => (e.currentTarget.style.color = selectedFile ? '#00a884' : '#54656f')}
                >
                  <Paperclip size={21} />
                </button>

                {/* WhatsApp White Pill Input Field */}
                <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
                  <input
                    ref={chatInputRef}
                    value={input}
                    onChange={handleInput}
                    onKeyDown={e => { if (e.key === 'Escape') { setMentionOpen(false); } }}
                    placeholder={selectedFile ? `Add a caption for ${selectedFile.name}…` : `Type a message`}
                    className="wa-input-pill"
                    style={{
                      width: '100%',
                      background: '#ffffff',
                      border: 'none',
                      color: '#111b21',
                      fontSize: 14.5,
                      padding: '10px 14px',
                      borderRadius: 8,
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                    autoFocus
                  />
                </div>

                {/* WhatsApp Circular Green Send Button */}
                <button
                  type="submit"
                  className="wa-send-btn"
                  disabled={(!input.trim() && !selectedFile) || isUploading}
                  title="Send message"
                  style={{
                    width: 42,
                    height: 42,
                    minWidth: 42,
                    borderRadius: '50%',
                    background: (!input.trim() && !selectedFile) || isUploading ? '#cbd5e1' : '#00a884',
                    border: 'none',
                    color: '#ffffff',
                    cursor: (!input.trim() && !selectedFile) || isUploading ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: (!input.trim() && !selectedFile) || isUploading ? 'none' : '0 2px 8px rgba(0, 168, 132, 0.35)',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {isUploading ? (
                    <Loader2 size={18} className="spin" />
                  ) : (
                    <Send size={18} style={{ transform: 'translateX(1px)' }} />
                  )}
                </button>
              </form>
            </div>
          </>
          );
        })()}


        {/* TAB 2: FILES */}
        {activeTab === 'files' && (() => {
          const channelSharedFiles = [
            ...messages
              .filter(m => Boolean(m.attachment_url))
              .map(m => ({
                name: m.attachment_name || 'Document',
                url: m.attachment_url!,
                type: m.attachment_type || 'File',
                size: 'Uploaded in chat',
                uploader: m.sender_name || 'Team member',
                date: new Date(m.timestamp).toLocaleDateString(),
              })),
            ...filesList.map(f => ({
              name: f.name,
              url: '',
              type: 'Document',
              size: f.size,
              uploader: f.uploader,
              date: f.date,
            })),
          ];

          return (
            <div style={{ padding: 24, flex: 1, overflowY: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-main)' }}>Channel Files & Documents</h3>
                  <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                    All files shared in #{activeRoom.name}
                  </div>
                </div>
                <button
                  onClick={() => tabFileInputRef.current?.click()}
                  disabled={isUploadingTabFile}
                  className="t-btn-primary"
                  style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 6, cursor: 'pointer', background: 'var(--primary-gradient)', color: '#ffffff', border: 'none' }}
                >
                  {isUploadingTabFile ? <Loader2 size={15} className="spin" /> : <Upload size={15} />}
                  <span>{isUploadingTabFile ? 'Uploading…' : 'Upload File'}</span>
                </button>
                <input
                  type="file"
                  ref={tabFileInputRef}
                  style={{ display: 'none' }}
                  onChange={handleTabFileUpload}
                />
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {channelSharedFiles.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '40px 0', color: '#64748b' }}>
                    <FileText size={36} strokeWidth={1.5} style={{ opacity: 0.5, marginBottom: 8 }} />
                    <p style={{ margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--text-main)' }}>No files shared yet</p>
                    <p style={{ margin: '4px 0 0', fontSize: 12 }}>Upload a file or attach one in chat to get started</p>
                  </div>
                ) : (
                  channelSharedFiles.map((f, idx) => (
                    <div
                      key={idx}
                      className="t-card"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 14,
                        padding: 14,
                        borderRadius: 8,
                        background: '#ffffff',
                        border: '1px solid #e2e8f0',
                        boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0, flex: 1 }}>
                        <div style={{
                          width: 36,
                          height: 36,
                          borderRadius: 6,
                          background: 'rgba(5, 150, 105, 0.1)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: 'var(--primary)',
                          flexShrink: 0,
                        }}>
                          <FileText size={20} />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {f.name}
                          </div>
                          <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                            {f.size} • Uploaded by {f.uploader} on {f.date}
                          </div>
                        </div>
                      </div>

                      {f.url ? (
                        <a
                          href={f.url}
                          download={f.name}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '6px 12px',
                            borderRadius: 6,
                            background: '#f8fafc',
                            border: '1px solid #cbd5e1',
                            color: 'var(--text-main)',
                            fontSize: 12,
                            fontWeight: 600,
                            textDecoration: 'none',
                            flexShrink: 0,
                          }}
                        >
                          <Download size={14} />
                          <span>Download</span>
                        </a>
                      ) : (
                        <span style={{ fontSize: 12, color: '#64748b', fontStyle: 'italic' }}>
                          Archived
                        </span>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })()}

        {/* TAB 3: PLANNER */}
        {activeTab === 'planner' && (() => {
          const filteredPlannerTasks = tasks.filter(t => {
            if (t.conversation_id !== activeRoom.id && t.source_conversation_id !== activeRoom.id
              && !messages.some(m => m.task_id === t.id)) return false;
            if (plannerFilter.trim()) {
              const q = plannerFilter.toLowerCase();
              const matchTitle = t.title.toLowerCase().includes(q);
              const matchDesc = t.description?.toLowerCase().includes(q);
              const matchAssignee = t.assignee?.full_name?.toLowerCase().includes(q) || t.assignee?.username?.toLowerCase().includes(q);
              if (!matchTitle && !matchDesc && !matchAssignee) return false;
            }
            if (plannerOnlyMine && currentUser) {
              if (t.assignee_id !== currentUser.id) return false;
            }
            return true;
          });

          const todoTasks = filteredPlannerTasks.filter(t => t.status === 'TODO');
          const inProgressTasks = filteredPlannerTasks.filter(t => t.status === 'IN_PROGRESS' || t.status === 'IN_REVIEW');
          const completedTasks = filteredPlannerTasks.filter(t => t.status === 'COMPLETED');

          const columns: Array<{
            id: TaskStatus;
            label: string;
            icon: React.ReactNode;
            color: string;
            tasks: typeof tasks;
          }> = [
            {
              id: 'TODO',
              label: 'To Do',
              icon: <Clock size={16} color="#f59e0b" />,
              color: '#f59e0b',
              tasks: todoTasks,
            },
            {
              id: 'IN_PROGRESS',
              label: 'In Progress',
              icon: <RotateCcw size={16} color="#6366f1" />,
              color: '#6366f1',
              tasks: inProgressTasks,
            },
            {
              id: 'COMPLETED',
              label: 'Completed',
              icon: <CheckCircle2 size={16} color="#10b981" />,
              color: '#10b981',
              tasks: completedTasks,
            },
          ];

          return (
            <div style={{ padding: 24, flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
              {/* Header & Controls */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{
                    width: 32, height: 32, borderRadius: 8,
                    background: 'rgba(5, 150, 105, 0.1)',
                    color: 'var(--primary)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center'
                  }}>
                    <CheckSquare size={18} />
                  </div>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-main)' }}>Channel Planner Board</h3>
                    <span style={{ fontSize: 12, color: '#64748b' }}>
                      Interactive real-time task workflow for #{activeRoom.name}
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  {/* Search filter */}
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 6,
                    background: '#ffffff', border: '1.5px solid #cbd5e1',
                    borderRadius: 6, padding: '4px 10px'
                  }}>
                    <Search size={14} color="#64748b" />
                    <input
                      type="text"
                      placeholder="Filter board..."
                      value={plannerFilter}
                      onChange={e => setPlannerFilter(e.target.value)}
                      style={{ background: 'none', border: 'none', outline: 'none', color: '#0f172a', fontSize: 12, width: 130 }}
                    />
                    {plannerFilter && (
                      <button onClick={() => setPlannerFilter('')} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: 0 }}>
                        <X size={12} />
                      </button>
                    )}
                  </div>

                  {/* My Tasks Toggle */}
                  <button
                    onClick={() => setPlannerOnlyMine(!plannerOnlyMine)}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 6,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: `1px solid ${plannerOnlyMine ? 'var(--primary)' : '#cbd5e1'}`,
                      background: plannerOnlyMine ? 'rgba(5, 150, 105, 0.1)' : '#ffffff',
                      color: plannerOnlyMine ? '#047857' : '#475569',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                    }}
                  >
                    <Filter size={12} />
                    <span>My Tasks Only</span>
                  </button>

                  {isAdmin && openCreateTaskModal && (
                    <button onClick={openCreateTaskModal} className="t-btn-primary" style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 6, fontSize: 13, cursor: 'pointer', background: 'var(--primary-gradient)', color: '#ffffff', border: 'none' }}>
                      <Plus size={14} /> Add Task
                    </button>
                  )}

                  {setParentActiveTab && (
                    <button onClick={() => setParentActiveTab('tasks')} className="btn-ghost" style={{ fontSize: 13 }}>
                      View Full Board
                    </button>
                  )}
                </div>
              </div>

              {/* 3-Column Interactive Kanban Board */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: 16,
                flex: 1,
                alignItems: 'start',
              }}>
                {columns.map(col => (
                  <div
                    key={col.id}
                    style={{
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      borderRadius: 10,
                      display: 'flex',
                      flexDirection: 'column',
                      maxHeight: 'calc(100vh - 230px)',
                      overflow: 'hidden',
                    }}
                  >
                    {/* Column Header */}
                    <div style={{
                      padding: '12px 14px',
                      borderBottom: '1px solid #e2e8f0',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: '#ffffff',
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {col.icon}
                        <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-main)' }}>{col.label}</span>
                      </div>
                      <span style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 12,
                        background: '#f1f5f9',
                        color: col.color,
                        border: '1px solid #e2e8f0',
                      }}>
                        {col.tasks.length}
                      </span>
                    </div>

                    {/* Column Cards Container */}
                    <div style={{
                      padding: 12,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                      overflowY: 'auto',
                      flex: 1,
                    }}>
                      {col.tasks.length === 0 ? (
                        <div style={{
                          padding: '24px 12px',
                          textAlign: 'center',
                          color: '#64748b',
                          fontSize: 12,
                          border: '1px dashed #cbd5e1',
                          borderRadius: 8,
                          background: '#ffffff',
                        }}>
                          No tasks in {col.label.toLowerCase()}
                        </div>
                      ) : (
                        col.tasks.map(task => {
                          const priorityLower = task.priority.toLowerCase();
                          const priorityClass = `badge-${priorityLower === 'critical' ? 'urgent' : priorityLower}`;
                          const isUpdating = updatingTaskId === task.id;

                          return (
                            <div
                              key={task.id}
                              style={{
                                background: '#ffffff',
                                border: '1px solid #e2e8f0',
                                borderRadius: 8,
                                padding: 12,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 8,
                                transition: 'all 0.15s ease',
                                opacity: isUpdating ? 0.6 : 1,
                                boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)',
                              }}
                            >
                              {/* Top row: Priority badge & ID */}
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <span className={`badge ${priorityClass}`} style={{ fontSize: 10, padding: '2px 6px', textTransform: 'uppercase' }}>
                                  {task.priority === 'URGENT' && <AlertTriangle size={10} style={{ marginRight: 3 }} />}
                                  {task.priority}
                                </span>
                                <span style={{ fontSize: 11, color: '#64748b' }}>#{task.id}</span>
                              </div>

                              {/* Title */}
                              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)', lineHeight: 1.4 }}>
                                {task.title}
                              </div>

                              {/* Description snippet if present */}
                              {task.description && (
                                <div style={{ fontSize: 12, color: '#64748b', lineHeight: 1.4, maxHeight: 36, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {task.description}
                                </div>
                              )}

                              {/* Meta Info: Assignee & Due Date */}
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11, color: '#64748b', marginTop: 2 }}>
                                {task.assignee ? (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                                    <div style={{
                                      width: 18, height: 18, borderRadius: '50%',
                                      background: 'var(--primary)', color: '#fff',
                                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                                      fontSize: 9, fontWeight: 700
                                    }}>
                                      {getInitials(task.assignee.full_name || task.assignee.username)}
                                    </div>
                                    <span style={{ maxWidth: 90, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {task.assignee.full_name || task.assignee.username}
                                    </span>
                                  </div>
                                ) : (
                                  <span style={{ fontStyle: 'italic' }}>Unassigned</span>
                                )}

                                {task.due_date && (
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                                    <Calendar size={11} />
                                    <span>{new Date(task.due_date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
                                  </div>
                                )}
                              </div>

                              {/* Task Acceptance Status & Actions */}
                              {task.acceptance_status === 'pending' && (
                                <div style={{
                                  background: 'rgba(245, 158, 11, 0.12)',
                                  border: '1px solid rgba(245, 158, 11, 0.35)',
                                  borderRadius: 6,
                                  padding: '8px 10px',
                                  marginTop: 4,
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: 6,
                                }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#fbbf24', fontWeight: 600 }}>
                                    <Clock size={12} />
                                    <span>
                                      {currentUser?.id === task.assignee_id
                                        ? 'Action Required: Accept or Decline'
                                        : `Pending acceptance by ${task.assignee?.full_name || 'assignee'}`}
                                    </span>
                                  </div>

                                  {currentUser?.id === task.assignee_id && (
                                    <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                                      <button
                                        disabled={isAcceptingTaskId === task.id}
                                        onClick={() => handleAcceptTask(task)}
                                        style={{
                                          flex: 1,
                                          background: '#10b981',
                                          border: 'none',
                                          color: '#fff',
                                          padding: '4px 8px',
                                          borderRadius: 4,
                                          fontSize: 11,
                                          fontWeight: 600,
                                          cursor: 'pointer',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          gap: 4,
                                        }}
                                      >
                                        <CheckCircle2 size={12} />
                                        <span>Accept</span>
                                      </button>
                                      <button
                                        onClick={() => setDecliningTask(task)}
                                        style={{
                                          flex: 1,
                                          background: 'rgba(239, 68, 68, 0.2)',
                                          border: '1px solid rgba(239, 68, 68, 0.4)',
                                          color: '#ef4444',
                                          padding: '4px 8px',
                                          borderRadius: 4,
                                          fontSize: 11,
                                          fontWeight: 600,
                                          cursor: 'pointer',
                                          display: 'flex',
                                          alignItems: 'center',
                                          justifyContent: 'center',
                                          gap: 4,
                                        }}
                                      >
                                        <X size={12} />
                                        <span>Decline</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              )}

                              {task.acceptance_status === 'rejected' && (
                                <div style={{
                                  background: 'rgba(239, 68, 68, 0.1)',
                                  border: '1px solid rgba(239, 68, 68, 0.3)',
                                  borderRadius: 6,
                                  padding: '6px 10px',
                                  marginTop: 4,
                                  fontSize: 11,
                                  color: '#f87171',
                                }}>
                                  <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4, marginBottom: 2 }}>
                                    <AlertTriangle size={12} />
                                    <span>Declined by Assignee</span>
                                  </div>
                                  {task.rejection_reason && (
                                    <div style={{ color: '#fca5a5', fontStyle: 'italic', wordBreak: 'break-word' }}>
                                      Reason: "{task.rejection_reason}"
                                    </div>
                                  )}
                                </div>
                              )}

                              {/* Action Footer: Inline status transitions */}
                              <div style={{
                                borderTop: '1px solid var(--teams-border)',
                                paddingTop: 8,
                                marginTop: 4,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 6,
                              }}>
                                {/* Quick status transition buttons */}
                                <div style={{ display: 'flex', gap: 4 }}>
                                  {col.id === 'TODO' && (
                                    <button
                                      disabled={isUpdating}
                                      onClick={() => handleUpdateTaskStatus(task.id, 'IN_PROGRESS')}
                                      style={{
                                        background: 'rgba(99, 102, 241, 0.15)',
                                        border: '1px solid rgba(99, 102, 241, 0.35)',
                                        color: '#818cf8',
                                        fontSize: 11,
                                        fontWeight: 600,
                                        borderRadius: 4,
                                        padding: '3px 8px',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                      }}
                                      title="Start working on this task"
                                    >
                                      <span>Start</span>
                                      <ArrowRight size={11} />
                                    </button>
                                  )}

                                  {col.id === 'IN_PROGRESS' && (
                                    <>
                                      <button
                                        disabled={isUpdating}
                                        onClick={() => handleUpdateTaskStatus(task.id, 'TODO')}
                                        style={{
                                          background: 'rgba(245, 158, 11, 0.12)',
                                          border: '1px solid rgba(245, 158, 11, 0.3)',
                                          color: '#fbbf24',
                                          fontSize: 11,
                                          fontWeight: 600,
                                          borderRadius: 4,
                                          padding: '3px 6px',
                                          cursor: 'pointer',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 3,
                                        }}
                                        title="Move back to To Do"
                                      >
                                        <ArrowLeft size={10} />
                                        <span>Back</span>
                                      </button>
                                      <button
                                        disabled={isUpdating}
                                        onClick={() => handleUpdateTaskStatus(task.id, 'COMPLETED')}
                                        style={{
                                          background: 'rgba(16, 185, 129, 0.15)',
                                          border: '1px solid rgba(16, 185, 129, 0.35)',
                                          color: '#34d399',
                                          fontSize: 11,
                                          fontWeight: 600,
                                          borderRadius: 4,
                                          padding: '3px 8px',
                                          cursor: 'pointer',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 4,
                                        }}
                                        title="Mark task completed"
                                      >
                                        <CheckCircle2 size={11} />
                                        <span>Done</span>
                                      </button>
                                    </>
                                  )}

                                  {col.id === 'COMPLETED' && (
                                    <button
                                      disabled={isUpdating}
                                      onClick={() => handleUpdateTaskStatus(task.id, 'IN_PROGRESS')}
                                      style={{
                                        background: 'rgba(123, 104, 238, 0.15)',
                                        border: '1px solid rgba(123, 104, 238, 0.35)',
                                        color: '#a78bfa',
                                        fontSize: 11,
                                        fontWeight: 600,
                                        borderRadius: 4,
                                        padding: '3px 8px',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        gap: 4,
                                      }}
                                      title="Reopen task"
                                    >
                                      <RotateCcw size={10} />
                                      <span>Reopen</span>
                                    </button>
                                  )}
                                </div>

                                {/* Full Status Dropdown */}
                                <select
                                  disabled={isUpdating}
                                  value={task.status}
                                  onChange={e => handleUpdateTaskStatus(task.id, e.target.value as TaskStatus)}
                                  style={{
                                    background: 'var(--teams-sidebar)',
                                    border: '1px solid var(--teams-border)',
                                    color: 'var(--text-subtle)',
                                    borderRadius: 4,
                                    fontSize: 10,
                                    padding: '2px 4px',
                                    outline: 'none',
                                    cursor: 'pointer',
                                  }}
                                >
                                  <option value="TODO">To Do</option>
                                  <option value="IN_PROGRESS">In Progress</option>
                                  <option value="COMPLETED">Completed</option>
                                </select>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* TAB 4: NOTES */}
        {activeTab === 'notes' && (
          <div style={{ padding: 24, flex: 1, overflowY: 'auto' }}>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-main)', marginBottom: 8 }}>Channel Wiki & Notes</h3>
            <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', padding: 16, borderRadius: 8, color: '#334155', fontSize: 14, lineHeight: 1.6, boxShadow: '0 1px 3px rgba(15, 23, 42, 0.04)' }}>
              <strong style={{ color: 'var(--text-main)' }}>Welcome to #{activeRoom.name}!</strong><br />
              Use this space for channel guidelines, recurring meeting notes, and architecture specs.<br /><br />
              • Daily Standup: 09:30 AM<br />
              • Sprint Retro: Fridays 04:00 PM<br />
              • Documentation Repo: <code>/docs/architecture</code>
            </div>
          </div>
        )}
      </div>

      {/* Right Drawer: Thread Panel */}
      {activeThreadMsgId !== null && targetThreadMsg && (
        <div style={{
          width: 340,
          minWidth: 340,
          height: '100%',
          background: 'var(--teams-panel)',
          borderLeft: '1px solid var(--teams-border)',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '-4px 0 20px rgba(15, 23, 42, 0.08)',
          zIndex: 50,
        }}>
          {/* Thread Header */}
          <div style={{
            height: 48,
            padding: '0 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            borderBottom: '1px solid #e2e8f0',
          }}>
            <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-main)' }}>Thread</span>
            <button onClick={() => setActiveThreadMsgId(null)} style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer' }}>
              <X size={18} />
            </button>
          </div>

          {/* Root Message Context */}
          <div style={{ padding: 14, background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary)', marginBottom: 4 }}>
              Root Post
            </div>
            <div style={{ fontSize: 13, color: '#0f172a', fontWeight: 500 }}>{targetThreadMsg.content}</div>
          </div>

          {/* Thread Replies List */}
          <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {(threadReplies[activeThreadMsgId] || []).length === 0 ? (
              <div style={{ fontSize: 13, color: '#64748b', textAlign: 'center', margin: 'auto 0' }}>
                No replies yet. Start the thread!
              </div>
            ) : (
              (threadReplies[activeThreadMsgId] || []).map(tr => (
                <div key={tr.id} style={{ display: 'flex', gap: 10 }}>
                  <div style={{ width: 28, height: 28, borderRadius: '50%', background: 'var(--primary)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, fontWeight: 700, color: '#fff' }}>
                    {getInitials(tr.senderName)}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-main)' }}>{tr.senderName}</div>
                    <div style={{ fontSize: 13, color: '#0f172a', marginTop: 2 }}>{tr.content}</div>
                  </div>
                </div>
              ))
            )}
            <div ref={threadBottomRef} />
          </div>

          {/* Thread Reply Input Box */}
          <form onSubmit={handleSendThreadReply} style={{ padding: 12, borderTop: '1px solid var(--teams-border)', display: 'flex', gap: 8, background: 'var(--teams-panel)' }}>
            <input
              value={threadInput}
              onChange={e => setThreadInput(e.target.value)}
              placeholder="Reply to thread…"
              style={{ flex: 1, background: '#ffffff', border: '1.5px solid #cbd5e1', color: '#0f172a', padding: '8px 12px', borderRadius: 6, outline: 'none', fontSize: 13 }}
            />
            <button type="submit" className="t-btn-primary" disabled={!threadInput.trim()} style={{ padding: '0 12px', borderRadius: 6, background: 'var(--primary-gradient)', border: 'none', color: '#ffffff' }}>
              <Send size={14} />
            </button>
          </form>
        </div>
      )}

      {/* Global Search Modal */}
      {showSearchModal && (
        <GlobalSearchModal onClose={() => setShowSearchModal(false)} setActiveTab={setParentActiveTab} />
      )}

      {/* Decline Task Modal (with mandatory reason) */}
      {decliningTask && (
        <DeclineTaskModal task={decliningTask} onClose={() => setDecliningTask(null)} />
      )}

      {/* Convert Message to Task Modal */}
      {convertingMsg && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.45)',
          backdropFilter: 'blur(5px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
          padding: 16,
        }}>
          <div style={{
            width: '100%',
            maxWidth: 520,
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 12,
            boxShadow: '0 16px 40px rgba(15, 23, 42, 0.15)',
            overflow: 'hidden',
          }}>
            {/* Modal Header */}
            <div style={{
              padding: '16px 20px',
              borderBottom: '1px solid #e2e8f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: '#f8fafc',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{
                  width: 32, height: 32, borderRadius: 8,
                  background: 'rgba(5, 150, 105, 0.1)',
                  color: 'var(--primary)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}>
                  <CheckSquare size={18} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-main)' }}>Convert Message to Task</h3>
                  <span style={{ fontSize: 12, color: '#64748b' }}>Turn chat discussion into a tracked action item</span>
                </div>
              </div>
              <button
                onClick={() => setConvertingMsg(null)}
                style={{ background: 'none', border: 'none', color: '#64748b', cursor: 'pointer', padding: 4 }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Message Preview Quote */}
            <div style={{
              padding: '12px 20px',
              background: '#f8fafc',
              borderBottom: '1px solid #e2e8f0',
            }}>
              <div style={{ fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#64748b', marginBottom: 4 }}>
                Source Message • {convertingMsg.sender_name || 'Member'}
              </div>
              <div style={{
                fontSize: 13,
                color: '#0f172a',
                fontStyle: 'italic',
                lineHeight: 1.4,
                maxHeight: 60,
                overflowY: 'auto',
                borderLeft: '2px solid var(--primary)',
                paddingLeft: 10,
              }}>
                {convertingMsg.content || (convertingMsg.attachment_name ? `Attachment: ${convertingMsg.attachment_name}` : 'Empty message')}
              </div>
            </div>

            {/* Conversion Form */}
            <form onSubmit={handleConfirmConvert} style={{ padding: 20 }}>
              {/* Title */}
              <div style={{ marginBottom: 14 }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                  Task Title <span style={{ color: '#e11d48' }}>*</span>
                </label>
                <input
                  type="text"
                  required
                  value={convertTitle}
                  onChange={e => setConvertTitle(e.target.value)}
                  placeholder="e.g. Implement webhook listener"
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 6,
                    background: '#ffffff',
                    border: '1.5px solid #cbd5e1',
                    color: '#0f172a',
                    fontSize: 13,
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              {/* Assignee & Priority in 2 Columns */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14, marginBottom: 14 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                    Assignee
                  </label>
                  <select
                    value={convertAssigneeId || ''}
                    onChange={e => setConvertAssigneeId(e.target.value ? Number(e.target.value) : undefined)}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 6,
                      background: '#ffffff',
                      border: '1.5px solid #cbd5e1',
                      color: '#0f172a',
                      fontSize: 13,
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  >
                    <option value="">Unassigned</option>
                    {users.map(u => (
                      <option key={u.id} value={u.id}>
                        {u.full_name || u.username} {u.id === currentUser?.id ? '(You)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                    Priority
                  </label>
                  <select
                    value={convertPriority}
                    onChange={e => setConvertPriority(e.target.value as TaskPriority)}
                    style={{
                      width: '100%',
                      padding: '9px 12px',
                      borderRadius: 6,
                      background: '#ffffff',
                      border: '1.5px solid #cbd5e1',
                      color: '#0f172a',
                      fontSize: 13,
                      outline: 'none',
                      boxSizing: 'border-box',
                    }}
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent / Critical</option>
                  </select>
                </div>
              </div>

              {/* Due Date */}
              <div style={{ marginBottom: 20 }}>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-main)', marginBottom: 6 }}>
                  Due Date (Optional)
                </label>
                <input
                  type="date"
                  value={convertDueDate}
                  onChange={e => setConvertDueDate(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 6,
                    background: '#ffffff',
                    border: '1.5px solid #cbd5e1',
                    color: '#0f172a',
                    fontSize: 13,
                    outline: 'none',
                    boxSizing: 'border-box',
                    colorScheme: 'light',
                  }}
                />
              </div>

              {/* Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setConvertingMsg(null)}
                  className="btn-ghost"
                  style={{ padding: '8px 16px', fontSize: 13 }}
                  disabled={isConverting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="t-btn-primary"
                  style={{
                    padding: '8px 18px',
                    fontSize: 13,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    borderRadius: 6,
                    cursor: isConverting ? 'not-allowed' : 'pointer',
                    opacity: isConverting ? 0.7 : 1,
                  }}
                  disabled={isConverting || !convertTitle.trim()}
                >
                  {isConverting ? (
                    <>
                      <Loader2 size={15} className="spinner" />
                      <span>Creating...</span>
                    </>
                  ) : (
                    <>
                      <CheckSquare size={15} />
                      <span>Create Task</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Message Options Modal (Delete for me vs Delete for everyone) */}
      {messageToDelete && (
        <div className="modal-overlay" style={{ zIndex: 9999, background: 'rgba(15, 23, 42, 0.45)', backdropFilter: 'blur(5px)' }}>
          <div className="modal-content glass-card" style={{ maxWidth: 440, width: '90%', padding: '24px', background: '#ffffff', border: '1px solid #e2e8f0', boxShadow: '0 16px 40px rgba(15, 23, 42, 0.15)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{
                width: 40,
                height: 40,
                borderRadius: '50%',
                background: 'rgba(225, 29, 72, 0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#e11d48',
                flexShrink: 0
              }}>
                <Trash2 size={20} />
              </div>
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>Delete Message</h3>
                <span style={{ fontSize: '0.8rem', color: '#64748b' }}>Choose an option below</span>
              </div>
            </div>

            <div style={{
              background: '#f8fafc',
              borderRadius: 8,
              padding: '10px 14px',
              marginBottom: 20,
              border: '1px solid #e2e8f0',
              fontSize: '0.85rem',
              color: '#0f172a',
              fontStyle: 'italic',
              maxHeight: 70,
              overflowY: 'auto'
            }}>
              "{messageToDelete.content || messageToDelete.attachment_name || 'Attachment'}"
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 20 }}>
              {/* Option 1: Delete For Everyone (if sender or admin) */}
              {(isAdmin || messageToDelete.sender_id === currentUser?.id) && (
                <button
                  type="button"
                  disabled={isDeletingMessage}
                  onClick={async () => {
                    setIsDeletingMessage(true);
                    const msgId = messageToDelete.id;
                    try {
                      await deleteMessage(msgId, 'for_everyone');
                      addNotification({
                        title: 'Message Deleted',
                        message: 'Message was deleted for everyone.',
                        type: 'info'
                      });
                      setMessageToDelete(null);
                    } catch (err: any) {
                      addNotification({
                        title: 'Delete Failed',
                        message: err.message || 'Could not delete message for everyone.',
                        type: 'warning'
                      });
                    } finally {
                      setIsDeletingMessage(false);
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 16px',
                    borderRadius: 8,
                    background: 'rgba(225, 29, 72, 0.08)',
                    border: '1px solid rgba(225, 29, 72, 0.3)',
                    color: 'var(--text-main)',
                    cursor: isDeletingMessage ? 'not-allowed' : 'pointer',
                    textAlign: 'left',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={e => {
                    if (!isDeletingMessage) {
                      e.currentTarget.style.background = 'rgba(225, 29, 72, 0.16)';
                      e.currentTarget.style.borderColor = 'rgba(225, 29, 72, 0.6)';
                    }
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.background = 'rgba(225, 29, 72, 0.08)';
                    e.currentTarget.style.borderColor = 'rgba(225, 29, 72, 0.3)';
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div style={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      background: 'rgba(225, 29, 72, 0.15)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#e11d48',
                      flexShrink: 0
                    }}>
                      <Users size={16} />
                    </div>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#e11d48' }}>
                        Delete for everyone
                      </div>
                      <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 2 }}>
                        Removes this message for all participants in this chat
                      </div>
                    </div>
                  </div>
                  <ArrowRight size={16} color="#e11d48" />
                </button>
              )}

              {/* Option 2: Delete For Me (Available to all) */}
              <button
                type="button"
                disabled={isDeletingMessage}
                onClick={async () => {
                  setIsDeletingMessage(true);
                  const msgId = messageToDelete.id;
                  try {
                    await deleteMessage(msgId, 'for_me');
                    addNotification({
                      title: 'Message Deleted',
                      message: 'Message was removed from your chat history.',
                      type: 'info'
                    });
                    setMessageToDelete(null);
                  } catch (err: any) {
                    addNotification({
                      title: 'Delete Failed',
                      message: err.message || 'Could not delete message for you.',
                      type: 'warning'
                    });
                  } finally {
                    setIsDeletingMessage(false);
                  }
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '12px 16px',
                  borderRadius: 8,
                  background: 'rgba(5, 150, 105, 0.08)',
                  border: '1px solid rgba(5, 150, 105, 0.25)',
                  color: 'var(--text-main)',
                  cursor: isDeletingMessage ? 'not-allowed' : 'pointer',
                  textAlign: 'left',
                  transition: 'all 0.15s ease',
                }}
                onMouseEnter={e => {
                  if (!isDeletingMessage) {
                    e.currentTarget.style.background = 'rgba(5, 150, 105, 0.16)';
                    e.currentTarget.style.borderColor = 'rgba(5, 150, 105, 0.5)';
                  }
                }}
                onMouseLeave={e => {
                  e.currentTarget.style.background = 'rgba(5, 150, 105, 0.08)';
                  e.currentTarget.style.borderColor = 'rgba(5, 150, 105, 0.25)';
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    background: 'rgba(5, 150, 105, 0.15)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#059669',
                    flexShrink: 0
                  }}>
                    <User size={16} />
                  </div>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem', color: '#047857' }}>
                      Delete for me
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 2 }}>
                      Hides this message from your chat history only
                    </div>
                  </div>
                </div>
                <ArrowRight size={16} color="#059669" />
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setMessageToDelete(null)}
                className="btn-ghost"
                disabled={isDeletingMessage}
                style={{ padding: '8px 18px', fontSize: '0.85rem' }}
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Channel Modal */}
      {channelToEdit && (
        <EditChannelModal
          isOpen={Boolean(channelToEdit)}
          channel={channelToEdit}
          onClose={() => setChannelToEdit(null)}
          onSuccess={() => setChannelToEdit(null)}
        />
      )}

      {/* Delete Channel Modal */}
      {channelToDelete && (
        <DeleteChannelModal
          isOpen={Boolean(channelToDelete)}
          channel={channelToDelete}
          onClose={() => setChannelToDelete(null)}
          onSuccess={() => setChannelToDelete(null)}
        />
      )}

      {/* Schedule Meeting Modal */}
      {isScheduleMeetingOpen && (
        <ScheduleMeetingModal
          isOpen={isScheduleMeetingOpen}
          onClose={() => setIsScheduleMeetingOpen(false)}
          initialTitle={activeRoom ? `${activeRoom.name} Sync` : 'Team Sync'}
          initialAttendeeIds={activeRoom?.members?.map(m => m.id) || []}
          onMeetingCreated={handleMeetingCreatedInChat}
        />
      )}
    </div>
  );
};
