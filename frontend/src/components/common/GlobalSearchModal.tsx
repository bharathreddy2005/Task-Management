import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Search, Users, FileText, CheckSquare, X, MessageSquare,
  Loader2, AtSign, Hash, Clock, Paperclip
} from 'lucide-react';
import { useChat } from '../../context/ChatContext';
import { apiService } from '../../services/api';
import type { ActiveTab } from '../layout/AppShell';

interface GlobalSearchModalProps {
  onClose: () => void;
  setActiveTab?: (tab: ActiveTab) => void;
}

const AV_COLORS = ['#7b68ee', '#3ec9c9', '#3db77f', '#f0a732', '#e05f5f', '#4a9eff'];

function getInitials(name: string) {
  return name.split(/[\s_]+/).map(p => p[0]).join('').toUpperCase().slice(0, 2);
}

function highlight(text: string, query: string) {
  if (!query || !text) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark style={{ background: 'rgba(123,104,238,0.35)', color: '#c4b5fd', borderRadius: 2, padding: '0 1px' }}>
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </>
  );
}

function formatRelativeTime(dateStr: string) {
  try {
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHrs = Math.floor(diffMins / 60);
    if (diffHrs < 24) return `${diffHrs}h ago`;
    const diffDays = Math.floor(diffHrs / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return d.toLocaleDateString();
  } catch {
    return '';
  }
}

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({ onClose, setActiveTab }) => {
  const [query, setQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'messages' | 'people' | 'files' | 'tasks'>('all');
  const [isLoading, setIsLoading] = useState(false);
  const [results, setResults] = useState<{
    messages: any[];
    people: any[];
    tasks: any[];
  }>({ messages: [], people: [], tasks: [] });


  const { startDirectMessage, setActiveRoom, rooms } = useChat();
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Debounced search across all types
  const performSearch = useCallback(async (q: string) => {
    if (q.length < 2) {
      setResults({ messages: [], people: [], tasks: [] });
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    try {
      const [msgRes, empRes, taskRes] = await Promise.allSettled([
        (activeFilter === 'all' || activeFilter === 'messages' || activeFilter === 'files')
          ? apiService.searchMessages(q)
          : Promise.resolve([]),
        (activeFilter === 'all' || activeFilter === 'people')
          ? apiService.searchEmployees(q)
          : Promise.resolve([]),
        (activeFilter === 'all' || activeFilter === 'tasks')
          ? apiService.searchTasks(q)
          : Promise.resolve([]),
      ]);
      setResults({
        messages: msgRes.status === 'fulfilled' ? msgRes.value : [],
        people: empRes.status === 'fulfilled' ? empRes.value : [],
        tasks: taskRes.status === 'fulfilled' ? taskRes.value : [],
      });
    } catch {
      // silent
    } finally {
      setIsLoading(false);
    }
  }, [activeFilter]);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (query.length < 2) {
      setResults({ messages: [], people: [], tasks: [] });
      return;
    }
    debounceRef.current = setTimeout(() => performSearch(query), 350);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [query, performSearch]);

  // Re-search when filter changes
  useEffect(() => {
    if (query.length >= 2) performSearch(query);
  }, [activeFilter]);

  const handleSelectUser = async (userId: number) => {
    try {
      await startDirectMessage(userId);
      setActiveTab?.('chat');
    } catch (err) {
      console.error(err);
    }
    onClose();
  };

  const handleSelectMessage = (msg: any) => {
    // Find the room this message belongs to
    const room = rooms.find(r => r.id === (msg.room_id || msg.conversation_id));
    if (room) {
      setActiveRoom(room);
      setActiveTab?.('chat');
    }
    onClose();
  };

  const handleSelectTask = () => {
    setActiveTab?.('tasks');
    onClose();
  };

  // Separate file messages from normal messages
  const fileMessages = results.messages.filter(m => m.attachment_url);
  const textMessages = results.messages.filter(m => !m.attachment_url);

  const totalResults = results.messages.length + results.people.length + results.tasks.length;
  const hasResults = totalResults > 0;
  const showEmpty = query.length >= 2 && !isLoading && !hasResults;

  const filterTabs = [
    { key: 'all' as const, label: 'All', count: totalResults },
    { key: 'messages' as const, label: 'Messages', count: textMessages.length },
    { key: 'people' as const, label: 'People', count: results.people.length },
    { key: 'files' as const, label: 'Files', count: fileMessages.length },
    { key: 'tasks' as const, label: 'Tasks', count: results.tasks.length },
  ];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.65)',
        backdropFilter: 'blur(6px)',
        zIndex: 1500,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: 64,
      }}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div style={{
        width: 660,
        maxWidth: '95vw',
        maxHeight: '82vh',
        background: 'var(--bg-panel, #1e1e2e)',
        border: '1px solid rgba(255,255,255,0.12)',
        borderRadius: 14,
        boxShadow: '0 24px 60px rgba(0,0,0,0.7)',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        animation: 'fadeIn 0.15s ease-out',
      }}>
        {/* Search Input */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '14px 18px',
          borderBottom: '1px solid rgba(255,255,255,0.1)',
          background: 'rgba(255,255,255,0.02)',
        }}>
          {isLoading
            ? <Loader2 size={18} color="var(--primary, #7b68ee)" style={{ animation: 'spin 1s linear infinite', flexShrink: 0 }} />
            : <Search size={18} color="var(--primary, #7b68ee)" style={{ flexShrink: 0 }} />
          }
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Search messages, people, files, tasks…"
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: '#fff',
              fontSize: 15,
              fontFamily: 'inherit',
            }}
            autoFocus
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              style={{ background: 'none', border: 'none', color: '#888', cursor: 'pointer', padding: 2 }}
            >
              <X size={16} />
            </button>
          )}
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#666', cursor: 'pointer', padding: 2 }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Filter Tabs */}
        <div style={{
          display: 'flex',
          gap: 4,
          padding: '8px 14px',
          background: 'rgba(0,0,0,0.2)',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          overflowX: 'auto',
        }}>
          {filterTabs.map(f => (
            <button
              key={f.key}
              onClick={() => setActiveFilter(f.key)}
              style={{
                background: activeFilter === f.key ? 'rgba(123,104,238,0.2)' : 'transparent',
                color: activeFilter === f.key ? '#a78bfa' : 'var(--text-subtle, #888)',
                border: activeFilter === f.key ? '1px solid rgba(123,104,238,0.35)' : '1px solid transparent',
                padding: '4px 12px',
                borderRadius: 20,
                fontSize: 12,
                fontWeight: activeFilter === f.key ? 600 : 400,
                textTransform: 'capitalize',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                transition: 'all 0.15s ease',
              }}
            >
              {f.label}
              {query.length >= 2 && f.count > 0 && (
                <span style={{
                  background: activeFilter === f.key ? 'rgba(123,104,238,0.4)' : 'rgba(255,255,255,0.1)',
                  borderRadius: 10,
                  padding: '1px 5px',
                  fontSize: 10,
                  fontWeight: 700,
                }}>
                  {f.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Results */}
        <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>

          {/* Empty / Prompt States */}
          {query.length < 2 && (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-subtle, #666)' }}>
              <Search size={36} style={{ opacity: 0.3, marginBottom: 12 }} />
              <div style={{ fontSize: 14, fontWeight: 500 }}>Start typing to search</div>
              <div style={{ fontSize: 12, marginTop: 6, opacity: 0.7 }}>Search across messages, people, files and tasks</div>
              <div style={{ display: 'flex', justifyContent: 'center', gap: 16, marginTop: 20 }}>
                {[
                  { icon: <MessageSquare size={14} />, label: 'Messages' },
                  { icon: <AtSign size={14} />, label: 'People' },
                  { icon: <Paperclip size={14} />, label: 'Files' },
                  { icon: <CheckSquare size={14} />, label: 'Tasks' },
                ].map(c => (
                  <div key={c.label} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#666' }}>
                    {c.icon} {c.label}
                  </div>
                ))}
              </div>
            </div>
          )}

          {showEmpty && (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-subtle, #666)' }}>
              <Search size={36} style={{ opacity: 0.25, marginBottom: 12 }} />
              <div style={{ fontSize: 14, fontWeight: 500 }}>No results for "{query}"</div>
              <div style={{ fontSize: 12, marginTop: 6, opacity: 0.7 }}>Try a different search term</div>
            </div>
          )}

          {/* Messages Section */}
          {(activeFilter === 'all' || activeFilter === 'messages') && textMessages.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <SectionHeader icon={<MessageSquare size={13} />} label="Messages" count={textMessages.length} />
              {textMessages.slice(0, 5).map(msg => (
                <div
                  key={msg.id}
                  onClick={() => handleSelectMessage(msg)}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    padding: '9px 12px',
                    borderRadius: 8,
                    cursor: 'pointer',
                    background: 'rgba(255,255,255,0.03)',
                    marginBottom: 4,
                    border: '1px solid rgba(255,255,255,0.06)',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.background = 'rgba(123,104,238,0.1)';
                    e.currentTarget.style.borderColor = 'rgba(123,104,238,0.25)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.background = 'rgba(255,255,255,0.03)';
                    e.currentTarget.style.borderColor = 'rgba(255,255,255,0.06)';
                  }}
                >
                  <div style={{
                    width: 30, height: 30, borderRadius: '50%', flexShrink: 0,
                    background: AV_COLORS[(msg.sender_id || 0) % AV_COLORS.length],
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 11, fontWeight: 700, color: '#fff',
                  }}>
                    {getInitials(msg.sender_name || 'U')}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 2 }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: '#fff' }}>{msg.sender_name}</span>
                      <span style={{ fontSize: 10, color: 'var(--text-subtle, #666)', display: 'flex', alignItems: 'center', gap: 3 }}>
                        <Clock size={10} />{formatRelativeTime(msg.timestamp)}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted, #aaa)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {highlight(msg.content, query)}
                    </div>
                  </div>
                  <Hash size={12} style={{ color: '#555', flexShrink: 0, marginTop: 4 }} />
                </div>
              ))}
            </div>
          )}

          {/* People Section */}
          {(activeFilter === 'all' || activeFilter === 'people') && results.people.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <SectionHeader icon={<Users size={13} />} label="People" count={results.people.length} />
              {results.people.map((emp: any) => {
                const color = AV_COLORS[(emp.id || 0) % AV_COLORS.length];
                const name = emp.full_name || emp.username;
                return (
                  <div
                    key={emp.id}
                    onClick={() => handleSelectUser(emp.id)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 12,
                      padding: '9px 12px', borderRadius: 8, cursor: 'pointer',
                      background: 'rgba(255,255,255,0.03)',
                      marginBottom: 4,
                      border: '1px solid rgba(255,255,255,0.06)',
                      transition: 'all 0.15s ease',
                    }}
                    onMouseEnter={e => {
                      e.currentTarget.style.background = 'rgba(123,104,238,0.1)';
                      e.currentTarget.style.borderColor = 'rgba(123,104,238,0.25)';
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.background = 'rgba(255,255,255,0.03)';
                      e.currentTarget.style.borderColor = 'rgba(255,255,255,0.06)';
                    }}
                  >
                    <div style={{
                      width: 34, height: 34, borderRadius: '50%', flexShrink: 0,
                      background: color, display: 'flex', alignItems: 'center',
                      justifyContent: 'center', fontSize: 13, fontWeight: 700, color: '#fff',
                    }}>
                      {getInitials(name)}
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#fff' }}>
                        {highlight(name, query)}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-subtle, #777)' }}>
                        @{highlight(emp.username, query)} • {emp.role?.replace('_', ' ').toUpperCase() || 'MEMBER'}
                      </div>
                    </div>
                    <div style={{
                      fontSize: 10, padding: '2px 8px', borderRadius: 10,
                      background: 'rgba(123,104,238,0.15)', color: '#a78bfa', fontWeight: 600,
                    }}>
                      Message
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Files Section */}
          {(activeFilter === 'all' || activeFilter === 'files') && fileMessages.length > 0 && (
            <div style={{ marginBottom: 20 }}>
              <SectionHeader icon={<Paperclip size={13} />} label="Files" count={fileMessages.length} />
              {fileMessages.slice(0, 5).map((msg: any) => {
                const ext = (msg.attachment_name || '').split('.').pop()?.toLowerCase() || 'file';
                return (
                  <div
                    key={msg.id}
                    onClick={() => handleSelectMessage(msg)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 12,
                      padding: '9px 12px', borderRadius: 8, cursor: 'pointer',
                      background: 'rgba(255,255,255,0.03)',
                      marginBottom: 4,
                      border: '1px solid rgba(255,255,255,0.06)',
                      transition: 'all 0.15s ease',
                    }}
                    onMouseEnter={e => {
                      e.currentTarget.style.background = 'rgba(123,104,238,0.1)';
                      e.currentTarget.style.borderColor = 'rgba(123,104,238,0.25)';
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.background = 'rgba(255,255,255,0.03)';
                      e.currentTarget.style.borderColor = 'rgba(255,255,255,0.06)';
                    }}
                  >
                    <div style={{
                      width: 36, height: 36, borderRadius: 8, flexShrink: 0,
                      background: 'rgba(123,104,238,0.15)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: '#a78bfa',
                    }}>
                      <FileText size={18} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {highlight(msg.attachment_name || 'Attachment', query)}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-subtle, #777)' }}>
                        .{ext.toUpperCase()} • Shared by {msg.sender_name} • {formatRelativeTime(msg.timestamp)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Tasks Section */}
          {(activeFilter === 'all' || activeFilter === 'tasks') && results.tasks.length > 0 && (
            <div>
              <SectionHeader icon={<CheckSquare size={13} />} label="Tasks" count={results.tasks.length} />
              {results.tasks.slice(0, 5).map((task: any) => {
                const statusColors: Record<string, string> = {
                  pending: '#f0a732', in_progress: '#4a9eff', completed: '#3db77f',
                  done: '#3db77f', blocked: '#e05f5f', in_review: '#a78bfa',
                };
                const sc = statusColors[task.status?.toLowerCase()] || '#888';
                return (
                  <div
                    key={task.id}
                    onClick={handleSelectTask}
                    style={{
                      display: 'flex', alignItems: 'flex-start', gap: 12,
                      padding: '9px 12px', borderRadius: 8, cursor: 'pointer',
                      background: 'rgba(255,255,255,0.03)',
                      marginBottom: 4,
                      border: '1px solid rgba(255,255,255,0.06)',
                      transition: 'all 0.15s ease',
                    }}
                    onMouseEnter={e => {
                      e.currentTarget.style.background = 'rgba(62,201,201,0.08)';
                      e.currentTarget.style.borderColor = 'rgba(62,201,201,0.2)';
                    }}
                    onMouseLeave={e => {
                      e.currentTarget.style.background = 'rgba(255,255,255,0.03)';
                      e.currentTarget.style.borderColor = 'rgba(255,255,255,0.06)';
                    }}
                  >
                    <CheckSquare size={18} color={sc} style={{ flexShrink: 0, marginTop: 2 }} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {highlight(task.title, query)}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-subtle, #777)', marginTop: 2 }}>
                        <span style={{ color: sc, fontWeight: 600 }}>{task.status?.replace('_', ' ').toUpperCase()}</span>
                        {task.assignee && ` • ${task.assignee.full_name || task.assignee.username}`}
                        {task.due_date && ` • Due ${new Date(task.due_date).toLocaleDateString()}`}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer hint */}
        <div style={{
          padding: '8px 16px',
          borderTop: '1px solid rgba(255,255,255,0.06)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'rgba(0,0,0,0.2)',
        }}>
          <span style={{ fontSize: 11, color: 'var(--text-subtle, #555)' }}>
            {query.length >= 2
              ? isLoading
                ? 'Searching…'
                : `${totalResults} result${totalResults !== 1 ? 's' : ''} found`
              : 'Type at least 2 characters to search'}
          </span>
          <kbd style={{
            fontSize: 10,
            padding: '2px 6px',
            background: 'rgba(255,255,255,0.08)',
            borderRadius: 4,
            color: '#666',
            border: '1px solid rgba(255,255,255,0.1)',
          }}>
            ESC to close
          </kbd>
        </div>
      </div>
    </div>
  );
};

// Helper: Section Header
const SectionHeader: React.FC<{ icon: React.ReactNode; label: string; count: number }> = ({ icon, label, count }) => (
  <div style={{
    fontSize: 11,
    fontWeight: 700,
    color: 'var(--text-subtle, #666)',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    marginBottom: 8,
    display: 'flex',
    alignItems: 'center',
    gap: 6,
  }}>
    {icon} {label}
    <span style={{
      background: 'rgba(255,255,255,0.1)',
      borderRadius: 10,
      padding: '0px 6px',
      fontSize: 10,
      fontWeight: 700,
      color: '#aaa',
    }}>
      {count}
    </span>
  </div>
);
