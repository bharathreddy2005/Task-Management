import React, { useState, useEffect } from 'react';
import { X, Hash, ShieldCheck, Loader2, Users, Check, Search, Edit3 } from 'lucide-react';
import { useChat } from '../../context/ChatContext';
import { useNotifications } from '../../context/NotificationContext';
import { useAuth } from '../../context/AuthContext';
import type { ChatRoom } from '../../types';

const AV_COLORS = ['#7b68ee', '#3ec9c9', '#3db77f', '#f0a732', '#e05f5f', '#4a9eff'];

function getInitials(name: string) {
  return name.split(/[\s_]+/).map(p => p[0]).join('').toUpperCase().slice(0, 2);
}

interface EditChannelModalProps {
  isOpen: boolean;
  onClose: () => void;
  channel: ChatRoom | null;
  onSuccess?: (updated: ChatRoom) => void;
}

export const EditChannelModal: React.FC<EditChannelModalProps> = ({
  isOpen,
  onClose,
  channel,
  onSuccess,
}) => {
  const { updateChannel } = useChat();
  const { addNotification } = useNotifications();
  const { users, currentUser } = useAuth();

  const [channelName, setChannelName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Populate channel fields when opened
  useEffect(() => {
    if (isOpen && channel) {
      setChannelName(channel.name || '');
      setDescription(channel.description || '');
      // Existing members
      const existingIds = (channel.members || []).map(m => m.id);
      setSelectedUserIds(existingIds.length > 0 ? existingIds : users.map(u => u.id));
      setMemberSearch('');
      setError(null);
    }
  }, [isOpen, channel, users]);

  if (!isOpen || !channel) return null;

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
    // Keep creator selected
    if (channel.created_by_id && userId === channel.created_by_id) return;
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

    const finalMemberIds = Array.from(new Set([...selectedUserIds, currentUser?.id].filter(Boolean))) as number[];
    if (finalMemberIds.length === 0) {
      setError('Please select at least one member for the channel.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const updated = await updateChannel(channel.id, {
        name: cleanName,
        description: description.trim(),
        memberIds: finalMemberIds,
      });

      addNotification({
        title: 'Channel Updated',
        message: `#${updated.name} settings and members have been saved.`,
        type: 'task',
      });

      if (onSuccess) {
        onSuccess(updated);
      }
      onClose();
    } catch (err: any) {
      console.error('Error updating channel:', err);
      const msg = err.message || 'Failed to update channel. Please check your permissions.';
      setError(msg);
      addNotification({
        title: 'Error Updating Channel',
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
          maxWidth: 520,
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
                width: 36,
                height: 36,
                borderRadius: 9,
                background: 'rgba(123, 104, 238, 0.15)',
                border: '1px solid rgba(123, 104, 238, 0.3)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--primary, #7b68ee)',
              }}
            >
              <Edit3 size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-main, #ffffff)' }}>
                Edit Channel
              </h3>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--text-subtle, #a0a0a0)', marginTop: 2 }}>
                Update name, topic, and team member permissions
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSubmitting}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted, #888)',
              cursor: isSubmitting ? 'not-allowed' : 'pointer',
              padding: 6,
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
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            overflowY: 'hidden',
          }}
        >
          <div
            style={{
              padding: '20px',
              overflowY: 'auto',
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            {error && (
              <div
                style={{
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  color: '#f87171',
                  borderRadius: 8,
                  padding: '10px 14px',
                  fontSize: 13,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <span>{error}</span>
              </div>
            )}

            {/* Channel Name */}
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-muted, #ccc)',
                  marginBottom: 6,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                Channel Name <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  background: 'var(--bg-input, #1c1c1c)',
                  border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.12))',
                  borderRadius: 8,
                  padding: '0 12px',
                  transition: 'border-color 0.15s ease',
                }}
              >
                <Hash size={16} color="var(--primary, #7b68ee)" style={{ flexShrink: 0, marginRight: 8 }} />
                <input
                  type="text"
                  value={channelName}
                  onChange={handleNameChange}
                  placeholder="e.g. general-engineering"
                  required
                  style={{
                    flex: 1,
                    background: 'transparent',
                    border: 'none',
                    color: '#fff',
                    padding: '10px 0',
                    fontSize: 14,
                    outline: 'none',
                  }}
                />
              </div>
            </div>

            {/* Channel Description */}
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-muted, #ccc)',
                  marginBottom: 6,
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                }}
              >
                Description / Topic <span style={{ color: 'var(--text-subtle)', fontWeight: 400 }}>(Optional)</span>
              </label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What is this channel about?"
                rows={2}
                style={{
                  width: '100%',
                  background: 'var(--bg-input, #1c1c1c)',
                  border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.12))',
                  borderRadius: 8,
                  color: '#fff',
                  padding: '10px 12px',
                  fontSize: 13,
                  outline: 'none',
                  resize: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            {/* Member Selection */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label
                  style={{
                    fontSize: 12,
                    fontWeight: 600,
                    color: 'var(--text-muted, #ccc)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Users size={14} /> Channel Members ({selectedUserIds.length}/{users.length})
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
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
                  <span style={{ color: 'rgba(255,255,255,0.2)' }}>•</span>
                  <button
                    type="button"
                    onClick={handleClearOthers}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-subtle, #888)',
                      fontSize: 11,
                      fontWeight: 500,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                  >
                    Clear Non-Self
                  </button>
                </div>
              </div>

              {/* Member Search */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  background: 'var(--bg-input, #1c1c1c)',
                  border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.12))',
                  borderRadius: 8,
                  padding: '0 10px',
                }}
              >
                <Search size={14} color="var(--text-subtle, #888)" style={{ marginRight: 6 }} />
                <input
                  type="text"
                  placeholder="Filter team members..."
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  style={{
                    flex: 1,
                    background: 'transparent',
                    border: 'none',
                    color: '#fff',
                    padding: '8px 0',
                    fontSize: 12,
                    outline: 'none',
                  }}
                />
                {memberSearch && (
                  <button
                    type="button"
                    onClick={() => setMemberSearch('')}
                    style={{ background: 'none', border: 'none', color: '#888', cursor: 'pointer', padding: 2 }}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>

              {/* Members Checklist */}
              <div
                style={{
                  maxHeight: 180,
                  overflowY: 'auto',
                  border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.08))',
                  borderRadius: 8,
                  background: 'rgba(0, 0, 0, 0.15)',
                  padding: 4,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                {filteredUsers.length === 0 ? (
                  <div style={{ padding: '12px', textAlign: 'center', color: 'var(--text-subtle)', fontSize: 12 }}>
                    No members found matching "{memberSearch}"
                  </div>
                ) : (
                  filteredUsers.map(user => {
                    const isSelected = selectedUserIds.includes(user.id);
                    const isCreator = channel.created_by_id === user.id;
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
                          cursor: isCreator ? 'default' : 'pointer',
                          background: isSelected ? 'rgba(123, 104, 238, 0.1)' : 'transparent',
                          transition: 'background 0.12s ease',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                          <div
                            style={{
                              width: 26,
                              height: 26,
                              borderRadius: '50%',
                              background: color,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: 10,
                              fontWeight: 700,
                              color: '#fff',
                              flexShrink: 0,
                            }}
                          >
                            {initials}
                          </div>
                          <div>
                            <div style={{ fontSize: 13, fontWeight: 500, color: '#fff', display: 'flex', alignItems: 'center', gap: 6 }}>
                              {user.full_name || user.username}
                              {isCreator && (
                                <span style={{ fontSize: 10, color: 'var(--primary)', background: 'rgba(123,104,238,0.2)', padding: '1px 5px', borderRadius: 4 }}>
                                  Creator
                                </span>
                              )}
                              {user.role === 'admin' && (
                                <span title="Administrator" style={{ display: 'inline-flex', alignItems: 'center' }}>
                                  <ShieldCheck size={12} color="#3ec9c9" />
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 11, color: 'var(--text-subtle, #888)' }}>
                              @{user.username} {user.role ? `• ${user.role}` : ''}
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
                              : '1.5px solid rgba(255, 255, 255, 0.25)',
                            background: isSelected ? 'var(--primary, #7b68ee)' : 'transparent',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            color: '#fff',
                            flexShrink: 0,
                          }}
                        >
                          {isSelected && <Check size={12} strokeWidth={3} />}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div
            style={{
              padding: '14px 20px',
              borderTop: '1px solid var(--border-glass, rgba(255, 255, 255, 0.1))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              gap: 10,
              background: 'rgba(255, 255, 255, 0.02)',
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              style={{
                padding: '8px 16px',
                borderRadius: 8,
                background: 'transparent',
                border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.15))',
                color: 'var(--text-muted, #ccc)',
                fontSize: 13,
                fontWeight: 500,
                cursor: isSubmitting ? 'not-allowed' : 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !channelName.trim()}
              style={{
                padding: '8px 18px',
                borderRadius: 8,
                background: 'var(--primary, #7b68ee)',
                border: 'none',
                color: '#fff',
                fontSize: 13,
                fontWeight: 600,
                cursor: isSubmitting || !channelName.trim() ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: '0 4px 14px rgba(123, 104, 238, 0.35)',
                opacity: isSubmitting || !channelName.trim() ? 0.6 : 1,
              }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Saving Changes...</span>
                </>
              ) : (
                <>
                  <Check size={15} />
                  <span>Save Changes</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
