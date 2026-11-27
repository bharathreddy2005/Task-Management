import React, { useState, useEffect } from 'react';
import {
  Bell,
  AtSign,
  MessageCircle,
  CheckCircle2,
  CheckSquare,
  Phone,
  AlertTriangle,
  Info,
  Trash2,
  X,
  Inbox,
  CheckCheck,
  Bot,
  Sparkles,
  ArrowRight,
  Clock,
  Calendar,
  MessageSquare,
} from 'lucide-react';
import { useNotifications } from '../context/NotificationContext';
import { useTasks } from '../context/TaskContext';
import { useAuth } from '../context/AuthContext';
import { DeclineTaskModal } from '../components/common/DeclineTaskModal';
import type { ActiveTab } from '../components/layout/AppShell';
import type { Task } from '../types';
import { AiReviewPanel } from '../components/common/AiReviewPanel';
import { apiService } from '../services/api';

interface ActivityPageProps {
  setActiveTab?: (tab: ActiveTab) => void;
}

type HubTab = 'feed' | 'actions' | 'ai';
type ActivityFilter = 'all' | 'unread' | 'mentions' | 'tasks';

export const ActivityPage: React.FC<ActivityPageProps> = ({ setActiveTab }) => {
  const { notifications, unreadCount, markAsRead, markAllRead, clearAll, deleteNotification } =
    useNotifications();
  const { tasks, acceptTask } = useTasks();
  const { currentUser } = useAuth();

  const [mainTab, setMainTab] = useState<HubTab>('feed');
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [confirmClear, setConfirmClear] = useState(false);
  const [decliningTask, setDecliningTask] = useState<Task | null>(null);
  const [isAcceptingId, setIsAcceptingId] = useState<number | null>(null);
  const [pendingAiCount, setPendingAiCount] = useState<number>(0);

  const isAdminOrLead = ['admin', 'team_lead'].includes(currentUser?.role || '');

  // Load AI review badge count for admins/leads
  useEffect(() => {
    if (!isAdminOrLead) return;
    apiService
      .getAiAnalyses()
      .then((records) => {
        const count = (records || []).filter((r: any) => r.needs_review && !r.reviewed_at).length;
        setPendingAiCount(count);
      })
      .catch(() => {});
  }, [isAdminOrLead]);

  // Tasks requiring the current user's acceptance
  const pendingActionTasks = tasks.filter(
    (t) => t.acceptance_status === 'pending' && t.assignee_id === currentUser?.id
  );

  const handleAccept = async (e: React.MouseEvent, task: Task) => {
    e.stopPropagation();
    setIsAcceptingId(task.id);
    try {
      await acceptTask(task.id);
    } catch (err) {
      console.error('Failed to accept task:', err);
    } finally {
      setIsAcceptingId(null);
    }
  };

  const handleItemClick = (item: (typeof notifications)[0]) => {
    markAsRead(item.id);
    if (!setActiveTab) return;
    if (item.type === 'task') {
      setActiveTab('tasks');
    } else if (item.type === 'chat' || item.type === 'mention' || item.type === 'call') {
      setActiveTab('chat');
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

  const getIconMeta = (type: string) => {
    switch (type) {
      case 'task':
        return { Icon: CheckSquare, color: '#10b981', label: 'Task' };
      case 'mention':
        return { Icon: AtSign, color: '#7c3aed', label: 'Mention' };
      case 'chat':
        return { Icon: MessageCircle, color: '#8b5cf6', label: 'Message' };
      case 'call':
        return { Icon: Phone, color: '#06b6d4', label: 'Call' };
      case 'warning':
        return { Icon: AlertTriangle, color: '#f59e0b', label: 'Alert' };
      default:
        return { Icon: Info, color: '#0284c7', label: 'Notice' };
    }
  };

  const taskCount = notifications.filter((a) => a.type === 'task').length;
  const mentionCount = notifications.filter((a) => a.type === 'mention').length;

  const filtered = notifications.filter((a) => {
    if (filter === 'unread') return !a.read;
    if (filter === 'mentions') return a.type === 'mention';
    if (filter === 'tasks') return a.type === 'task';
    return true;
  });

  // Group notifications by day for scan-friendly reading
  const groupNotificationsByDate = (items: typeof notifications) => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const yesterdayStart = todayStart - 86400000;

    const result = {
      today: [] as typeof notifications,
      yesterday: [] as typeof notifications,
      earlier: [] as typeof notifications,
    };

    items.forEach((item) => {
      try {
        const time = new Date(item.timestamp).getTime();
        if (isNaN(time) || time >= todayStart) {
          result.today.push(item);
        } else if (time >= yesterdayStart) {
          result.yesterday.push(item);
        } else {
          result.earlier.push(item);
        }
      } catch {
        result.today.push(item);
      }
    });

    return result;
  };

  const grouped = groupNotificationsByDate(filtered);

  return (
    <div className="activity-hub">
      {/* Top Header with Segmented Navigation Tabs */}
      <header className="activity-hub-header">
        <div className="activity-hub-title-group">
          <div className="notif-title-row">
            <div className="notif-title-icon-box">
              <Bell size={18} />
            </div>
            <h2 className="activity-hub-title">Activity Hub</h2>
            {unreadCount > 0 && <span className="notif-badge-pill">{unreadCount} unread</span>}
          </div>
          <p className="activity-hub-subtitle">
            Centralized stream for team updates, task assignments, and autonomous assistant reviews.
          </p>
        </div>

        {/* Main Segmented Switcher */}
        <nav className="activity-nav-tabs" aria-label="Activity views">
          <button
            type="button"
            className={`activity-nav-tab ${mainTab === 'feed' ? 'active' : ''}`}
            onClick={() => setMainTab('feed')}
          >
            <Bell size={15} />
            <span>Activity Feed</span>
            {unreadCount > 0 && (
              <span className="activity-tab-pill">{unreadCount}</span>
            )}
          </button>

          <button
            type="button"
            className={`activity-nav-tab ${mainTab === 'actions' ? 'active' : ''}`}
            onClick={() => setMainTab('actions')}
          >
            <CheckSquare size={15} />
            <span>Action Required</span>
            {pendingActionTasks.length > 0 && (
              <span className="activity-tab-pill urgent">{pendingActionTasks.length}</span>
            )}
          </button>

          {isAdminOrLead && (
            <button
              type="button"
              className={`activity-nav-tab ${mainTab === 'ai' ? 'active' : ''}`}
              onClick={() => setMainTab('ai')}
            >
              <Bot size={15} />
              <span>AI Autopilot</span>
              {pendingAiCount > 0 && (
                <span className="activity-tab-pill warning">{pendingAiCount}</span>
              )}
            </button>
          )}
        </nav>
      </header>

      {/* ── TAB 1: ACTIVITY FEED ── */}
      {mainTab === 'feed' && (
        <>
          {/* Smart Attention Banner: AI reviews pending */}
          {isAdminOrLead && pendingAiCount > 0 && (
            <div className="activity-banner activity-banner-ai">
              <div className="activity-banner-left">
                <div className="activity-banner-icon">
                  <Sparkles size={18} />
                </div>
                <div className="activity-banner-text">
                  <span className="activity-banner-title">
                    {pendingAiCount} employee reply{pendingAiCount > 1 ? 's' : ''} flagged by AI Autopilot
                  </span>
                  <span className="activity-banner-desc">
                    Low-confidence or unclear messages need managerial review.
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="activity-banner-btn"
                onClick={() => setMainTab('ai')}
              >
                <span>Review Queue</span>
                <ArrowRight size={13} />
              </button>
            </div>
          )}

          {/* Smart Attention Banner: Tasks awaiting user response */}
          {pendingActionTasks.length > 0 && (
            <div className="activity-banner activity-banner-action">
              <div className="activity-banner-left">
                <div className="activity-banner-icon">
                  <CheckCircle2 size={18} />
                </div>
                <div className="activity-banner-text">
                  <span className="activity-banner-title">
                    You have {pendingActionTasks.length} task assignment{pendingActionTasks.length > 1 ? 's' : ''} awaiting confirmation
                  </span>
                  <span className="activity-banner-desc">
                    Accept or decline tasks assigned to you so your team can proceed.
                  </span>
                </div>
              </div>
              <button
                type="button"
                className="activity-banner-btn"
                onClick={() => setMainTab('actions')}
              >
                <span>View Tasks</span>
                <ArrowRight size={13} />
              </button>
            </div>
          )}

          {/* Sub-Header: Filters & Bulk Actions */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              marginTop: 4,
            }}
          >
            {/* Filter Pills */}
            <div className="notif-filter-bar" role="tablist">
              <button
                type="button"
                className={`notif-filter-chip ${filter === 'all' ? 'active' : ''}`}
                onClick={() => setFilter('all')}
              >
                All Activity
                <span className="notif-filter-chip-count">{notifications.length}</span>
              </button>

              <button
                type="button"
                className={`notif-filter-chip ${filter === 'unread' ? 'active' : ''}`}
                onClick={() => setFilter('unread')}
              >
                Unread
                {unreadCount > 0 && (
                  <span className="notif-filter-chip-count badge-unread">{unreadCount}</span>
                )}
              </button>

              {taskCount > 0 && (
                <button
                  type="button"
                  className={`notif-filter-chip ${filter === 'tasks' ? 'active' : ''}`}
                  onClick={() => setFilter('tasks')}
                >
                  Tasks
                  <span className="notif-filter-chip-count">{taskCount}</span>
                </button>
              )}

              {mentionCount > 0 && (
                <button
                  type="button"
                  className={`notif-filter-chip ${filter === 'mentions' ? 'active' : ''}`}
                  onClick={() => setFilter('mentions')}
                >
                  @Mentions
                  <span className="notif-filter-chip-count">{mentionCount}</span>
                </button>
              )}
            </div>

            {/* Actions: Mark read / Clear */}
            <div className="notif-header-actions">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="notif-btn notif-btn-ghost"
                  title="Mark all notifications as read"
                >
                  <CheckCheck size={14} />
                  <span>Mark All Read</span>
                </button>
              )}

              {confirmClear ? (
                <div className="notif-confirm-card">
                  <span className="notif-confirm-text">Clear feed?</span>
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
                  title={notifications.length === 0 ? 'No activity to clear' : 'Clear activity history'}
                >
                  <Trash2 size={13} />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </div>

          {/* Time-Grouped Notification List */}
          {filtered.length === 0 ? (
            <div className="notif-empty-state">
              <div className="notif-empty-icon-box">
                <Inbox size={28} strokeWidth={1.75} />
              </div>
              <h3 className="notif-empty-title">
                {filter === 'all' ? 'No activity yet' : `No ${filter} items found`}
              </h3>
              <p className="notif-empty-subtitle">
                {filter === 'all'
                  ? "When tasks are assigned, messages arrive, or calls start, you'll see them here instantly."
                  : 'Try selecting a different filter above.'}
              </p>
              {filter !== 'all' && (
                <button
                  type="button"
                  className="notif-btn notif-btn-ghost"
                  style={{ marginTop: 8 }}
                  onClick={() => setFilter('all')}
                >
                  View all activity
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              {/* Today */}
              {grouped.today.length > 0 && (
                <section className="activity-time-group">
                  <div className="activity-time-group-label">Today</div>
                  <div className="notif-list">
                    {grouped.today.map((item) => renderNotificationItem(item))}
                  </div>
                </section>
              )}

              {/* Yesterday */}
              {grouped.yesterday.length > 0 && (
                <section className="activity-time-group">
                  <div className="activity-time-group-label">Yesterday</div>
                  <div className="notif-list">
                    {grouped.yesterday.map((item) => renderNotificationItem(item))}
                  </div>
                </section>
              )}

              {/* Earlier */}
              {grouped.earlier.length > 0 && (
                <section className="activity-time-group">
                  <div className="activity-time-group-label">Earlier</div>
                  <div className="notif-list">
                    {grouped.earlier.map((item) => renderNotificationItem(item))}
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}

      {/* ── TAB 2: ACTION REQUIRED (TASK CONFIRMATIONS) ── */}
      {mainTab === 'actions' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
                Tasks Awaiting Your Acceptance
              </h3>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '3px 0 0' }}>
                Review assignments created by your team and confirm whether you can commit to them.
              </p>
            </div>
            <span className="notif-badge-pill">
              {pendingActionTasks.length} pending
            </span>
          </div>

          {pendingActionTasks.length === 0 ? (
            <div className="notif-empty-state">
              <div
                className="notif-empty-icon-box"
                style={{ background: 'rgba(5, 150, 105, 0.1)', color: '#059669' }}
              >
                <CheckCircle2 size={32} />
              </div>
              <h3 className="notif-empty-title">All caught up!</h3>
              <p className="notif-empty-subtitle">
                You have no task assignments waiting for your acceptance. Any new tasks assigned to you will appear here.
              </p>
            </div>
          ) : (
            <div className="action-tasks-grid">
              {pendingActionTasks.map((task) => (
                <div key={task.id} className="action-task-card">
                  <div className="action-task-top">
                    <div>
                      <span className="ai-task-tag" style={{ marginBottom: 6, display: 'inline-block' }}>
                        Task #{task.id}
                      </span>
                      <h4 className="action-task-title">{task.title}</h4>
                    </div>
                    <span
                      className={`badge badge-${task.priority.toLowerCase()}`}
                      style={{ fontSize: 11 }}
                    >
                      {task.priority}
                    </span>
                  </div>

                  {task.description && (
                    <p className="action-task-desc">{task.description}</p>
                  )}

                  <div className="action-task-meta">
                    {task.creator && (
                      <span>
                        Assigned by: <strong>{task.creator.full_name || task.creator.username}</strong>
                      </span>
                    )}
                    {task.due_date && (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Clock size={12} />
                        Due {new Date(task.due_date).toLocaleDateString()}
                      </span>
                    )}
                  </div>

                  <div className="action-task-footer">
                    <button
                      type="button"
                      className="notif-btn notif-btn-ghost"
                      style={{ fontSize: 12, padding: '5px 12px' }}
                      onClick={() => {
                        if (setActiveTab) setActiveTab('chat');
                      }}
                    >
                      <MessageSquare size={13} />
                      <span>Discussion</span>
                    </button>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <button
                        type="button"
                        className="activity-task-btn-decline"
                        onClick={() => setDecliningTask(task)}
                      >
                        <X size={13} />
                        <span>Decline</span>
                      </button>

                      <button
                        type="button"
                        disabled={isAcceptingId === task.id}
                        onClick={(e) => handleAccept(e, task)}
                        className="activity-task-btn-accept"
                      >
                        <CheckCircle2 size={13} />
                        <span>{isAcceptingId === task.id ? 'Accepting...' : 'Accept Task'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* ── TAB 3: AI AUTOPILOT & REVIEW (FOR ADMINS / LEADS) ── */}
      {mainTab === 'ai' && isAdminOrLead && (
        <AiReviewPanel openChat={() => setActiveTab?.('chat')} />
      )}

      {/* Decline Task Modal Dialog */}
      {decliningTask && (
        <DeclineTaskModal task={decliningTask} onClose={() => setDecliningTask(null)} />
      )}
    </div>
  );

  function renderNotificationItem(item: (typeof notifications)[0]) {
    const { Icon, color, label } = getIconMeta(item.type);
    const relativeTime = formatRelativeTime(item.timestamp);
    const fullTime = formatFullDate(item.timestamp);
    const linkedTask = item.task_id ? tasks.find((t) => t.id === item.task_id) : null;
    const isAssignedPending =
      linkedTask &&
      linkedTask.acceptance_status === 'pending' &&
      currentUser?.id === linkedTask.assignee_id;

    return (
      <div
        key={item.id}
        className={`notif-card ${item.read ? 'is-read' : 'is-unread'}`}
        style={{ '--card-accent': color } as React.CSSProperties}
        onClick={() => handleItemClick(item)}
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
              <span className="notif-card-title">{item.title}</span>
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
              {!item.read && <span className="notif-unread-dot" title="Unread activity" />}
              <span className="notif-time" title={fullTime}>
                {relativeTime}
              </span>
            </div>
          </div>

          <p className="notif-card-message">{item.message}</p>

          {/* Quick inline acceptance prompt if task is pending */}
          {linkedTask && (
            <div onClick={(e) => e.stopPropagation()}>
              {isAssignedPending && (
                <div className="activity-task-callout">
                  <div className="activity-task-callout-header">
                    <CheckSquare size={14} color="#059669" />
                    <span>Action Required: Task assignment awaiting your response</span>
                  </div>
                  <div className="activity-task-actions">
                    <button
                      type="button"
                      disabled={isAcceptingId === linkedTask.id}
                      onClick={(e) => handleAccept(e, linkedTask)}
                      className="activity-task-btn-accept"
                    >
                      <CheckCircle2 size={13} />
                      <span>{isAcceptingId === linkedTask.id ? 'Accepting...' : 'Accept Task'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDecliningTask(linkedTask);
                      }}
                      className="activity-task-btn-decline"
                    >
                      <X size={13} />
                      <span>Decline</span>
                    </button>
                  </div>
                </div>
              )}

              {linkedTask.acceptance_status === 'rejected' && (
                <div className="activity-task-status-rejected">
                  Declined: "{linkedTask.rejection_reason}"
                </div>
              )}

              {linkedTask.acceptance_status === 'accepted' && (
                <div className="activity-task-status-accepted">
                  <CheckCircle2 size={12} /> Accepted
                </div>
              )}
            </div>
          )}
        </div>

        <div className="notif-quick-actions" onClick={(e) => e.stopPropagation()}>
          {!item.read && (
            <button
              type="button"
              className="notif-quick-btn mark-read"
              title="Mark as read"
              onClick={() => markAsRead(item.id)}
            >
              <CheckCheck size={14} />
            </button>
          )}
          <button
            type="button"
            className="notif-quick-btn delete-notif"
            title="Delete activity"
            onClick={() => deleteNotification(item.id)}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>
    );
  }
};
