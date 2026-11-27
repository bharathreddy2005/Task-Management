import React, { useState, useEffect } from 'react';
import { X, Hash, ShieldCheck, Loader2, Users, Check, Search } from 'lucide-react';
import { useChat } from '../../context/ChatContext';
import { useNotifications } from '../../context/NotificationContext';
import { useAuth } from '../../context/AuthContext';

const AV_COLORS = ['#7b68ee', '#3ec9c9', '#3db77f', '#f0a732', '#e05f5f', '#4a9eff'];

function getInitials(name: string) {
  return name.split(/[\s_]+/).map(p => p[0]).join('').toUpperCase().slice(0, 2);
}

interface CreateChannelModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: (channelId: number) => void;
}

export const CreateChannelModal: React.FC<CreateChannelModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { createChannel } = useChat();
  const { addNotification } = useNotifications();
  const { users, currentUser } = useAuth();

  const [channelName, setChannelName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Initialize selected members when opened or users change
  useEffect(() => {
    if (isOpen && users.length > 0) {
      setSelectedUserIds(users.map(u => u.id));
      setMemberSearch('');
      setError(null);
      setChannelName('');
      setDescription('');
    }
  }, [isOpen, users]);

  if (!isOpen) return null;

  // Format channel name as slug (kebab-case) for clean channel naming
  const formatSlug = (val: string) => {
    return val
      .toLowerCase()
      .replace(/\s+/g, '-')
      .replace(/[^a-z0-9_-]/g, '');
  };

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setChannelName(formatSlug(e.target.value));
    if (error) setError(null);
  };

  const toggleMember = (userId: number) => {
    if (userId === currentUser?.id) return; // Creator is always included
    setSelectedUserIds(prev =>
      prev.includes(userId) ? prev.filter(id => id !== userId) : [...prev, userId]
    );
  };

  const handleSelectAll = () => {
    setSelectedUserIds(users.map(u => u.id));
  };

  const handleClearOthers = () => {
    setSelectedUserIds(currentUser?.id ? [currentUser.id] : []);
  };

  const filteredUsers = users.filter(u => {
    if (!memberSearch.trim()) return true;
    const q = memberSearch.toLowerCase();
    const name = (u.full_name || u.username).toLowerCase();
    const role = (u.role || '').toLowerCase();
    return name.includes(q) || role.includes(q) || u.username.toLowerCase().includes(q);
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = channelName.trim();
    if (!cleanName) {
      setError('Please enter a channel name.');
      return;
    }

    if (currentUser?.role !== 'admin') {
      setError('Only administrators can create team channels.');
      return;
    }

    const finalMemberIds = Array.from(new Set([...selectedUserIds, currentUser?.id].filter(Boolean))) as number[];
    if (finalMemberIds.length === 0) {
      setError('Please select at least one member for the channel.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const newRoom = await createChannel(cleanName, description.trim(), finalMemberIds);
      addNotification({
        title: 'Channel Created',
        message: `#${newRoom.name} was successfully created with ${finalMemberIds.length} member(s).`,
        type: 'task',
      });
      if (onSuccess) {
        onSuccess(newRoom.id);
      }
      onClose();
    } catch (err: any) {
      console.error('Error creating channel:', err);
      const msg = err.message || 'Failed to create channel. Please try again.';
      setError(msg);
      addNotification({
        title: 'Error Creating Channel',
        message: msg,
        type: 'warning',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1100,
        padding: 16,
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 500,
          maxHeight: '92vh',
          background: 'var(--bg-panel, #242424)',
          border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.12))',
          borderRadius: 14,
          boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          animation: 'fadeIn 0.2s ease-out',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 20px',
            borderBottom: '1px solid var(--border-glass, rgba(255, 255, 255, 0.1))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'rgba(255, 255, 255, 0.02)',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 9,
                background: 'rgba(123, 104, 238, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--primary, #7b68ee)',
              }}
            >
              <Hash size={18} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#fff' }}>
                  Create Team Channel
                </h3>
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                    fontSize: 10,
                    fontWeight: 700,
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                    color: 'var(--primary, #7b68ee)',
                    background: 'rgba(123, 104, 238, 0.16)',
                    padding: '2px 7px',
                    borderRadius: 6,
                  }}
                >
                  <ShieldCheck size={11} /> Admin Only
                </span>
              </div>
              <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--text-subtle, #888)' }}>
                Channels are workspace-wide spaces for team communication.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSubmitting}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-subtle, #888)',
              cursor: isSubmitting ? 'not-allowed' : 'pointer',
              padding: 4,
              borderRadius: 6,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={handleSubmit}
          style={{
            padding: '20px',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
            overflowY: 'auto',
          }}
        >
          {error && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.3)',
                color: '#f87171',
                fontSize: 13,
              }}
            >
              {error}
            </div>
          )}

          {/* Channel Name */}
          <div>
            <label
              htmlFor="channel-name-input"
              style={{
                display: 'block',
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--text-muted, #aaa)',
                marginBottom: 6,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Channel Name <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  left: 12,
                  color: 'var(--text-subtle, #777)',
                  fontSize: 15,
                  fontWeight: 600,
                  pointerEvents: 'none',
                }}
              >
                #
              </span>
              <input
                id="channel-name-input"
                type="text"
                autoFocus
                placeholder="e.g. frontend-team, announcements, design"
                value={channelName}
                onChange={handleNameChange}
                disabled={isSubmitting}
                style={{
                  width: '100%',
                  padding: '10px 12px 10px 28px',
                  background: 'rgba(0, 0, 0, 0.25)',
                  border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.15))',
                  borderRadius: 8,
                  color: '#fff',
                  fontSize: 14,
                  outline: 'none',
                  fontFamily: 'inherit',
                  transition: 'border-color 0.15s ease',
                }}
                onFocus={(e) => (e.target.style.borderColor = 'var(--primary, #7b68ee)')}
                onBlur={(e) => (e.target.style.borderColor = 'rgba(255, 255, 255, 0.15)')}
              />
            </div>
            <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--text-subtle, #777)' }}>
              Names must be lowercase without spaces (hyphens allowed).
            </p>
          </div>

          {/* Channel Description */}
          <div>
            <label
              htmlFor="channel-desc-input"
              style={{
                display: 'block',
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--text-muted, #aaa)',
                marginBottom: 6,
                textTransform: 'uppercase',
                letterSpacing: '0.04em',
              }}
            >
              Topic / Purpose <span style={{ color: 'var(--text-subtle, #777)', fontWeight: 400 }}>(Optional)</span>
            </label>
            <input
              id="channel-desc-input"
              type="text"
              placeholder="What's this channel about?"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={isSubmitting}
              style={{
                width: '100%',
                padding: '10px 12px',
                background: 'rgba(0, 0, 0, 0.25)',
                border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.15))',
                borderRadius: 8,
                color: '#fff',
                fontSize: 14,
                outline: 'none',
                fontFamily: 'inherit',
              }}
              onFocus={(e) => (e.target.style.borderColor = 'var(--primary, #7b68ee)')}
              onBlur={(e) => (e.target.style.borderColor = 'rgba(255, 255, 255, 0.15)')}
            />
          </div>

          {/* Interactive Team Members Selector */}
          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 8,
              }}
            >
              <label
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-muted, #aaa)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Users size={14} color="var(--primary, #7b68ee)" />
                Select Team Members{' '}
                <span style={{ color: 'var(--primary, #7b68ee)', fontWeight: 700 }}>
                  ({selectedUserIds.length}/{users.length})
                </span>
              </label>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <button
                  type="button"
                  onClick={handleSelectAll}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--primary, #7b68ee)',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Select All
                </button>
                <span style={{ color: 'var(--text-subtle, #555)', fontSize: 11 }}>•</span>
                <button
                  type="button"
                  onClick={handleClearOthers}
                  style={{
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-subtle, #888)',
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: 'pointer',
                    padding: 0,
                  }}
                >
                  Clear Others
                </button>
              </div>
            </div>

            {/* Member search bar */}
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                marginBottom: 8,
              }}
            >
              <Search
                size={13}
                style={{
                  position: 'absolute',
                  left: 10,
                  color: 'var(--text-subtle, #777)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                placeholder="Search team members by name or role..."
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                style={{
                  width: '100%',
                  padding: '7px 10px 7px 30px',
                  background: 'rgba(0, 0, 0, 0.25)',
                  border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.1))',
                  borderRadius: 7,
                  color: '#fff',
                  fontSize: 12,
                  outline: 'none',
                  fontFamily: 'inherit',
                }}
              />
            </div>

            {/* Scrollable Members List */}
            <div
              style={{
                maxHeight: 180,
                overflowY: 'auto',
                border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.1))',
                borderRadius: 8,
                background: 'rgba(0, 0, 0, 0.2)',
                padding: 4,
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
              }}
            >
              {filteredUsers.length === 0 ? (
                <div
                  style={{
                    padding: '16px',
                    textAlign: 'center',
                    fontSize: 12,
                    color: 'var(--text-subtle, #777)',
                  }}
                >
                  No members found matching "{memberSearch}"
                </div>
              ) : (
                filteredUsers.map((user) => {
                  const isSelected = selectedUserIds.includes(user.id);
                  const isSelf = user.id === currentUser?.id;
                  const color = AV_COLORS[user.id % AV_COLORS.length];
                  const initials = getInitials(user.full_name || user.username);

                  return (
                    <div
                      key={user.id}
                      onClick={() => toggleMember(user.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 10px',
                        borderRadius: 6,
                        background: isSelected ? 'rgba(123, 104, 238, 0.12)' : 'transparent',
                        border: `1px solid ${isSelected ? 'rgba(123, 104, 238, 0.25)' : 'transparent'}`,
                        cursor: isSelf ? 'default' : 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                      onMouseEnter={(e) => {
                        if (!isSelected) e.currentTarget.style.background = 'rgba(255, 255, 255, 0.04)';
                      }}
                      onMouseLeave={(e) => {
                        if (!isSelected) e.currentTarget.style.background = 'transparent';
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        {/* Avatar */}
                        <div
                          style={{
                            width: 28,
                            height: 28,
                            borderRadius: '50%',
                            background: color,
                            color: '#fff',
                            fontSize: 11,
                            fontWeight: 700,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {initials}
                        </div>

                        {/* Name & Role */}
                        <div>
                          <div
                            style={{
                              fontSize: 13,
                              fontWeight: 600,
                              color: '#fff',
                              display: 'flex',
                              alignItems: 'center',
                              gap: 6,
                            }}
                          >
                            <span>{user.full_name || user.username}</span>
                            {isSelf && (
                              <span
                                style={{
                                  fontSize: 10,
                                  color: 'var(--primary, #7b68ee)',
                                  background: 'rgba(123, 104, 238, 0.18)',
                                  padding: '1px 5px',
                                  borderRadius: 4,
                                  fontWeight: 700,
                                }}
                              >
                                You (Admin)
                              </span>
                            )}
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-subtle, #888)' }}>
                            {user.role ? user.role.replace('_', ' ').toUpperCase() : 'MEMBER'} • @{user.username}
                          </div>
                        </div>
                      </div>

                      {/* Checkbox indicator */}
                      <div
                        style={{
                          width: 18,
                          height: 18,
                          borderRadius: 4,
                          border: isSelected
                            ? '1.5px solid var(--primary, #7b68ee)'
                            : '1.5px solid rgba(255, 255, 255, 0.3)',
                          background: isSelected ? 'var(--primary, #7b68ee)' : 'transparent',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          color: '#fff',
                          flexShrink: 0,
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {isSelected && <Check size={12} strokeWidth={3} />}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
            <p style={{ margin: '5px 0 0', fontSize: 11, color: 'var(--text-subtle, #777)' }}>
              Selected members will have access to messages and files in this channel.
            </p>
          </div>

          {/* Action Buttons */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 10,
              marginTop: 4,
              paddingTop: 14,
              borderTop: '1px solid var(--border-glass, rgba(255, 255, 255, 0.08))',
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              style={{
                padding: '9px 16px',
                borderRadius: 8,
                background: 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.12)',
                color: '#fff',
                fontSize: 13,
                fontWeight: 600,
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !channelName.trim() || selectedUserIds.length === 0}
              style={{
                padding: '9px 18px',
                borderRadius: 8,
                background: 'var(--primary-gradient, linear-gradient(135deg, #7b68ee, #6352cf))',
                border: 'none',
                color: '#fff',
                fontSize: 13,
                fontWeight: 600,
                cursor: isSubmitting || !channelName.trim() || selectedUserIds.length === 0 ? 'not-allowed' : 'pointer',
                opacity: isSubmitting || !channelName.trim() || selectedUserIds.length === 0 ? 0.6 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: '0 4px 12px rgba(123, 104, 238, 0.3)',
              }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={14} className="spin-animate" /> Creating...
                </>
              ) : (
                `Create Channel (${selectedUserIds.length})`
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
