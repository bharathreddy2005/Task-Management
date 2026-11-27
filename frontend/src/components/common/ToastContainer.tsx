import React from 'react';
import { CheckSquare, MessageSquare, Phone, AlertTriangle, Info, X, ExternalLink } from 'lucide-react';
import { useNotifications, type ToastNotification } from '../../context/NotificationContext';
import type { ActiveTab } from '../layout/AppShell';

interface ToastContainerProps {
  setActiveTab?: (tab: ActiveTab) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ setActiveTab }) => {
  const { toasts, dismissToast, markAsRead } = useNotifications();

  if (toasts.length === 0) return null;

  const getIconInfo = (type: ToastNotification['type']) => {
    switch (type) {
      case 'task':
        return { Icon: CheckSquare, color: '#10b981', bg: 'rgba(16, 185, 129, 0.18)', border: 'rgba(16, 185, 129, 0.4)' };
      case 'chat':
      case 'mention':
        return { Icon: MessageSquare, color: '#7b68ee', bg: 'rgba(123, 104, 238, 0.18)', border: 'rgba(123, 104, 238, 0.4)' };
      case 'call':
        return { Icon: Phone, color: '#06b6d4', bg: 'rgba(6, 182, 212, 0.18)', border: 'rgba(6, 182, 212, 0.4)' };
      case 'warning':
        return { Icon: AlertTriangle, color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.18)', border: 'rgba(245, 158, 11, 0.4)' };
      default:
        return { Icon: Info, color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.18)', border: 'rgba(59, 130, 246, 0.4)' };
    }
  };

  const handleToastClick = (toast: ToastNotification) => {
    markAsRead(toast.id);
    dismissToast(toast.toastId);

    if (!setActiveTab) return;
    if (toast.type === 'task') {
      setActiveTab('tasks');
    } else if (toast.type === 'chat' || toast.type === 'mention' || toast.type === 'call') {
      setActiveTab('chat');
    } else {
      setActiveTab('notifications');
    }
  };

  return (
    <div style={{
      position: 'fixed',
      top: 20,
      right: 24,
      zIndex: 99999,
      display: 'flex',
      flexDirection: 'column',
      gap: 10,
      maxWidth: 380,
      width: '100%',
      pointerEvents: 'none',
    }}>
      {toasts.map(toast => {
        const { Icon, color, bg, border } = getIconInfo(toast.type);
        return (
          <div
            key={toast.toastId}
            style={{
              pointerEvents: 'auto',
              background: 'rgba(24, 24, 28, 0.95)',
              backdropFilter: 'blur(16px)',
              WebkitBackdropFilter: 'blur(16px)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              borderLeft: `4px solid ${color}`,
              borderRadius: 12,
              padding: '12px 14px',
              boxShadow: '0 12px 36px rgba(0, 0, 0, 0.6), 0 0 0 1px rgba(255,255,255,0.05)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: 12,
              position: 'relative',
              overflow: 'hidden',
              cursor: 'pointer',
              transition: 'transform 0.15s ease, box-shadow 0.15s ease',
              animation: 'toastSlideIn 0.25s cubic-bezier(0.16, 1, 0.3, 1)',
            }}
            onClick={() => handleToastClick(toast)}
            onMouseEnter={e => {
              e.currentTarget.style.transform = 'translateY(-2px)';
              e.currentTarget.style.boxShadow = '0 16px 42px rgba(0, 0, 0, 0.7)';
            }}
            onMouseLeave={e => {
              e.currentTarget.style.transform = 'none';
              e.currentTarget.style.boxShadow = '0 12px 36px rgba(0, 0, 0, 0.6)';
            }}
          >
            {/* Type Icon */}
            <div style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              background: bg,
              border: `1px solid ${border}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color,
              flexShrink: 0,
              marginTop: 2,
            }}>
              <Icon size={16} />
            </div>

            {/* Content */}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 2 }}>
                <span style={{ fontSize: 13, fontWeight: 700, color: '#fff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {toast.title}
                </span>
                <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.4)', flexShrink: 0 }}>
                  Just now
                </span>
              </div>
              <p style={{
                margin: 0,
                fontSize: 12,
                color: 'rgba(255,255,255,0.75)',
                lineHeight: 1.35,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}>
                {toast.message}
              </p>

              {/* Action hint */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 6, fontSize: 11, color, fontWeight: 600 }}>
                <span>View</span>
                <ExternalLink size={10} />
              </div>
            </div>

            {/* Close button */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                dismissToast(toast.toastId);
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'rgba(255,255,255,0.4)',
                cursor: 'pointer',
                padding: 4,
                borderRadius: 4,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
              onMouseEnter={e => (e.currentTarget.style.color = '#fff')}
              onMouseLeave={e => (e.currentTarget.style.color = 'rgba(255,255,255,0.4)')}
            >
              <X size={14} />
            </button>
          </div>
        );
      })}

      <style>{`
        @keyframes toastSlideIn {
          from {
            opacity: 0;
            transform: translateX(40px) scale(0.95);
          }
          to {
            opacity: 1;
            transform: translateX(0) scale(1);
          }
        }
      `}</style>
    </div>
  );
};
