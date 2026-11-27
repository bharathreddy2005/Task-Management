import { useState, useEffect, useRef } from 'react';
import './ChatApp.css';

interface User {
  id: number;
  username: string;
  is_ai_agent: boolean;
  is_online: boolean;
}

interface ChatRoom {
  id: number;
  name: string;
  is_group: boolean;
}

interface Message {
  id: number;
  content: string;
  timestamp: string;
  sender_id: number;
  room_id: number;
}

const HOST = window.location.hostname;
const API_URL = `http://${HOST}:8000`;

interface ChatAppProps {
  currentUserId: number;
}

export default function ChatApp({ currentUserId }: ChatAppProps) {
  const [users, setUsers] = useState<Record<number, User>>({});
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [activeRoom, setActiveRoom] = useState<ChatRoom | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputText, setInputText] = useState('');
  const [typingUsers, setTypingUsers] = useState<number[]>([]);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const typingTimeoutRef = useRef<any>(null);

  // Fetch initial data (Users and Rooms)
  useEffect(() => {
    const fetchData = async () => {
      try {
        const usersRes = await fetch(`${API_URL}/users`);
        const usersData: User[] = await usersRes.json();
        const usersMap = usersData.reduce((acc, user) => ({ ...acc, [user.id]: user }), {});
        setUsers(usersMap);

        const roomsRes = await fetch(`${API_URL}/rooms`);
        const roomsData: ChatRoom[] = await roomsRes.json();
        setRooms(roomsData);
        
        if (roomsData.length > 0) {
          setActiveRoom(roomsData[0]);
        }
      } catch (err) {
        console.error("Failed to fetch initial data", err);
      }
    };
    fetchData();
  }, []);

  // Fetch messages and set up WebSocket when active room changes
  useEffect(() => {
    if (!activeRoom) return;

    // Initial fetch
    const fetchMessages = async () => {
      try {
        const res = await fetch(`${API_URL}/messages/${activeRoom.id}`);
        const data = await res.json();
        setMessages(data);
      } catch (err) {
        console.error("Failed to fetch messages", err);
      }
    };
    fetchMessages();
    
    // Connect WebSocket
    const ws = new WebSocket(`ws://${HOST}:8000/ws/${activeRoom.id}/${currentUserId}`);
    wsRef.current = ws;
    
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'typing') {
        if (data.user_id !== currentUserId) {
          setTypingUsers(prev => {
            if (data.is_typing) {
              return prev.includes(data.user_id) ? prev : [...prev, data.user_id];
            } else {
              return prev.filter(id => id !== data.user_id);
            }
          });
        }
      } else {
        // Assume it's a message
        setMessages(prev => [...prev, data]);
      }
    };
    
    ws.onerror = (error) => {
      console.error("WebSocket error", error);
    };

    return () => {
      ws.close();
      setTypingUsers([]); // Reset typing indicator on room change
    };
  }, [activeRoom]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, typingUsers]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setInputText(e.target.value);
    
    // Send typing indicator
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'typing', user_id: currentUserId, is_typing: true }));
      
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'typing', user_id: currentUserId, is_typing: false }));
        }
      }, 2000); // stop typing after 2s of inactivity
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputText.trim() || !activeRoom) return;

    const newMsgPayload = {
      content: inputText,
      room_id: activeRoom.id,
      sender_id: currentUserId
    };
    
    setInputText('');
    
    // Send stopped typing immediately
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'typing', user_id: currentUserId, is_typing: false }));
    }

    try {
      await fetch(`${API_URL}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newMsgPayload)
      });
      // Do not optimistically update `setMessages` here, 
      // the WebSocket broadcast will trigger the UI update!
    } catch (err) {
      console.error("Failed to send message", err);
    }
  };

  const typingArray = Array.from(typingUsers);

  return (
    <div className="chat-container">
      {/* Sidebar */}
      <div className="chat-sidebar">
        <div className="sidebar-header">
          <h2>Iryax Chat</h2>
          <div className="status-indicator online"></div>
        </div>
        
        <div className="search-bar">
          <input type="text" placeholder="Search employees or teams..." />
        </div>

        <div className="chat-list">
          {rooms.filter(r => r.is_group).map((room) => (
            <div 
              key={`room-${room.id}`} 
              className={`chat-list-item ${activeRoom?.id === room.id ? 'active' : ''}`}
              onClick={() => setActiveRoom(room)}
            >
              <div className="avatar-placeholder">
                👥
              </div>
              <div className="chat-info">
                <h4>{room.name}</h4>
                <span className="preview-text">
                   View conversation...
                </span>
              </div>
            </div>
          ))}
          
          <div className="sidebar-section-header" style={{ padding: '10px 20px', color: '#94a3b8', fontSize: '0.8rem', marginTop: '10px' }}>
            DIRECT MESSAGES
          </div>
          
          {Object.values(users).filter(u => u.id !== currentUserId).map((user) => (
            <div 
              key={`user-${user.id}`} 
              className="chat-list-item"
              onClick={async () => {
                // Get or create 1-on-1 room
                try {
                  const res = await fetch(`${API_URL}/rooms/direct?user1_id=${currentUserId}&user2_id=${user.id}`, {
                    method: 'POST'
                  });
                  const roomData = await res.json();
                  setActiveRoom(roomData);
                  // Optionally add to rooms if not there
                  if (!rooms.find(r => r.id === roomData.id)) {
                    setRooms(prev => [...prev, roomData]);
                  }
                } catch (err) {
                  console.error("Failed to start DM", err);
                }
              }}
            >
              <div className="avatar-placeholder">
                {user.is_ai_agent ? '🤖' : user.username.charAt(0)}
              </div>
              <div className="chat-info">
                <h4>{user.username} {user.is_ai_agent && '(AI)'}</h4>
                <span className="preview-text">
                   {user.is_online ? 'Online' : 'Offline'}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Main Chat Area */}
      <div className="chat-main">
        {activeRoom ? (
          <>
            <div className="chat-header">
              <div className="chat-header-info">
                <h3>
                  {activeRoom.is_group ? activeRoom.name + ' (Group)' : 'Direct Message'}
                </h3>
              </div>
              <div className="chat-header-actions">
                <button className="icon-btn">📞</button>
                <button className="icon-btn">ℹ️</button>
              </div>
            </div>

            <div className="chat-messages">
              {messages.map((msg) => {
                const isSelf = msg.sender_id === currentUserId;
                const sender = users[msg.sender_id];
                const date = new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

                return (
                  <div key={msg.id} className={`message-wrapper ${isSelf ? 'self' : 'other'}`}>
                    {!isSelf && (
                      <div className="message-avatar">
                        {sender?.is_ai_agent ? '🤖' : (sender?.username.charAt(0) || '?')}
                      </div>
                    )}
                    <div className="message-content">
                      {!isSelf && <span className="sender-name">{sender?.username || 'Unknown'}</span>}
                      <div className="message-bubble">
                        {msg.content}
                      </div>
                      <span className="message-time">{date}</span>
                    </div>
                  </div>
                )
              })}
              
              {/* Typing Indicator */}
              {typingArray.length > 0 && (
                <div className="typing-indicator-container">
                  <span className="typing-text">
                    {typingArray.map(id => users[id]?.username || 'Someone').join(', ')} {typingArray.length > 1 ? 'are' : 'is'} typing...
                  </span>
                </div>
              )}
              
              <div ref={messagesEndRef} />
            </div>

            <form className="chat-input-area" onSubmit={handleSendMessage}>
              <button type="button" className="attach-btn">📎</button>
              <input 
                type="text" 
                placeholder="Type a message..." 
                value={inputText}
                onChange={handleInputChange}
              />
              <button type="submit" className="send-btn">Send</button>
            </form>
          </>
        ) : (
          <div style={{ margin: 'auto', color: '#94a3b8' }}>Select a chat to start messaging</div>
        )}
      </div>
    </div>
  );
}
