import React, { useState } from 'react';
import { Plus, CheckCircle2, Clock, PlayCircle, AlertTriangle, X, Trash2, Pencil } from 'lucide-react';
import { useTasks } from '../context/TaskContext';
import { useChat } from '../context/ChatContext';
import { apiService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../context/NotificationContext';
import { DeclineTaskModal } from '../components/common/DeclineTaskModal';
import { CreateTaskModal } from '../components/common/CreateTaskModal';
import type { Task, TaskStatus } from '../types';

function formatDueDate(dueDate?: string) {
  if (!dueDate) return 'No deadline';

  const date = new Date(dueDate);
  if (Number.isNaN(date.getTime())) return dueDate;

  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).format(date);
}

interface TasksPageProps {
  openCreateTaskModal: () => void;
  openChatPage: () => void;
}

export const TasksPage: React.FC<TasksPageProps> = ({ openCreateTaskModal, openChatPage }) => {
  const { tasks, filterStatus, setFilterStatus, filterSearch, updateStatus, acceptTask, deleteTask } = useTasks();
  const { currentUser, users } = useAuth();
  const { addNotification } = useNotifications();
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [decliningTask, setDecliningTask] = useState<Task | null>(null);
  const [isAcceptingId, setIsAcceptingId] = useState<number | null>(null);
  const [assigneeFilter, setAssigneeFilter] = useState<string>('ALL');
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const [taskToEdit, setTaskToEdit] = useState<Task | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  const { openTaskChat } = useChat();
  const { refreshTasks } = useTasks();
  const handleOpenChat = async (task: Task) => {
    try { await openTaskChat(task.id); openChatPage(); }
    catch (err) { addNotification({ title: 'Could not open chat', message: String(err), type: 'warning' }); }
  };
  const handleExempt = async (task: Task) => {
    try { await apiService.setTaskExempt(task.id, !task.is_exempt); await refreshTasks(); }
    catch (err) { addNotification({ title: 'Could not update reminders', message: String(err), type: 'warning' }); }
  };
  const handleUnblock = async (task: Task) => {
    try { await apiService.clearTaskBlocker(task.id); await refreshTasks(); }
    catch (err) { addNotification({ title:'Could not clear blocker',message:String(err),type:'warning' }); }
  };
  const isAdmin = currentUser?.role === 'admin';

  const handleAccept = async (task: Task) => {
    setIsAcceptingId(task.id);
    try {
      await acceptTask(task.id);
      addNotification({
        title: 'Task Accepted',
        message: `You accepted "${task.title}". The task creator was notified.`,
        type: 'task',
      });
    } catch (err: any) {
      addNotification({
        title: 'Failed to accept task',
        message: err.message || 'Could not accept task.',
        type: 'warning',
      });
    } finally {
      setIsAcceptingId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!taskToDelete) return;
    setIsDeleting(true);
    try {
      await deleteTask(taskToDelete.id);
      addNotification({
        title: 'Task Deleted',
        message: `Task "${taskToDelete.title}" has been deleted.`,
        type: 'info',
      });
      setTaskToDelete(null);
    } catch (err: any) {
      addNotification({
        title: 'Failed to delete task',
        message: err.message || 'Could not delete task.',
        type: 'warning',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredTasks = tasks.filter((t) => {
    // If not admin, strictly show tasks assigned to current user
    if (!isAdmin && t.assignee_id !== currentUser?.id) {
      return false;
    }
    // If admin has selected a specific assignee
    if (isAdmin && assigneeFilter !== 'ALL' && t.assignee_id !== Number(assigneeFilter)) {
      return false;
    }
    const matchesStatus = filterStatus === 'ALL' || t.status === filterStatus;
    const matchesSearch =
      t.title.toLowerCase().includes(filterSearch.toLowerCase()) ||
      (t.description && t.description.toLowerCase().includes(filterSearch.toLowerCase()));
    return matchesStatus && matchesSearch;
  });

  const columns: { status: TaskStatus; title: string; icon: any; color: string }[] = [
    { status: 'TODO', title: 'To Do', icon: Clock, color: 'var(--text-muted)' },
    { status: 'IN_PROGRESS', title: 'In Progress', icon: PlayCircle, color: 'var(--accent-amber)' },
    { status: 'COMPLETED', title: 'Completed', icon: CheckCircle2, color: 'var(--accent-emerald)' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', height: '100%' }}>
      {/* Header & Filter Controls */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          {/* View Toggle */}
          <div className="glass-panel" style={{ padding: '4px', display: 'flex', gap: '4px', background: '#f1f5f9', border: '1px solid #e2e8f0' }}>
            <button
              style={{
                padding: '6px 14px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                background: viewMode === 'board' ? 'var(--primary)' : 'transparent',
                color: viewMode === 'board' ? '#fff' : 'var(--text-muted)',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
              onClick={() => setViewMode('board')}
            >
              Kanban Board
            </button>
            <button
              style={{
                padding: '6px 14px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                background: viewMode === 'list' ? 'var(--primary)' : 'transparent',
                color: viewMode === 'list' ? '#fff' : 'var(--text-muted)',
                fontSize: '0.85rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
              onClick={() => setViewMode('list')}
            >
              List View
            </button>
          </div>

          {/* Status Filter */}
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as any)}
            style={{
              background: '#ffffff',
              color: 'var(--text-main)',
              border: '1px solid #cbd5e1',
              borderRadius: 'var(--radius-sm)',
              padding: '8px 12px',
              fontSize: '0.85rem',
              outline: 'none',
              cursor: 'pointer',
            }}
          >
            <option value="ALL">All Statuses</option>
            <option value="TODO">To Do</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="COMPLETED">Completed</option>
          </select>

          {/* Admin Assignee Filter */}
          {isAdmin && (
            <select
              value={assigneeFilter}
              onChange={(e) => setAssigneeFilter(e.target.value)}
              style={{
                background: '#ffffff',
                color: 'var(--text-main)',
                border: '1px solid #cbd5e1',
                borderRadius: 'var(--radius-sm)',
                padding: '8px 12px',
                fontSize: '0.85rem',
                outline: 'none',
                cursor: 'pointer',
              }}
            >
              <option value="ALL">All Assignees</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name || u.username} ({u.role})
                </option>
              ))}
            </select>
          )}

          {/* Role Indicator Badge */}
          {isAdmin ? (
            <span style={{
              background: 'rgba(123, 104, 238, 0.15)',
              border: '1px solid rgba(123, 104, 238, 0.35)',
              color: '#a78bfa',
              borderRadius: 'var(--radius-full)',
              padding: '4px 10px',
              fontSize: '0.75rem',
              fontWeight: 700,
            }}>
              🛡️ Admin • Full System Access
            </span>
          ) : (
            <span style={{
              background: 'rgba(56, 189, 248, 0.12)',
              border: '1px solid rgba(56, 189, 248, 0.3)',
              color: '#38bdf8',
              borderRadius: 'var(--radius-full)',
              padding: '4px 10px',
              fontSize: '0.75rem',
              fontWeight: 600,
            }}>
              👤 My Workspace • {filteredTasks.length} Assigned Task{filteredTasks.length === 1 ? '' : 's'}
            </span>
          )}
        </div>

        {/* Add New Task button only visible to Admin */}
        {isAdmin && (
          <button className="btn-primary" onClick={openCreateTaskModal}>
            <Plus size={18} /> Add New Task
          </button>
        )}
      </div>

      {/* Kanban Board View */}
      {viewMode === 'board' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '20px', flex: 1, alignItems: 'flex-start' }}>
          {columns.map((col) => {
            const ColumnIcon = col.icon;
            const columnTasks = filteredTasks.filter((t) => t.status === col.status);

            return (
              <div key={col.status} className="glass-panel" style={{ padding: '16px', minHeight: '500px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {/* Column Header */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <ColumnIcon size={18} color={col.color} />
                    <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}>{col.title}</h3>
                  </div>
                  <span style={{ background: '#f1f5f9', color: '#059669', border: '1px solid #cbd5e1', padding: '2px 8px', borderRadius: 'var(--radius-full)', fontSize: '0.75rem', fontWeight: 700 }}>
                    {columnTasks.length}
                  </span>
                </div>

                {/* Cards Container */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', flex: 1 }}>
                  {columnTasks.map((task) => {
                    const assignee = users.find((u) => u.id === task.assignee_id);
                    return (
                      <div key={task.id} className="glass-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                          <h4 style={{ fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-main)', lineHeight: '1.3', flex: 1 }}>{task.title}</h4>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            <span className={`badge badge-${task.priority.toLowerCase()}`}>{task.priority}</span>
                            {(isAdmin || task.creator_id === currentUser?.id) && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setTaskToDelete(task);
                                }}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: 'var(--text-subtle)',
                                  cursor: 'pointer',
                                  padding: '3px 5px',
                                  borderRadius: '4px',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  transition: 'all 0.15s ease',
                                }}
                                onMouseEnter={(e) => {
                                  e.currentTarget.style.color = '#ef4444';
                                  e.currentTarget.style.background = 'rgba(239, 68, 68, 0.15)';
                                }}
                                onMouseLeave={(e) => {
                                  e.currentTarget.style.color = 'var(--text-subtle)';
                                  e.currentTarget.style.background = 'none';
                                }}
                                title="Delete Task"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                          <button className="btn-ghost" style={{ padding: '4px 10px', fontSize: 11.5 }} onClick={() => handleOpenChat(task)}>Open Chat</button>
                          <button className="btn-ghost" style={{ padding: '4px 10px', fontSize: 11.5 }} onClick={() => handleExempt(task)}>{task.is_exempt ? 'Resume reminders' : 'Pause reminders'}</button>
                        </div>
                        {task.is_blocked && (
                          <div style={{ color: '#fb7185', fontSize: 11.5, background: 'rgba(244,63,94,0.1)', border: '1px solid rgba(244,63,94,0.25)', padding: '5px 8px', borderRadius: 8, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <span>Blocked: {task.blocked_reason || 'Reported blocker'}</span>
                            <button className="btn-ghost" style={{ padding: '2px 8px', fontSize: 10.5 }} onClick={()=>handleUnblock(task)}>Clear</button>
                          </div>
                        )}
                        {task.expected_completion && <p style={{ fontSize: 11.5, color: '#c4b5fd', margin: '2px 0' }}>⚡ Expected completion: {formatDueDate(task.expected_completion)}</p>}
                        {task.escalation_tier && <p style={{ fontSize: 11.5, color: '#fbbf24', margin: '2px 0' }}>⚠️ Escalated to {task.escalation_tier === 'lead' ? 'Team Lead' : 'Admin'}</p>}
                        {task.description && (
                          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                            {task.description}
                          </p>
                        )}

                        {/* Tags */}
                        {task.tags && task.tags.length > 0 && (
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            {task.tags.map((tag, idx) => (
                              <span key={idx} style={{ background: 'rgba(255,255,255,0.05)', color: 'var(--text-muted)', fontSize: '0.7rem', padding: '2px 6px', borderRadius: '4px' }}>
                                #{tag}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Acceptance Status Banner */}
                        {task.acceptance_status === 'pending' && (
                          <div style={{
                            background: 'rgba(245, 158, 11, 0.12)',
                            border: '1px solid rgba(245, 158, 11, 0.35)',
                            borderRadius: '6px',
                            padding: '8px 10px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '6px',
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: '#fbbf24', fontWeight: 600 }}>
                              <Clock size={13} />
                              <span>
                                {currentUser?.id === task.assignee_id
                                  ? 'Action Required: Accept or Decline'
                                  : `Pending acceptance by ${assignee?.full_name || assignee?.username || 'assignee'}`}
                              </span>
                            </div>

                            {currentUser?.id === task.assignee_id && (
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <button
                                  disabled={isAcceptingId === task.id}
                                  onClick={() => handleAccept(task)}
                                  style={{
                                    flex: 1,
                                    background: '#10b981',
                                    border: 'none',
                                    color: '#fff',
                                    padding: '4px 8px',
                                    borderRadius: '4px',
                                    fontSize: '0.75rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '4px',
                                  }}
                                >
                                  <CheckCircle2 size={13} />
                                  <span>Accept</span>
                                </button>
                                <button
                                  onClick={() => setDecliningTask(task)}
                                  style={{
                                    flex: 1,
                                    background: 'rgba(239, 68, 68, 0.2)',
                                    border: '1px solid rgba(239, 68, 68, 0.4)',
                                    color: '#ef4444',
                                    padding: '4px 8px',
                                    borderRadius: '4px',
                                    fontSize: '0.75rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '4px',
                                  }}
                                >
                                  <X size={13} />
                                  <span>Decline</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        {task.acceptance_status === 'rejected' && (
                          <div style={{
                            background: 'rgba(239, 68, 68, 0.1)',
                            border: '1px solid rgba(239, 68, 68, 0.3)',
                            borderRadius: '6px',
                            padding: '6px 10px',
                            fontSize: '0.75rem',
                            color: '#f87171',
                          }}>
                            <div style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '2px' }}>
                              <AlertTriangle size={13} />
                              <span>Declined by Assignee</span>
                            </div>
                            {task.rejection_reason && (
                              <div style={{ color: '#fca5a5', fontStyle: 'italic', wordBreak: 'break-word' }}>
                                Reason: "{task.rejection_reason}"
                              </div>
                            )}
                          </div>
                        )}

                        {/* Card Footer */}
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '6px', paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            <div style={{ width: '24px', height: '24px', borderRadius: '50%', background: 'var(--primary)', color: '#fff', fontSize: '0.7rem', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>
                              {assignee?.username.charAt(0).toUpperCase() || 'U'}
                            </div>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-subtle)' }}>{assignee?.username || 'Unassigned'}</span>
                          </div>

                          {/* Quick Move Select */}
                          {isAdmin || task.assignee_id === currentUser?.id ? (
                            <select
                              value={task.status}
                              onChange={(e) => updateStatus(task.id, e.target.value as TaskStatus)}
                              style={{
                                background: 'rgba(0,0,0,0.4)',
                                color: 'var(--text-muted)',
                                border: '1px solid var(--border-glass)',
                                borderRadius: '4px',
                                fontSize: '0.7rem',
                                padding: '2px 6px',
                                outline: 'none',
                                cursor: 'pointer',
                              }}
                            >
                              <option value="TODO">To Do</option>
                              <option value="IN_PROGRESS">In Progress</option>
                              <option value="COMPLETED">Completed</option>
                            </select>
                          ) : (
                            <span style={{ fontSize: '0.7rem', color: 'var(--text-subtle)', fontStyle: 'italic' }}>
                              Read-only
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* List View */
        <div className="glass-panel" style={{ padding: '20px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', color: 'var(--text-main)', fontSize: '0.85rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: 'var(--text-muted)' }}>
                <th style={{ padding: '12px' }}>Title</th>
                <th style={{ padding: '12px' }}>Status</th>
                <th style={{ padding: '12px' }}>Priority</th>
                <th style={{ padding: '12px' }}>Assignee</th>
                <th style={{ padding: '12px' }}>Due Date</th>
                <th style={{ padding: '12px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredTasks.map((task) => {
                const assignee = users.find((u) => u.id === task.assignee_id);
                return (
                  <tr key={task.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '12px', fontWeight: 600 }}>
                      <div>{task.title}</div>
                      <div style={{ display: 'flex', gap: 6, marginTop: 4 }}>
                        <button className="btn-ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => handleOpenChat(task)}>Open Chat</button>
                        <button className="btn-ghost" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => handleExempt(task)}>{task.is_exempt ? 'Resume reminders' : 'Pause reminders'}</button>
                      </div>
                    </td>
                    <td style={{ padding: '12px' }}>
                      <span className={`badge badge-${task.status.toLowerCase()}`}>{task.status}</span>
                    </td>
                    <td style={{ padding: '12px' }}>
                      <span className={`badge badge-${task.priority.toLowerCase()}`}>{task.priority}</span>
                    </td>
                    <td style={{ padding: '12px' }}>{assignee?.username || 'Unassigned'}</td>
                    <td style={{ padding: '12px', color: 'var(--text-muted)' }}>{formatDueDate(task.due_date)}</td>
                    <td style={{ padding: '12px', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', justifyContent: 'flex-end' }}>
                        {isAdmin || task.assignee_id === currentUser?.id ? (
                          <select
                            value={task.status}
                            onChange={(e) => updateStatus(task.id, e.target.value as TaskStatus)}
                            style={{
                              background: '#ffffff',
                              color: 'var(--text-main)',
                              border: '1px solid #cbd5e1',
                              borderRadius: '4px',
                              padding: '4px 8px',
                              fontSize: '0.75rem',
                              cursor: 'pointer',
                            }}
                          >
                            <option value="TODO">To Do</option>
                            <option value="IN_PROGRESS">In Progress</option>
                            <option value="COMPLETED">Completed</option>
                          </select>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: 'var(--text-subtle)', fontStyle: 'italic' }}>
                            Read-only
                          </span>
                        )}

                        {isAdmin && (
                          <button
                            onClick={() => setTaskToEdit(task)}
                            aria-label={`Edit ${task.title}`}
                            title="Edit Task"
                            style={{
                              background: 'rgba(99, 102, 241, 0.1)',
                              border: '1px solid rgba(129, 140, 248, 0.25)',
                              color: '#a5b4fc',
                              cursor: 'pointer',
                              padding: '5px 8px',
                              borderRadius: '4px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Pencil size={13} />
                          </button>
                        )}

                        {(isAdmin || task.creator_id === currentUser?.id) && (
                          <button
                            onClick={() => setTaskToDelete(task)}
                            style={{
                              background: 'rgba(239, 68, 68, 0.1)',
                              border: '1px solid rgba(239, 68, 68, 0.25)',
                              color: '#f87171',
                              cursor: 'pointer',
                              padding: '5px 8px',
                              borderRadius: '4px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              transition: 'all 0.15s ease',
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.background = '#ef4444';
                              e.currentTarget.style.color = '#fff';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.background = 'rgba(239, 68, 68, 0.1)';
                              e.currentTarget.style.color = '#f87171';
                            }}
                            title="Delete Task"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Decline Task Modal Dialog */}
      {decliningTask && (
        <DeclineTaskModal task={decliningTask} onClose={() => setDecliningTask(null)} />
      )}
      {taskToEdit && (
        <CreateTaskModal task={taskToEdit} onClose={() => setTaskToEdit(null)} />
      )}

      {/* Delete Confirmation Modal Dialog */}
      {taskToDelete && (
        <div className="modal-overlay" style={{ zIndex: 9999 }}>
          <div className="modal-content glass-card" style={{ maxWidth: 420, width: '90%', padding: '24px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
              <div style={{
                width: 40,
                height: 40,
                borderRadius: '50%',
                background: 'rgba(239, 68, 68, 0.15)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#ef4444',
                flexShrink: 0
              }}>
                <Trash2 size={20} />
              </div>
              <div>
                <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>Delete Task</h3>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>This action cannot be undone.</span>
              </div>
            </div>

            <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', lineHeight: 1.5, marginBottom: 20 }}>
              Are you sure you want to permanently delete <strong style={{ color: 'var(--text-main)' }}>"{taskToDelete.title}"</strong>? All associated events and data will be removed.
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setTaskToDelete(null)}
                className="btn-ghost"
                disabled={isDeleting}
                style={{ padding: '8px 16px', fontSize: '0.85rem' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirm}
                disabled={isDeleting}
                style={{
                  background: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
                  border: 'none',
                  color: '#fff',
                  borderRadius: 'var(--radius-sm)',
                  padding: '8px 18px',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                  cursor: isDeleting ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  boxShadow: '0 4px 12px rgba(239, 68, 68, 0.35)',
                }}
              >
                {isDeleting ? 'Deleting...' : 'Delete Task'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
