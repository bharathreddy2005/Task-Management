import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import type { ChatRoom, Message, IncomingCall } from '../types';
import { apiService, tokenStorage, ensureUtcIso, mapMessage } from '../services/api';
import { ReconnectingSocket } from '../services/ReconnectingSocket';
import { useAuth } from './AuthContext';

export interface ActiveCallState {
  room: ChatRoom;
  type: 'audio' | 'video';
  isInitiator?: boolean;
  autoShareScreen?: boolean;
}

export interface ActiveRoomCall {
  roomId: number;
  isActive: boolean;
  type: 'audio' | 'video';
  initiatorName?: string;
  participantCount?: number;
  participants?: number[];
}

interface ChatContextType {
  rooms: ChatRoom[];
  activeRoom: ChatRoom | null;
  messages: Message[];
  typingUsers: number[];
  incomingCall: IncomingCall | null;
  activeCall: ActiveCallState | null;
  activeRoomCalls: Record<number, ActiveRoomCall>;
  unreadByRoom: Record<number, number>;
  unreadByUser: Record<number, number>;
  mobileDrawerOpen: boolean;
  setMobileDrawerOpen: (open: boolean) => void;
  setActiveRoom: (room: ChatRoom | null) => void;
  sendMessage: (content: string, attachment?: { url: string; name: string; type: string }) => Promise<void>;
  openTaskChat: (taskId: number) => Promise<void>;
  startDirectMessage: (targetUserId: number) => Promise<void>;
  createChannel: (name: string, description?: string, memberIds?: number[]) => Promise<ChatRoom>;
  updateChannel: (channelId: number, data: { name?: string; description?: string; memberIds?: number[] }) => Promise<ChatRoom>;
  deleteChannel: (channelId: number) => Promise<void>;
  sendTyping: (isTyping: boolean) => void;
  sendCallEvent: (type: 'audio' | 'video') => void;
  startCall: (type: 'audio' | 'video', targetRoom?: ChatRoom, autoShareScreen?: boolean) => void;
  joinActiveCall: (targetRoom?: ChatRoom, callType?: 'audio' | 'video') => void;
  acceptCall: (incoming: IncomingCall) => void;
  endCall: () => void;
  sendWsMessage: (data: any) => void;
  subscribeWs: (handler: (data: any) => void) => () => void;
  clearIncomingCall: () => void;
  deleteMessage: (messageId: number, mode?: 'for_me' | 'for_everyone') => Promise<void>;
}

const ChatContext = createContext<ChatContextType | undefined>(undefined);


export const ChatProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser, users } = useAuth();
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState<ChatRoom | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [typingUsers, setTypingUsers] = useState<number[]>([]);
  const [incomingCall, setIncomingCall] = useState<IncomingCall | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallState | null>(null);
  const [activeRoomCalls, setActiveRoomCalls] = useState<Record<number, ActiveRoomCall>>({});
  const [unreadByRoom, setUnreadByRoom] = useState<Record<number, number>>({});
  const [unreadByUser, setUnreadByUser] = useState<Record<number, number>>({});
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const wsRef = useRef<ReconnectingSocket | null>(null);
  const listenersRef = useRef<Set<(data: any) => void>>(new Set());
  const messageRequestsRef = useRef(new Map<string, { resolve: (msg: Message) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>());
  const pendingWsQueueRef = useRef<any[]>([]);
  const processedMsgIdsRef = useRef<Set<number>>(new Set());

  // Initial rooms & unread fetch
  useEffect(() => {
    if (!currentUser) {
      setRooms([]); setActiveRoom(null); setMessages([]);
      return;
    }
    const fetchRoomsAndUnread = async () => {
      try {
        const data = await apiService.getRooms();
        setRooms(data);
        if (data.length > 0 && !activeRoom) {
          setActiveRoom(data[0]);
        }
        const unread = await apiService.getUnreadCounts();
        setUnreadByRoom(unread.by_conversation || {});
        setUnreadByUser(unread.by_user || {});
      } catch (err) {
        console.error("Failed to load chat rooms or unread counts", err);
      }
    };
    fetchRoomsAndUnread();
  }, [currentUser?.id]);

  // Listen to global notification / chat events
  useEffect(() => {
    const handleGlobalEvent = (e: any) => {
      if (!e.detail) return;
      const raw = e.detail;
      const evType = raw.event || raw.type;
      const payload = raw.data || raw.payload || raw;
      if (evType === 'task.created' || evType === 'connection.resync') {
        apiService.getRooms().then(setRooms).catch(console.error);
      }
      if (evType === 'notification.new' && ['chat', 'message', 'ai_followup'].includes(payload.type)) {
        const cId = payload.conversation_id;
        const sId = payload.sender_id;
        const mId = payload.message_id;
        if (mId) {
          if (processedMsgIdsRef.current.has(mId)) return;
          processedMsgIdsRef.current.add(mId);
        }
        if (cId && activeRoom?.id !== cId) {
          setUnreadByRoom(prev => ({ ...prev, [cId]: (prev[cId] || 0) + 1 }));
        }
        if (sId && sId !== currentUser?.id && (!activeRoom || activeRoom.id !== cId)) {
          setUnreadByUser(prev => ({ ...prev, [sId]: (prev[sId] || 0) + 1 }));
        }
      }
    };
    window.addEventListener('app:ws_event', handleGlobalEvent);
    window.addEventListener('app:notif_ws_event', handleGlobalEvent);
    return () => {
      window.removeEventListener('app:ws_event', handleGlobalEvent);
      window.removeEventListener('app:notif_ws_event', handleGlobalEvent);
    };
  }, [activeRoom, currentUser]);

  // Fetch messages & set up WS connection when active room changes
  useEffect(() => {
    if (!activeRoom || !currentUser) return;

    setMessages([]);

    const loadMessages = async () => {

      try {
        const history = await apiService.getMessages(activeRoom.id);
        const latest = Math.max(0, ...history.map(m => m.id));
        setMessages(prev => [...history.map(message => ({ ...message,
          read_by: [...new Set([...(message.read_by || []), ...(prev.find(m => m.id === message.id)?.read_by || [])])],
        })), ...prev.filter(m => m.id > latest)]);
        await apiService.markConversationRead(activeRoom.id);
      } catch (err) {
        console.error("Failed to load room messages", err);
      }
    };
    loadMessages();

    // Vite dev server proxies /ws to localhost:8000 (see vite.config.ts)
    // In production, connect directly to backend host:8000
    const token = tokenStorage.get() || '';
    const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${wsProtocol}//${window.location.host}/ws/chat/${activeRoom.id}?token=${token}`;
    const ws = new ReconnectingSocket(wsUrl);
    wsRef.current = ws;

    ws.onopen = () => {
      loadMessages();
      apiService.getRooms().then(setRooms).catch(console.error);
      apiService.getUnreadCounts().then(unread => {
        setUnreadByRoom(unread.by_conversation || {}); setUnreadByUser(unread.by_user || {});
      }).catch(console.error);
      // Query active call status for this room immediately
      try {
        ws.send(JSON.stringify({
          event: 'call.get_status',
          data: { conversation_id: activeRoom.id }
        }));
      } catch (_) {}

      // Flush any queued signaling or chat messages
      while (pendingWsQueueRef.current.length > 0) {
        const item = pendingWsQueueRef.current.shift();
        try {
          ws.send(JSON.stringify(item));
        } catch (_) {}
      }
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        listenersRef.current.forEach(handler => handler(data));
        window.dispatchEvent(new CustomEvent('app:ws_event', { detail: data }));

        const eventType = data.event || data.type;
        if (eventType === 'message.ack' || eventType === 'message.error') {
          const pending = messageRequestsRef.current.get(data.request_id);
          if (pending) {
            clearTimeout(pending.timer); messageRequestsRef.current.delete(data.request_id);
            if (eventType === 'message.ack') pending.resolve(mapMessage(data.data));
            else pending.reject(new Error(data.data?.message || 'Message failed'));
          }
          return;
        }
        if (eventType === 'message.read') {
          const ids: number[] = data.data.message_ids || [data.data.message_id];
          setMessages(prev => prev.map(msg => ids.includes(msg.id) ? {
            ...msg, read_by: [...new Set([...(msg.read_by || []), data.data.employee_id])],
          } : msg));
        } else if (eventType === 'message.updated') {
          setMessages(prev => prev.map(msg => msg.id === data.data.id ? { ...msg, task_id: data.data.task_id } : msg));
        } else if (eventType === 'connection.resync') {
          loadMessages(); apiService.getRooms().then(setRooms).catch(console.error);
        }

        if (eventType === 'typing.start') {
          const userId = data.data?.employee_id ?? data.user_id;
          if (userId && userId !== currentUser.id) {
            setTypingUsers(prev => (prev.includes(userId) ? prev : [...prev, userId]));
          }
        } else if (eventType === 'typing.stop') {
          const userId = data.data?.employee_id ?? data.user_id;
          setTypingUsers(prev => prev.filter(id => id !== userId));
        } else if (eventType === 'message.new' || eventType === 'message') {
          const msgPayload = data.data || data;
          const msgRoomId = msgPayload.conversation_id || msgPayload.room_id;
          const senderId = msgPayload.sender_id || msgPayload.sender?.id;

          if (senderId && senderId !== currentUser.id) {
            if (activeRoom && msgRoomId === activeRoom.id) {
              apiService.markConversationRead(msgRoomId);
            } else {
              const msgId = msgPayload.id;
              if (!msgId || !processedMsgIdsRef.current.has(msgId)) {
                if (msgId) processedMsgIdsRef.current.add(msgId);
                if (msgRoomId) {
                  setUnreadByRoom(prev => ({ ...prev, [msgRoomId]: (prev[msgRoomId] || 0) + 1 }));
                }
                if (senderId) {
                  setUnreadByUser(prev => ({ ...prev, [senderId]: (prev[senderId] || 0) + 1 }));
                }
              }
            }
          }

          if (activeRoom && msgRoomId === activeRoom.id) {
            const newMsg: Message = {
              id: msgPayload.id,
              content: msgPayload.content || '',
              timestamp: ensureUtcIso(msgPayload.created_at || msgPayload.timestamp),
              sender_id: msgPayload.sender_id,
              sender_name: msgPayload.sender?.full_name || msgPayload.sender?.username,
              room_id: msgRoomId,
              is_ai: msgPayload.is_ai ?? msgPayload.is_ai_message ?? false,
              task_id: msgPayload.task_id,
              read_by: msgPayload.read_by || [],
              attachment_url: msgPayload.attachment_url,
              attachment_name: msgPayload.attachment_name,
              attachment_type: msgPayload.attachment_type,
            };
            setMessages(prev => (prev.some(m => m.id === newMsg.id) ? prev : [...prev, newMsg]));
          }

        } else if (eventType === 'message.deleted') {
          const payload = data.data || {};
          const msgId = payload.message_id;
          if (msgId) {
            setMessages(prev => prev.filter(m => m.id !== msgId));
          }
        } else if (eventType === 'conversation.updated') {
          const payload = data.data || {};
          if (payload.id) {
            setRooms(prev => prev.map(r => r.id === payload.id ? { ...r, ...payload } : r));
            setActiveRoom(prev => prev && prev.id === payload.id ? { ...prev, ...payload } : prev);
          }
        } else if (eventType === 'conversation.deleted') {
          const payload = data.data || {};
          const convId = payload.conversation_id;
          if (convId) {
            setRooms(prev => {
              const remaining = prev.filter(r => r.id !== convId);
              setActiveRoom(currentActive => currentActive && currentActive.id === convId ? (remaining[0] || null) : currentActive);
              return remaining;
            });
          }
        } else if (eventType === 'call.incoming') {
          const payload = data.data || {};
          const callType: 'audio' | 'video' = payload.type === 'audio' ? 'audio' : 'video';
          setIncomingCall({
            roomId: payload.conversation_id,
            type: callType,
            callerId: payload.employee_id,
          });

          // Play a ringtone using AudioContext beep
          try {
            const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
            if (AudioCtx) {
              const ctx = new AudioCtx();
              if (ctx.state === 'suspended') {
                ctx.resume();
              }
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              osc.connect(gain);
              gain.connect(ctx.destination);
              osc.type = 'sine';
              osc.frequency.setValueAtTime(480, ctx.currentTime);
              gain.gain.setValueAtTime(0.3, ctx.currentTime);
              osc.start();
              osc.stop(ctx.currentTime + 0.6);
            }
          } catch (_) { /* audio not available */ }

          // Browser notification
          if (Notification.permission === 'granted') {
            new Notification('📞 Incoming Call', {
              body: `You have an incoming ${callType === 'audio' ? 'voice' : 'video'} call!`,
            });
          } else if (Notification.permission !== 'denied') {
            Notification.requestPermission().then(perm => {
              if (perm === 'granted') {
                new Notification('📞 Incoming Call', {
                  body: `You have an incoming ${callType === 'audio' ? 'voice' : 'video'} call!`,
                });
              }
            });
          }
        } else if (eventType === 'call.status') {
          const payload = data.data || {};
          const convId = payload.conversation_id;
          if (convId) {
            setActiveRoomCalls(prev => ({
              ...prev,
              [convId]: {
                roomId: convId,
                isActive: Boolean(payload.is_active),
                type: payload.type || 'video',
                initiatorName: payload.initiator_name,
                participantCount: payload.participant_count ?? (payload.is_active ? 1 : 0),
                participants: payload.participants || (payload.is_active ? prev[convId]?.participants || [] : []),
              }
            }));
          }
        } else if (eventType === 'call.participant_left') {
          const payload = data.data || {};
          const convId = payload.conversation_id;
          if (convId) {
            setActiveRoomCalls(prev => ({
              ...prev,
              [convId]: {
                roomId: convId,
                isActive: Boolean(payload.is_active),
                type: payload.type || 'video',
                initiatorName: payload.initiator_name,
                participantCount: payload.remaining_count ?? 1,
                participants: payload.participants || prev[convId]?.participants?.filter((id: number) => id !== payload.employee_id) || [],
              }
            }));
          }
        } else if (eventType === 'call.end' || eventType === 'call.reject') {
          const payload = data.data || {};
          const convId = payload.conversation_id || activeRoom?.id;
          if (convId && eventType === 'call.end') {
            setActiveRoomCalls(prev => ({
              ...prev,
              [convId]: {
                ...(prev[convId] || { roomId: convId, type: 'video' }),
                isActive: false,
                participantCount: 0,
                participants: [],
              }
            }));
          }
          setIncomingCall(null);
        }
        // connection.ready is informational, no action needed
      } catch (e) {
        console.warn('WS Parse error', e);
      }
    };

    ws.onclose = () => {
      setTypingUsers([]);
      for (const pending of messageRequestsRef.current.values()) { clearTimeout(pending.timer); pending.reject(new Error('Connection closed')); }
      messageRequestsRef.current.clear();
    };
    return () => {
      ws.close();
      setTypingUsers([]);
    };
  }, [activeRoom?.id, currentUser?.id]);

  const sendMessage = async (
    content: string,
    attachment?: { url: string; name: string; type: string }
  ) => {
    if (!activeRoom || !currentUser || (!content.trim() && !attachment)) return;
    sendTyping(false);
    try {
      const requestId = crypto.randomUUID();
      const payload = { content, idempotency_key: requestId, attachment_url: attachment?.url,
        attachment_name: attachment?.name, attachment_type: attachment?.type };
      let newMsg: Message;
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        try {
          newMsg = await new Promise<Message>((resolve, reject) => {
            const timer = setTimeout(() => { messageRequestsRef.current.delete(requestId); reject(new Error('Message acknowledgement timed out')); }, 10000);
            messageRequestsRef.current.set(requestId, { resolve, reject, timer });
            wsRef.current!.send(JSON.stringify({ event: 'message.send', request_id: requestId, data: payload }));
          });
        } catch {
          newMsg = await apiService.sendMessage(activeRoom.id, currentUser.id, content, attachment, requestId);
        }
      } else {
        newMsg = await apiService.sendMessage(activeRoom.id, currentUser.id, content, attachment, requestId);
      }
      setMessages(prev => (prev.some(m => m.id === newMsg.id) ? prev : [...prev, newMsg]));
    } catch (err) {
      console.error("Failed to send message", err);
      throw err;
    }
  };


  const handleSetActiveRoom = (room: ChatRoom | null) => {
    setActiveRoom(room);
    setMobileDrawerOpen(false);
    if (!room) return;
    setUnreadByRoom(prev => ({ ...prev, [room.id]: 0 }));
    if (!room.is_group && room.members) {
      const other = room.members.find((m: any) => (m.id || m) !== currentUser?.id);
      const otherId = typeof other === 'number' ? other : other?.id;
      if (otherId) {
        setUnreadByUser(prev => ({ ...prev, [otherId]: 0 }));
      }
    }
    apiService.markConversationRead(room.id);
  };

  const openTaskChat = async (taskId: number) => {
    const room = await apiService.openTaskDiscussion(taskId);
    setRooms(prev => [...prev.filter(r => r.id !== room.id), room]);
    handleSetActiveRoom(room);
  };

  const startDirectMessage = async (targetUserId: number) => {
    if (!currentUser) return;
    setMobileDrawerOpen(false);
    setUnreadByUser(prev => ({ ...prev, [targetUserId]: 0 }));
    try {
      const dmRoom = await apiService.getDirectRoom(currentUser.id, targetUserId);
      const targetUser = users.find(u => u.id === targetUserId);
      if (targetUser && (!dmRoom.name || dmRoom.name === 'Direct Message')) {
        dmRoom.name = targetUser.full_name || targetUser.username;
      }
      if (!dmRoom.members || dmRoom.members.length === 0) {
        dmRoom.members = [currentUser, targetUser].filter(Boolean) as any[];
      }
      setUnreadByRoom(prev => ({ ...prev, [dmRoom.id]: 0 }));
      apiService.markConversationRead(dmRoom.id);
      setActiveRoom(dmRoom);
      if (!rooms.find(r => r.id === dmRoom.id)) {
        setRooms(prev => [...prev, dmRoom]);
      }
    } catch (err) {
      console.error("Failed to start DM", err);
    }
  };

  const createChannel = async (name: string, description?: string, memberIds?: number[]) => {
    try {
      const newRoom = await apiService.createChannel(name, description, memberIds);
      setRooms(prev => {
        if (prev.some(r => r.id === newRoom.id)) return prev;
        return [...prev, newRoom];
      });
      setActiveRoom(newRoom);
      setMobileDrawerOpen(false);
      return newRoom;
    } catch (err) {
      console.error("Failed to create channel", err);
      throw err;
    }
  };

  const updateChannel = async (channelId: number, data: { name?: string; description?: string; memberIds?: number[] }) => {
    try {
      const updated = await apiService.updateChannel(channelId, data);
      setRooms(prev => prev.map(r => r.id === channelId ? { ...r, ...updated } : r));
      setActiveRoom(prev => prev && prev.id === channelId ? { ...prev, ...updated } : prev);
      return updated;
    } catch (err) {
      console.error("Failed to update channel", err);
      throw err;
    }
  };

  const deleteChannel = async (channelId: number) => {
    try {
      await apiService.deleteChannel(channelId);
      setRooms(prev => {
        const remaining = prev.filter(r => r.id !== channelId);
        setActiveRoom(curr => curr && curr.id === channelId ? (remaining[0] || null) : curr);
        return remaining;
      });
    } catch (err) {
      console.error("Failed to delete channel", err);
      throw err;
    }
  };

  const sendTyping = (isTyping: boolean) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && currentUser) {
      wsRef.current.send(JSON.stringify({
        event: isTyping ? 'typing.start' : 'typing.stop',
        data: { employee_id: currentUser.id },
      }));
    }
  };

  const sendCallEvent = (type: 'audio' | 'video', targetRoom?: ChatRoom) => {
    const room = targetRoom || activeRoom;
    if (!room || !currentUser) return;

    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        event: 'call.start',
        data: { type, conversation_id: room.id },
      }));
    }
    const startText = `${type === 'audio' ? '📞 Voice' : '📹 Video'} call started`;
    apiService.sendMessage(room.id, currentUser.id, startText).then(newMsg => {
      setMessages(prev => (prev.some(m => m.id === newMsg.id) ? prev : [...prev, newMsg]));
    }).catch(() => {});
  };

  const startCall = (type: 'audio' | 'video', targetRoom?: ChatRoom, autoShareScreen: boolean = false) => {
    const room = targetRoom || activeRoom;
    if (!room || !currentUser) return;
    setActiveCall({ room, type, isInitiator: true, autoShareScreen });
    setActiveRoomCalls(prev => ({
      ...prev,
      [room.id]: {
        roomId: room.id,
        isActive: true,
        type,
        initiatorName: currentUser.full_name || currentUser.username,
        participantCount: 1,
      }
    }));
    sendCallEvent(type, room);
  };

  const joinActiveCall = (targetRoom?: ChatRoom, callType?: 'audio' | 'video') => {
    const room = targetRoom || activeRoom;
    if (!room || !currentUser) return;
    const existingCall = activeRoomCalls[room.id];
    const type = callType || existingCall?.type || 'video';
    setActiveRoom(room);
    setActiveCall({ room, type, isInitiator: false });
    sendWsMessage({
      event: 'call.ready',
      data: { conversation_id: room.id, type, employee_id: currentUser.id }
    });
  };

  const acceptCall = (incoming: IncomingCall) => {
    const targetRoom = rooms.find(r => r.id === incoming.roomId) || (activeRoom?.id === incoming.roomId ? activeRoom : null) || {
      id: incoming.roomId,
      name: 'Call',
      is_group: false,
    } as ChatRoom;
    if (!currentUser) return;
    setActiveRoom(targetRoom);
    setActiveCall({ room: targetRoom, type: incoming.type, isInitiator: false });
    sendWsMessage({
      event: 'call.accept',
      data: { conversation_id: incoming.roomId, employee_id: currentUser.id, type: incoming.type }
    });
    setIncomingCall(null);
  };

  const endCall = () => {
    setActiveCall(null);
  };

  const activeRoomRef = useRef<ChatRoom | null>(activeRoom);
  useEffect(() => {
    activeRoomRef.current = activeRoom;
  }, [activeRoom]);

  const sendWsMessage = useCallback((data: any) => {
    const payload = { ...data };
    if (activeRoomRef.current && payload.data && typeof payload.data === 'object' && !payload.data.conversation_id) {
      payload.data.conversation_id = activeRoomRef.current.id;
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      try {
        wsRef.current.send(JSON.stringify(payload));
      } catch (err) {
        console.warn('Failed to send WS message, queueing:', err);
        pendingWsQueueRef.current.push(payload);
      }
    } else {
      pendingWsQueueRef.current.push(payload);
    }
  }, []);

  const subscribeWs = useCallback((handler: (data: any) => void) => {
    listenersRef.current.add(handler);
    return () => {
      listenersRef.current.delete(handler);
    };
  }, []);

  const clearIncomingCall = () => setIncomingCall(null);

  const deleteMessage = async (messageId: number, mode: 'for_me' | 'for_everyone' = 'for_everyone') => {
    // Optimistic removal
    setMessages(prev => prev.filter(m => m.id !== messageId));
    try {
      await apiService.deleteMessage(messageId, mode);
    } catch (err) {
      console.error('Failed to delete message:', err);
    }
  };

  return (
    <ChatContext.Provider
      value={{
        rooms,
        activeRoom,
        messages,
        typingUsers,
        incomingCall,
        activeCall,
        activeRoomCalls,
        unreadByRoom,
        unreadByUser,
        mobileDrawerOpen,
        setMobileDrawerOpen,
        setActiveRoom: handleSetActiveRoom,
        sendMessage,
        openTaskChat,
        startDirectMessage,
        createChannel,
        updateChannel,
        deleteChannel,
        sendTyping,
        sendCallEvent,
        startCall,
        joinActiveCall,
        acceptCall,
        endCall,
        sendWsMessage,
        subscribeWs,
        clearIncomingCall,
        deleteMessage,
      }}
    >

      {children}
    </ChatContext.Provider>
  );
};

export const useChat = () => {
  const context = useContext(ChatContext);
  if (!context) {
    throw new Error('useChat must be used within a ChatProvider');
  }
  return context;
};
