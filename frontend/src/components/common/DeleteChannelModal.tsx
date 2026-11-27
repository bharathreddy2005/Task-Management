import React, { useState } from 'react';
import { X, Trash2, AlertTriangle, Loader2 } from 'lucide-react';
import { useChat } from '../../context/ChatContext';
import { useNotifications } from '../../context/NotificationContext';
import type { ChatRoom } from '../../types';

interface DeleteChannelModalProps {
  isOpen: boolean;
  onClose: () => void;
  channel: ChatRoom | null;
  onSuccess?: () => void;
}

export const DeleteChannelModal: React.FC<DeleteChannelModalProps> = ({
  isOpen,
  onClose,
  channel,
  onSuccess,
}) => {
  const { deleteChannel } = useChat();
  const { addNotification } = useNotifications();
  const [confirmText, setConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setConfirmText('');
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen || !channel) return null;

  const isConfirmed = confirmText.trim().toLowerCase() === channel.name.trim().toLowerCase();

  const handleDelete = async () => {
    if (!isConfirmed) return;
    setIsDeleting(true);
    setError(null);

    try {
      await deleteChannel(channel.id);
      addNotification({
        title: 'Channel Deleted',
        message: `#${channel.name} has been permanently deleted.`,
        type: 'task',
      });
      if (onSuccess) {
        onSuccess();
      }
      onClose();
    } catch (err: any) {
      console.error('Failed to delete channel:', err);
      const msg = err.message || 'Failed to delete channel. Please check your permissions.';
      setError(msg);
      addNotification({
        title: 'Error Deleting Channel',
        message: msg,
        type: 'warning',
      });
    } finally {
      setIsDeleting(false);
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
        if (e.target === e.currentTarget && !isDeleting) onClose();
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 440,
          background: 'var(--bg-panel, #242424)',
          border: '1px solid rgba(239, 68, 68, 0.3)',
          borderRadius: 14,
          boxShadow: '0 20px 45px rgba(0, 0, 0, 0.6), 0 0 20px rgba(239, 68, 68, 0.15)',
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
            background: 'rgba(239, 68, 68, 0.05)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 36,
                height: 36,
                borderRadius: 9,
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ef4444',
              }}
            >
              <AlertTriangle size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#fff' }}>
                Delete Channel
              </h3>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--text-subtle, #a0a0a0)', marginTop: 2 }}>
                Confirm permanent removal
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isDeleting}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-muted, #888)',
              cursor: isDeleting ? 'not-allowed' : 'pointer',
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

        {/* Content Body */}
        <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {error && (
            <div
              style={{
                background: 'rgba(239, 68, 68, 0.15)',
                border: '1px solid rgba(239, 68, 68, 0.35)',
                color: '#f87171',
                borderRadius: 8,
                padding: '10px 14px',
                fontSize: 13,
              }}
            >
              {error}
            </div>
          )}

          <p style={{ margin: 0, fontSize: 14, color: 'var(--text-main, #e5e5e5)', lineHeight: 1.5 }}>
            Are you sure you want to permanently delete <strong style={{ color: '#fff' }}>#{channel.name}</strong>?
          </p>

          <div
            style={{
              background: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              borderRadius: 8,
              padding: '12px 14px',
              fontSize: 12.5,
              color: '#fca5a5',
              lineHeight: 1.45,
            }}
          >
            ⚠️ <strong>Warning:</strong> All chat messages, files, and conversation history in this channel will be permanently removed for all members. This action cannot be undone.
          </div>

          {/* Type-to-confirm input */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: 'var(--text-muted, #ccc)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                }}
              >
                Type channel name to confirm:
              </label>
              <button
                type="button"
                onClick={() => setConfirmText(channel.name)}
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
                Autofill "{channel.name}"
              </button>
            </div>
            <input
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder={`Type "${channel.name}" to confirm`}
              disabled={isDeleting}
              autoFocus
              style={{
                width: '100%',
                background: 'var(--bg-input, #1c1c1c)',
                border: isConfirmed
                  ? '1px solid #10b981'
                  : '1px solid var(--border-glass, rgba(255, 255, 255, 0.15))',
                borderRadius: 8,
                color: '#fff',
                padding: '9px 12px',
                fontSize: 13,
                outline: 'none',
                boxSizing: 'border-box',
                transition: 'border-color 0.15s ease',
              }}
            />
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
          }}
        >
          <button
            type="button"
            onClick={onClose}
            disabled={isDeleting}
            style={{
              padding: '8px 16px',
              borderRadius: 8,
              background: 'transparent',
              border: '1px solid var(--border-glass, rgba(255, 255, 255, 0.15))',
              color: 'var(--text-muted, #ccc)',
              fontSize: 13,
              fontWeight: 500,
              cursor: isDeleting ? 'not-allowed' : 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={!isConfirmed || isDeleting}
            style={{
              padding: '8px 18px',
              borderRadius: 8,
              background: isConfirmed ? '#dc2626' : 'rgba(220, 38, 38, 0.3)',
              border: 'none',
              color: isConfirmed ? '#fff' : 'rgba(255, 255, 255, 0.5)',
              fontSize: 13,
              fontWeight: 600,
              cursor: (!isConfirmed || isDeleting) ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              boxShadow: isConfirmed ? '0 4px 14px rgba(220, 38, 38, 0.35)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            {isDeleting ? (
              <>
                <Loader2 size={15} className="animate-spin" />
                <span>Deleting...</span>
              </>
            ) : (
              <>
                <Trash2 size={15} />
                <span>Delete Channel</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
