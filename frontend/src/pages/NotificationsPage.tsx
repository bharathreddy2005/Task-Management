import React, { useState } from 'react';
import {
  Bell,
  CheckCheck,
  Info,
  AlertTriangle,
  CheckSquare,
  MessageSquare,
  Trash2,
  BellOff,
  Phone,
  Inbox,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import type { ActiveTab } from '../components/layout/AppShell';

interface NotificationsPageProps {
  setActiveTab?: (tab: ActiveTab) => void;
}

type FilterType = 'all' | 'unread' | 'task' | 'chat';

export const NotificationsPage: React.FC<NotificationsPageProps> = ({ setActiveTab }) => {
  const { notifications, markAsRead, markAllRead, clearAll, deleteNotification } = useNotifications();
  const [confirmClear, setConfirmClear] = useState(false);
  const [filter, setFilter] = useState<FilterType>('all');

  const getNotificationMeta = (type: string) => {
    switch (type) {
      case 'task':
        return { Icon: CheckSquare, color: '#10b981', label: 'Task' };
      case 'mention':
        return { Icon: MessageSquare, color: '#00a884', label: 'Mention' };
      case 'chat':
        return { Icon: MessageSquare, color: '#8b5cf6', label: 'Message' };
      case 'call':
        return { Icon: Phone, color: '#06b6d4', label: 'Call' };
      case 'warning':
        return { Icon: AlertTriangle, color: '#f59e0b', label: 'Alert' };
      default:
        return { Icon: Info, color: '#0284c7', label: 'Notice' };
    }
  };

  const formatRelativeTime = (iso: string): string => {
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return 'Recently';
      const now = new Date();
      const diffSec = Math.floor((now.getTime() - d.getTime()) / 1000);
      if (diffSec < 45) return 'Just now';
      const diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return `${diffMin}m ago`;
      const diffHour = Math.floor(diffMin / 60);
      if (diffHour < 24) return `${diffHour}h ago`;
      const diffDay = Math.floor(diffHour / 24);
      if (diffDay < 7) return `${diffDay}d ago`;
      return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    } catch {
      return 'Recently';
    }
  };

  const formatFullDate = (iso: string): string => {
    try {
      const d = new Date(iso);
      return isNaN(d.getTime())
        ? ''
        : d.toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          });
    } catch {
      return '';
    }
  };

  const handleNotificationClick = (notifId: number, type: string) => {
    markAsRead(notifId);
    if (!setActiveTab) return;
    if (type === 'task' || type === 'warning') {
      setActiveTab('tasks');
    } else if (type === 'mention' || type === 'chat' || type === 'call') {
      setActiveTab('chat');
    }
  };

  const unread = notifications.filter((n) => !n.read).length;
  const taskCount = notifications.filter((n) => n.type === 'task').length;
  const chatCount = notifications.filter((n) => n.type === 'chat' || n.type === 'mention' || n.type === 'call').length;

  const filteredNotifications = notifications.filter((n) => {
    if (filter === 'unread') return !n.read;
    if (filter === 'task') return n.type === 'task';
    if (filter === 'chat') return n.type === 'chat' || n.type === 'mention' || n.type === 'call';
    return true;
  });

  return (
    <div className="notif-container">
      {/* Header */}
      <header className="notif-header">
        <div className="notif-header-info">
          <div className="notif-title-row">
            <div className="notif-title-icon-box">
              <Bell size={18} />
            </div>
            <h2 className="notif-page-title">Notifications</h2>
            {unread > 0 && <span className="notif-badge-pill">{unread} new</span>}
          </div>
          <p className="notif-header-subtitle">
            {unread > 0 ? (
              <span>
                You have <strong>{unread}</strong> unread notification{unread > 1 ? 's' : ''}
              </span>
            ) : (
              <span>You're all caught up</span>
            )}
            <span className="notif-dot-sep">·</span>
            <span>{notifications.length} total</span>
          </p>
        </div>

        <div className="notif-header-actions">
          {unread > 0 && (
            <button
              type="button"
              className="notif-btn notif-btn-ghost"
              onClick={markAllRead}
              title="Mark all notifications as read"
            >
              <CheckCheck size={14} />
              <span>Mark All Read</span>
            </button>
          )}

          {confirmClear ? (
            <div className="notif-confirm-card">
              <span className="notif-confirm-text">Clear all?</span>
              <button
                type="button"
                className="notif-confirm-yes"
                onClick={() => {
                  clearAll();
                  setConfirmClear(false);
                }}
              >
                Yes
              </button>
              <button
                type="button"
                className="notif-confirm-cancel"
                onClick={() => setConfirmClear(false)}
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="notif-btn notif-btn-danger-ghost"
              onClick={() => notifications.length > 0 && setConfirmClear(true)}
              disabled={notifications.length === 0}
              title={notifications.length === 0 ? 'No notifications to clear' : 'Clear all notifications'}
            >
              <Trash2 size={13} />
              <span>Clear All</span>
            </button>
          )}
        </div>
      </header>

      {/* Filter Tabs */}
      {notifications.length > 0 && (
        <div className="notif-filter-bar" role="tablist" aria-label="Notification filters">
          <button
            type="button"
            className={`notif-filter-chip ${filter === 'all' ? 'active' : ''}`}
            onClick={() => setFilter('all')}
          >
            All
            <span className="notif-filter-chip-count">{notifications.length}</span>
          </button>

          <button
            type="button"
            className={`notif-filter-chip ${filter === 'unread' ? 'active' : ''}`}
            onClick={() => setFilter('unread')}
          >
            Unread
            {unread > 0 && <span className="notif-filter-chip-count badge-unread">{unread}</span>}
          </button>

          {taskCount > 0 && (
            <button
              type="button"
              className={`notif-filter-chip ${filter === 'task' ? 'active' : ''}`}
              onClick={() => setFilter('task')}
            >
              Tasks
              <span className="notif-filter-chip-count">{taskCount}</span>
            </button>
          )}

          {chatCount > 0 && (
            <button
              type="button"
              className={`notif-filter-chip ${filter === 'chat' ? 'active' : ''}`}
              onClick={() => setFilter('chat')}
            >
              Messages & Mentions
              <span className="notif-filter-chip-count">{chatCount}</span>
            </button>
          )}
        </div>
      )}

      {/* Notifications List or Empty State */}
      {notifications.length === 0 ? (
        <div className="notif-empty-state">
          <div className="notif-empty-icon-box">
            <BellOff size={28} strokeWidth={1.75} />
          </div>
          <h3 className="notif-empty-title">All clear!</h3>
          <p className="notif-empty-subtitle">
            You don't have any notifications right now. New activity, mentions, and task updates will appear here.
          </p>
        </div>
      ) : filteredNotifications.length === 0 ? (
        <div className="notif-empty-state">
          <div className="notif-empty-icon-box">
            <Inbox size={28} strokeWidth={1.75} />
          </div>
          <h3 className="notif-empty-title">No notifications found</h3>
          <p className="notif-empty-subtitle">
            There are no {filter} notifications in your inbox.
          </p>
          <button
            type="button"
            className="notif-btn notif-btn-ghost"
            style={{ marginTop: 8 }}
            onClick={() => setFilter('all')}
          >
            View all notifications
          </button>
        </div>
      ) : (
        <div className="notif-list">
          {filteredNotifications.map((notif) => {
            const { Icon, color, label } = getNotificationMeta(notif.type);
            const relativeTime = formatRelativeTime(notif.timestamp);
            const fullTime = formatFullDate(notif.timestamp);

            return (
              <div
                key={notif.id}
                className={`notif-card ${notif.read ? 'is-read' : 'is-unread'}`}
                style={{ '--card-accent': color } as React.CSSProperties}
                onClick={() => handleNotificationClick(notif.id, notif.type)}
              >
                <div
                  className="notif-icon-box"
                  style={{
                    background: `${color}14`,
                    color,
                    border: `1px solid ${color}2a`,
                  }}
                >
                  <Icon size={18} />
                </div>

                <div className="notif-body">
                  <div className="notif-body-top">
                    <div className="notif-title-group">
                      <span className="notif-card-title">{notif.title}</span>
                      <span
                        className="notif-tag"
                        style={{
                          background: `${color}14`,
                          color,
                        }}
                      >
                        {label}
                      </span>
                    </div>

                    <div className="notif-meta">
                      {!notif.read && <span className="notif-unread-dot" title="Unread notification" />}
                      <span className="notif-time" title={fullTime}>
                        {relativeTime}
                      </span>
                    </div>
                  </div>

                  <p className="notif-card-message">{notif.message}</p>
                </div>

                <div className="notif-quick-actions" onClick={(e) => e.stopPropagation()}>
                  {!notif.read && (
                    <button
                      type="button"
                      className="notif-quick-btn mark-read"
                      title="Mark as read"
                      onClick={() => markAsRead(notif.id)}
                    >
                      <CheckCheck size={14} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="notif-quick-btn delete-notif"
                    title="Delete notification"
                    onClick={() => deleteNotification(notif.id)}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
