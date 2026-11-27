import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import type { AppNotification } from '../types';
import { apiService, tokenStorage } from '../services/api';
import { useAuth } from './AuthContext';
import { ReconnectingSocket } from '../services/ReconnectingSocket';

export interface ToastNotification extends AppNotification {
  toastId: string;
}

interface NotificationContextType {
  notifications: AppNotification[];
  toasts: ToastNotification[];
  unreadCount: number;
  markAsRead: (id: number) => void;
  markAllRead: () => void;
  clearAll: () => void;
  deleteNotification: (id: number) => void;
  dismissToast: (toastId: string) => void;
  addNotification: (notification: Omit<AppNotification, 'id' | 'timestamp' | 'read'>) => void;
  playNotificationSound: () => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(undefined);


// Gentle notification sound using self-contained Web Audio API (no external asset needed)
function playSound() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';

    const now = ctx.currentTime;
    // Pleasant dual chime
    osc.frequency.setValueAtTime(587.33, now); // D5
    osc.frequency.setValueAtTime(880, now + 0.08); // A5
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.2, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

    osc.start(now);
    osc.stop(now + 0.35);
  } catch (_) {}
}

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);
  const notifWsRef = useRef<ReconnectingSocket | null>(null);
  const recentDedupeRef = useRef<Map<string, number>>(new Map());
  const lastChimeTimeRef = useRef<number>(0);

  // Initial load
  useEffect(() => {
    if (!currentUser) {
      setNotifications([]);
      setToasts([]);
      return;
    }

    const fetchNotifications = async () => {
      try {
        const data = await apiService.getNotifications();
        setNotifications(data);
      } catch (err) {
        console.error('Failed to load notifications', err);
      }
    };
    fetchNotifications();

    // Request desktop notification permission on first interaction
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }, [currentUser?.id]);

  // Connect to persistent backend WebSocket /ws/notifications
  useEffect(() => {
    if (!currentUser) return;

    const token = tokenStorage.get() || '';
    if (!token) return;

    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}/ws/notifications?token=${token}`;

    let ws: ReconnectingSocket;
    let pingInterval: any;

    try {
      ws = new ReconnectingSocket(wsUrl);
      notifWsRef.current = ws;

      ws.onopen = () => {
        clearInterval(pingInterval);
        apiService.getNotifications().then(setNotifications).catch(console.error);
        pingInterval = setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ event: 'ping' }));
          }
        }, 25000);
      };

      ws.onmessage = (event) => {
        try {
          const raw = JSON.parse(event.data);
          handleIncomingEvent(raw);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('app:notif_ws_event', { detail: raw }));
          }
        } catch (_) {}
      };
    } catch (err) {
      console.warn('Failed to connect to notifications WS:', err);
    }

    // Also listen to app:ws_event from ChatContext, skipping notification.new to avoid double toasts
    const handleAppWsEvent = (e: any) => {
      if (e.detail) {
        const evType = e.detail.event || e.detail.type;
        if (evType === 'notification.new') return;
        handleIncomingEvent(e.detail);
      }
    };
    window.addEventListener('app:ws_event', handleAppWsEvent);

    return () => {
      if (pingInterval) clearInterval(pingInterval);
      window.removeEventListener('app:ws_event', handleAppWsEvent);
      if (notifWsRef.current) {
        notifWsRef.current.close();
        notifWsRef.current = null;
      }
    };
  }, [currentUser?.id]);

  const handleIncomingEvent = (raw: any) => {
    const eventType = raw.event || raw.type;
    const data = raw.data || raw.payload || raw;
    // Notifications have their own durable events; message/task broadcasts only refresh other views.
    if (['message.new', 'message', 'task.created', 'task.updated'].includes(eventType)) return;

    if (eventType === 'notification.new') {
      const title = data.title || 'New Notification';
      const message = data.message || data.body || '';
      const type = data.type || 'info';

      addNotificationWithToast({
        id: data.id,
        timestamp: data.created_at,
        title,
        message,
        type,
        task_id: data.task_id,
        conversation_id: data.conversation_id,
      });
    } else if (eventType === 'task.created') {
      // If task created and assigned to current user
      if (data.assignee_id === currentUser?.id && data.creator_id !== currentUser?.id) {
        addNotificationWithToast({
          title: 'New Task Assigned',
          message: `${data.creator?.full_name || 'A teammate'} assigned you: ${data.title}`,
          type: 'task',
          task_id: data.id,
        });
      }
    } else if (eventType === 'task.updated') {
      // Only toast status updates if user is assignee or creator
      if (data.status && (data.assignee_id === currentUser?.id || data.creator_id === currentUser?.id)) {
        addNotificationWithToast({
          title: 'Task Status Updated',
          message: `Task #${data.task_id} status changed to ${String(data.status).replace('_', ' ')}`,
          type: 'task',
          task_id: data.task_id,
        });
      }
    } else if (eventType === 'message.new' || eventType === 'message') {
      const msgPayload = data.data || data;
      const senderId = msgPayload.sender_id || msgPayload.sender?.id;
      if (senderId && senderId !== currentUser?.id) {
        const senderName = msgPayload.sender?.full_name || msgPayload.sender?.username || 'Teammate';
        const msgText = msgPayload.content || (msgPayload.attachment_url ? 'Sent an attachment' : 'New message');
        addNotificationWithToast({
          title: `New message from ${senderName}`,
          message: msgText,
          type: 'chat',
          conversation_id: msgPayload.conversation_id || msgPayload.room_id,
        });
      }
    } else if (eventType === 'meeting.created') {
      const meetingData = data.meeting || data;
      if (meetingData.organizer_id !== currentUser?.id) {
        addNotificationWithToast({
          title: 'New Meeting Scheduled',
          message: `${meetingData.title || 'Team Meeting'} • Starts at ${new Date(meetingData.starts_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
          type: 'info',
        });
      }
    }
  };

  const addNotificationWithToast = (item: {
    id?: number;
    timestamp?: string;
    title: string;
    message: string;
    type: AppNotification['type'];
    task_id?: number;
    conversation_id?: number;
  }) => {
    // Deduplication check: ignore identical title + message within 8 seconds
    const dedupKey = item.id ? `notification:${item.id}` : `${item.title.trim()}::${item.message.trim()}`;
    const nowMs = Date.now();
    const lastSeen = recentDedupeRef.current.get(dedupKey) || 0;
    if (nowMs - lastSeen < 8000) {
      return;
    }
    recentDedupeRef.current.set(dedupKey, nowMs);

    // Prune stale cache entries
    if (recentDedupeRef.current.size > 80) {
      for (const [k, t] of recentDedupeRef.current.entries()) {
        if (nowMs - t > 20000) recentDedupeRef.current.delete(k);
      }
    }

    const newNotif: AppNotification = {
      id: item.id ?? Date.now(),
      title: item.title,
      message: item.message,
      type: item.type,
      read: false,
      timestamp: item.timestamp || new Date().toISOString(),
      task_id: item.task_id,
      conversation_id: item.conversation_id,
    };

    // Add to notifications list
    setNotifications((prev) => [newNotif, ...prev.filter(notification => notification.id !== newNotif.id)]);

    // Create toast with auto-dismiss
    const toastId = `toast_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const toastItem: ToastNotification = { ...newNotif, toastId };
    setToasts((prev) => [toastItem, ...prev.slice(0, 3)]); // max 4 simultaneous toasts

    // Auto dismiss after 6 seconds
    setTimeout(() => {
      dismissToast(toastId);
    }, 6000);

    // Throttled pleasant chime (at most once every 4s)
    if (nowMs - lastChimeTimeRef.current >= 4000) {
      lastChimeTimeRef.current = nowMs;
      playSound();
    }

    // Desktop system notification
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(item.title, {
          body: item.message,
          icon: '/favicon.ico',
        });
      } catch (_) {}
    }
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  const markAsRead = (id: number) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    apiService.markNotificationRead(id);
  };

  const markAllRead = () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    apiService.markAllNotificationsRead();
  };

  const clearAll = async () => {
    setNotifications([]);
    setToasts([]);
    await apiService.clearNotifications();
  };

  const deleteNotification = async (id: number) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    setToasts((prev) => prev.filter((t) => t.id !== id));
    await apiService.deleteNotification(id);
  };

  const dismissToast = (toastId: string) => {
    setToasts((prev) => prev.filter((t) => t.toastId !== toastId));
  };

  const addNotification = (notif: Omit<AppNotification, 'id' | 'timestamp' | 'read'>) => {
    addNotificationWithToast(notif);
  };

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        toasts,
        unreadCount,
        markAsRead,
        markAllRead,
        clearAll,
        deleteNotification,
        dismissToast,
        addNotification,
        playNotificationSound: playSound,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
};
