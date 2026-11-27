import React, { useState } from 'react';
import { X, AlertTriangle, Loader2 } from 'lucide-react';
import type { Task } from '../../types';
import { useTasks } from '../../context/TaskContext';
import { useNotifications } from '../../context/NotificationContext';

interface DeclineTaskModalProps {
  task: Task | null;
  onClose: () => void;
  onSuccess?: () => void;
}

export const DeclineTaskModal: React.FC<DeclineTaskModalProps> = ({ task, onClose, onSuccess }) => {
  const { rejectTask } = useTasks();
  const { addNotification } = useNotifications();
  const [reason, setReason] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (!task) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) return;

    setIsSubmitting(true);
    try {
      await rejectTask(task.id, reason.trim());
      addNotification({
        title: 'Task Declined',
        message: `You declined "${task.title}". The task creator was notified.`,
        type: 'task',
      });
      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      addNotification({
        title: 'Failed to decline task',
        message: err.message || 'An error occurred while declining the task.',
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
        background: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1200,
        padding: 16,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 480,
          background: '#ffffff',
          border: '1px solid var(--teams-border)',
          borderRadius: 14,
          boxShadow: '0 20px 48px rgba(15, 23, 42, 0.18)',
          overflow: 'hidden',
          animation: 'fadeIn 0.18s ease-out',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid rgba(225, 29, 72, 0.15)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#fff1f2',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 8,
                background: 'rgba(225, 29, 72, 0.15)',
                color: '#e11d48',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AlertTriangle size={18} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#111b21' }}>
                Decline Task Assignment
              </h3>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                A reason is required so the creator can reassign
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSubmitting}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--text-subtle)',
              cursor: 'pointer',
              padding: 4,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Task Details */}
        <div
          style={{
            padding: '14px 20px',
            background: '#f8fafc',
            borderBottom: '1px solid var(--teams-border)',
          }}
        >
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: 'var(--text-subtle)',
              textTransform: 'uppercase',
              letterSpacing: '0.04em',
              marginBottom: 4,
            }}
          >
            Task Information
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#111b21', marginBottom: 3 }}>
            {task.title}
          </div>
          {task.creator && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Assigned by:{' '}
              <strong style={{ color: 'var(--text-main)' }}>
                {task.creator.full_name || task.creator.username}
              </strong>
            </div>
          )}
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} style={{ padding: 20 }}>
          <div style={{ marginBottom: 18 }}>
            <label
              style={{
                display: 'block',
                fontSize: 12.5,
                fontWeight: 600,
                color: '#111b21',
                marginBottom: 8,
              }}
            >
              Reason for Declining <span style={{ color: '#e11d48' }}>*</span>
            </label>
            <textarea
              required
              rows={4}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Please explain why you cannot accept this task (e.g., workload capacity exceeded, missing prerequisites, conflicting priorities)..."
              style={{
                width: '100%',
                padding: '10px 12px',
                borderRadius: 8,
                background: '#ffffff',
                border: '1px solid var(--teams-border)',
                color: '#111b21',
                fontSize: 13,
                lineHeight: 1.5,
                outline: 'none',
                resize: 'vertical',
                boxSizing: 'border-box',
                fontFamily: 'inherit',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="notif-btn notif-btn-ghost"
              style={{ padding: '8px 16px', fontSize: 13 }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !reason.trim()}
              style={{
                padding: '8px 18px',
                fontSize: 13,
                fontWeight: 600,
                borderRadius: 9999,
                border: 'none',
                background: '#e11d48',
                color: '#fff',
                cursor: isSubmitting || !reason.trim() ? 'not-allowed' : 'pointer',
                opacity: isSubmitting || !reason.trim() ? 0.6 : 1,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: '0 2px 10px rgba(225, 29, 72, 0.3)',
              }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={15} className="spin" />
                  <span>Submitting...</span>
                </>
              ) : (
                <span>Confirm Decline</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
