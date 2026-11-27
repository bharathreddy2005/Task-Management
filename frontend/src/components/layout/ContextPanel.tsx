import React, { useState, useEffect } from 'react';
import { Hash, Plus, MoreVertical, Edit3, Trash2, X, Search, Phone } from 'lucide-react';
import { useChat } from '../../context/ChatContext';
import { useAuth } from '../../context/AuthContext';
import { CreateChannelModal } from '../common/CreateChannelModal';
import { EditChannelModal } from '../common/EditChannelModal';
import { DeleteChannelModal } from '../common/DeleteChannelModal';
import type { ChatRoom } from '../../types';

const AV_COLORS = ['#00a884', '#0284c7', '#008069', '#2563eb', '#10b981', '#059669'];

function getInitials(name: string) {
  return name.split(/[\s_]+/).map(p => p[0]).join('').toUpperCase().slice(0, 2);
}

export const ContextPanel: React.FC = () => {
  const {
    rooms,
    activeRoom,
    setActiveRoom,
    startDirectMessage,
    activeRoomCalls,
    unreadByRoom,
    unreadByUser,
    setMobileDrawerOpen,
  } = useChat();
  const { currentUser, users } = useAuth();
  const [showCreateChannel, setShowCreateChannel] = useState(false);
  const [editingChannel, setEditingChannel] = useState<ChatRoom | null>(null);
  const [deletingChannel, setDeletingChannel] = useState<ChatRoom | null>(null);
  const [menuOpenChannelId, setMenuOpenChannelId] = useState<number | null>(null);
  const [hoveredRoomId, setHoveredRoomId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'all' | 'unread' | 'channels' | 'direct'>('all');
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' ? window.innerWidth <= 1024 : false);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 1024);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Close channel action dropdown when clicking outside
  useEffect(() => {
    if (menuOpenChannelId === null) return;
    const handleDocClick = () => setMenuOpenChannelId(null);
    window.addEventListener('click', handleDocClick);
    return () => window.removeEventListener('click', handleDocClick);
  }, [menuOpenChannelId]);

  const teamRooms  = rooms.filter(r => r.is_group);
  const directUsers = users.filter(u => u.id !== currentUser?.id && !u.is_ai_agent);
  const isAdmin = currentUser?.role === 'admin';

  const canManageChannel = (room: ChatRoom) => {
    return isAdmin || currentUser?.role === 'team_lead' || room.created_by_id === currentUser?.id;
  };

  const isDMActive = (userId: number) =>
    activeRoom && !activeRoom.is_group &&
    activeRoom.members?.some((m: any) => m === userId || m.id === userId);

  // Filter channels
  const filteredTeamRooms = teamRooms.filter(room => {
    if (filterType === 'direct') return false;
    const unread = unreadByRoom[room.id] || 0;
    if (filterType === 'unread' && unread === 0) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return room.name.toLowerCase().includes(q) || (room.description && room.description.toLowerCase().includes(q));
    }
    return true;
  });

  // Filter teammates
  const filteredDirectUsers = directUsers.filter(user => {
    if (filterType === 'channels') return false;
    const dmRoom = rooms.find(
      (r) => !r.is_group && r.members?.some((m: any) => (m === user.id || m.id === user.id))
    );
    const unread = Math.max(unreadByUser[user.id] || 0, (dmRoom && unreadByRoom[dmRoom.id]) ? unreadByRoom[dmRoom.id] : 0);
    if (filterType === 'unread' && unread === 0) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const name = (user.full_name || user.username).toLowerCase();
      return name.includes(q) || (user.department && user.department.toLowerCase().includes(q));
    }
    return true;
  });

  return (
    <div className="context-panel" style={{
      width: isMobile ? '100%' : '320px',
      minWidth: isMobile ? '100%' : '320px',
      background: '#ffffff',
      borderRight: '1px solid #d1d7db',
      display: 'flex',
      flexDirection: 'column',
      height: '100%',
    }}>
      {/* ── WhatsApp Web Panel Header ── */}
      <div style={{
        height: 59,
        minHeight: 59,
        background: '#f0f2f5',
        borderBottom: '1px solid #d1d7db',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 16px',
        boxSizing: 'border-box',
      }}>
        {/* User Avatar + Chats Title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ position: 'relative' }}>
            <div style={{
              width: 38,
              height: 38,
              borderRadius: '50%',
              background: '#00a884',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: 14,
              boxShadow: '0 1px 3px rgba(0,0,0,0.12)',
            }}>
              {currentUser ? getInitials(currentUser.full_name || currentUser.username) : 'TH'}
            </div>
            <span style={{
              position: 'absolute',
              bottom: 0,
              right: 0,
              width: 10,
              height: 10,
              borderRadius: '50%',
              background: '#25d366',
              border: '2px solid #f0f2f5',
            }} />
          </div>
          <div>
            <div style={{ fontSize: 16, fontWeight: 700, color: '#111b21', letterSpacing: '-0.01em' }}>
              Chats
            </div>
            <div style={{ fontSize: 11, color: '#667781' }}>
              Timely Health
            </div>
          </div>
        </div>

        {/* Action icons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {isAdmin && (
            <button
              onClick={() => setShowCreateChannel(true)}
              title="New Channel (Admin)"
              style={{
                background: '#ffffff',
                border: '1px solid #d1d7db',
                borderRadius: '50%',
                width: 34,
                height: 34,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: '#00a884',
                boxShadow: '0 1px 2px rgba(0,0,0,0.05)',
                transition: 'all 0.15s ease',
              }}
            >
              <Plus size={18} strokeWidth={2.5} />
            </button>
          )}

          {isMobile && (
            <button
              onClick={() => setMobileDrawerOpen(false)}
              title="Close drawer"
              style={{
                background: 'none',
                border: 'none',
                color: '#54656f',
                cursor: 'pointer',
                padding: 6,
                display: 'flex',
              }}
            >
              <X size={20} />
            </button>
          )}
        </div>
      </div>

      {/* ── WhatsApp Search Bar ── */}
      <div style={{ padding: '8px 12px 6px', background: '#ffffff' }}>
        <div style={{
          background: '#f0f2f5',
          borderRadius: 8,
          display: 'flex',
          alignItems: 'center',
          padding: '7px 12px',
          gap: 10,
        }}>
          <Search size={15} color="#54656f" />
          <input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search or start new chat"
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              fontSize: 13.5,
              color: '#111b21',
            }}
          />
          {searchQuery && (
            <button
              onClick={() => setSearchQuery('')}
              style={{ background: 'none', border: 'none', color: '#54656f', cursor: 'pointer', padding: 0, display: 'flex' }}
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* ── WhatsApp Filter Pills (All, Unread, Channels, Teammates) ── */}
      <div style={{
        display: 'flex',
        gap: 6,
        padding: '4px 12px 8px',
        background: '#ffffff',
        borderBottom: '1px solid #e9edef',
        overflowX: 'auto',
        scrollbarWidth: 'none',
      }}>
        {(['all', 'unread', 'channels', 'direct'] as const).map(tab => {
          const labels = { all: 'All', unread: 'Unread', channels: 'Channels', direct: 'Teammates' };
          const isActive = filterType === tab;
          return (
            <button
              key={tab}
              onClick={() => setFilterType(tab)}
              style={{
                padding: '4px 12px',
                borderRadius: 16,
                border: isActive ? '1px solid #00a884' : 'none',
                background: isActive ? '#d9fdd3' : '#f0f2f5',
                color: isActive ? '#008069' : '#54656f',
                fontSize: 12,
                fontWeight: isActive ? 700 : 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                transition: 'all 0.12s ease',
              }}
            >
              {labels[tab]}
            </button>
          );
        })}
      </div>

      {/* ── Conversation List ── */}
      <div style={{ flex: 1, overflowY: 'auto', background: '#ffffff' }}>

        {/* Channels Section */}
        {filteredTeamRooms.length > 0 && (
          <div>
            {filterType === 'all' && (
              <div style={{
                padding: '8px 16px 4px',
                fontSize: 11,
                fontWeight: 700,
                color: '#667781',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                background: '#fafafa',
              }}>
                Team Channels ({filteredTeamRooms.length})
              </div>
            )}
            {filteredTeamRooms.map(room => {
              const isActive = activeRoom?.id === room.id;
              const hasCall = Boolean(activeRoomCalls[room.id]?.isActive);
              const unreadCount = !isActive ? (unreadByRoom[room.id] || 0) : 0;
              const isHovered = hoveredRoomId === room.id;
              const isMenuOpen = menuOpenChannelId === room.id;
              const canManage = canManageChannel(room);

              return (
                <div
                  key={room.id}
                  onClick={() => setActiveRoom(room)}
                  onMouseEnter={() => setHoveredRoomId(room.id)}
                  onMouseLeave={() => setHoveredRoomId(null)}
                  style={{
                    position: 'relative',
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    padding: '10px 16px',
                    cursor: 'pointer',
                    background: isActive ? '#f0f2f5' : isHovered ? '#f5f6f6' : '#ffffff',
                    borderBottom: '1px solid #f0f2f5',
                    transition: 'background 0.1s ease',
                    boxSizing: 'border-box',
                  }}
                >
                  {/* WhatsApp Group Avatar */}
                  <div style={{
                    width: 44,
                    height: 44,
                    minWidth: 44,
                    borderRadius: '50%',
                    background: isActive ? '#00a884' : '#e9edef',
                    color: isActive ? '#ffffff' : '#54656f',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginRight: 12,
                    position: 'relative',
                  }}>
                    <Hash size={20} strokeWidth={2.2} />
                  </div>

                  {/* Channel Name & Preview */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 2 }}>
                      <span style={{
                        fontSize: 15,
                        fontWeight: unreadCount > 0 || isActive ? 700 : 600,
                        color: '#111b21',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}>
                        {room.name}
                      </span>
                      {hasCall && (
                        <span style={{
                          fontSize: 10,
                          fontWeight: 700,
                          color: '#25d366',
                          background: 'rgba(37, 211, 102, 0.12)',
                          padding: '2px 6px',
                          borderRadius: 8,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 3,
                        }}>
                          <Phone size={10} /> LIVE
                        </span>
                      )}
                    </div>
                    <div style={{
                      fontSize: 13,
                      color: '#667781',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}>
                      {room.description || `${room.members?.length || 0} participants`}
                    </div>
                  </div>

                  {/* Unread Badge / Channel Menu */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 8, flexShrink: 0 }}>
                    {unreadCount > 0 && (
                      <span style={{
                        background: '#25d366',
                        color: '#ffffff',
                        fontSize: 11,
                        fontWeight: 700,
                        minWidth: 20,
                        height: 20,
                        borderRadius: 10,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        padding: '0 5px',
                      }}>
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}

                    {canManage && (isHovered || isMenuOpen) && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuOpenChannelId(isMenuOpen ? null : room.id);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#54656f',
                          cursor: 'pointer',
                          padding: 4,
                          display: 'flex',
                          borderRadius: '50%',
                        }}
                      >
                        <MoreVertical size={16} />
                      </button>
                    )}
                  </div>

                  {/* Channel Dropdown Menu */}
                  {isMenuOpen && (
                    <div
                      style={{
                        position: 'absolute',
                        right: 16,
                        top: 48,
                        background: '#ffffff',
                        border: '1px solid #e9edef',
                        borderRadius: 8,
                        boxShadow: '0 4px 16px rgba(11, 20, 26, 0.15)',
                        padding: 4,
                        zIndex: 999,
                        minWidth: 140,
                      }}
                      onClick={e => e.stopPropagation()}
                    >
                      <button
                        onClick={() => {
                          setMenuOpenChannelId(null);
                          setEditingChannel(room);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '7px 12px',
                          background: 'none',
                          border: 'none',
                          color: '#111b21',
                          fontSize: 13,
                          cursor: 'pointer',
                          width: '100%',
                          textAlign: 'left',
                        }}
                      >
                        <Edit3 size={14} color="#00a884" /> Edit
                      </button>
                      <button
                        onClick={() => {
                          setMenuOpenChannelId(null);
                          setDeletingChannel(room);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: '7px 12px',
                          background: 'none',
                          border: 'none',
                          color: '#e11d48',
                          fontSize: 13,
                          cursor: 'pointer',
                          width: '100%',
                          textAlign: 'left',
                        }}
                      >
                        <Trash2 size={14} color="#e11d48" /> Delete
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Teammates Section */}
        {filteredDirectUsers.length > 0 && (
          <div>
            {filterType === 'all' && (
              <div style={{
                padding: '12px 16px 4px',
                fontSize: 11,
                fontWeight: 700,
                color: '#667781',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                background: '#fafafa',
              }}>
                Teammates ({filteredDirectUsers.length})
              </div>
            )}
            {filteredDirectUsers.map(user => {
              const avColor = AV_COLORS[user.id % AV_COLORS.length];
              const initials = getInitials(user.full_name || user.username);
              const isActive = isDMActive(user.id);
              const dmRoom = rooms.find(
                (r) => !r.is_group && r.members?.some((m: any) => (m === user.id || m.id === user.id))
              );
              const unreadCount = !isActive
                ? Math.max(unreadByUser[user.id] || 0, (dmRoom && unreadByRoom[dmRoom.id]) ? unreadByRoom[dmRoom.id] : 0)
                : 0;

              return (
                <div
                  key={user.id}
                  onClick={() => startDirectMessage(user.id)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    padding: '10px 16px',
                    cursor: 'pointer',
                    background: isActive ? '#f0f2f5' : '#ffffff',
                    borderBottom: '1px solid #f0f2f5',
                    transition: 'background 0.1s ease',
                    boxSizing: 'border-box',
                  }}
                  onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = '#f5f6f6'; }}
                  onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = '#ffffff'; }}
                >
                  {/* Avatar with Online Ring */}
                  <div style={{ position: 'relative', marginRight: 12 }}>
                    <div style={{
                      width: 44,
                      height: 44,
                      minWidth: 44,
                      borderRadius: '50%',
                      background: avColor,
                      color: '#ffffff',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontWeight: 700,
                      fontSize: 14,
                    }}>
                      {initials}
                    </div>
                    {user.is_online && (
                      <span style={{
                        position: 'absolute',
                        bottom: 0,
                        right: 0,
                        width: 11,
                        height: 11,
                        borderRadius: '50%',
                        background: '#25d366',
                        border: '2px solid #ffffff',
                      }} />
                    )}
                  </div>

                  {/* Name and Status / Role */}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 2 }}>
                      <span style={{
                        fontSize: 15,
                        fontWeight: unreadCount > 0 || isActive ? 700 : 600,
                        color: '#111b21',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}>
                        {user.full_name || user.username}
                      </span>
                    </div>
                    <div style={{
                      fontSize: 13,
                      color: '#667781',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}>
                      {user.is_online ? <span style={{ color: '#00a884', fontWeight: 600 }}>online</span> : (user.role?.replace('_', ' ') || 'Teammate')}
                    </div>
                  </div>

                  {/* Unread Badge */}
                  {unreadCount > 0 && (
                    <span style={{
                      background: '#25d366',
                      color: '#ffffff',
                      fontSize: 11,
                      fontWeight: 700,
                      minWidth: 20,
                      height: 20,
                      borderRadius: 10,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: '0 5px',
                      marginLeft: 8,
                      flexShrink: 0,
                    }}>
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {filteredTeamRooms.length === 0 && filteredDirectUsers.length === 0 && (
          <div style={{ padding: '36px 20px', textAlign: 'center', color: '#667781', fontSize: 13 }}>
            No chats match &ldquo;{searchQuery}&rdquo;
          </div>
        )}
      </div>

      {isAdmin && (
        <CreateChannelModal
          isOpen={showCreateChannel}
          onClose={() => setShowCreateChannel(false)}
        />
      )}

      {editingChannel && (
        <EditChannelModal
          isOpen={Boolean(editingChannel)}
          channel={editingChannel}
          onClose={() => setEditingChannel(null)}
          onSuccess={(updated) => {
            setEditingChannel(null);
            if (activeRoom?.id === updated.id) {
              setActiveRoom(updated);
            }
          }}
        />
      )}

      {deletingChannel && (
        <DeleteChannelModal
          isOpen={Boolean(deletingChannel)}
          channel={deletingChannel}
          onClose={() => setDeletingChannel(null)}
          onSuccess={() => {
            setDeletingChannel(null);
          }}
        />
      )}
    </div>
  );
};
