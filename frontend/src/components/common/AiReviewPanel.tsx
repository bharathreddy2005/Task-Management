import { useEffect, useState } from 'react';
import {
  Sparkles,
  CheckCircle,
  RefreshCw,
  AlertCircle,
  ArrowUpRight,
  Activity,
  Calendar,
  ShieldCheck,
  CheckSquare,
} from 'lucide-react';
import { apiService } from '../../services/api';
import { useChat } from '../../context/ChatContext';
import { TimelyHealthIcon } from './TimelyHealthLogo';

type AiTabFilter = 'needs_review' | 'all' | 'audit';

export function AiReviewPanel({ openChat }: { openChat: () => void }) {
  const [analyses, setAnalyses] = useState<any[]>([]);
  const [activity, setActivity] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [tabFilter, setTabFilter] = useState<AiTabFilter>('needs_review');
  const { openTaskChat } = useChat();

  const load = async () => {
    setIsRefreshing(true);
    try {
      const [records, logs] = await Promise.all([
        apiService.getAiAnalyses(),
        apiService.getAiActivity(),
      ]);
      setAnalyses(records || []);
      setActivity(logs || []);
      setError('');
    } catch (e) {
      setError(String(e));
    } finally {
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    load();
    const refresh = () => {
      load();
    };
    window.addEventListener('app:socket_reconnected', refresh);
    window.addEventListener('app:notif_ws_event', refresh);
    return () => {
      window.removeEventListener('app:socket_reconnected', refresh);
      window.removeEventListener('app:notif_ws_event', refresh);
    };
  }, []);

  const review = async (id: number) => {
    try {
      await apiService.reviewAiAnalysis(id);
      await load();
    } catch (e) {
      setError(String(e));
    }
  };

  const formatDate = (iso: string) => {
    try {
      const d = new Date(iso);
      return isNaN(d.getTime())
        ? iso
        : d.toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          });
    } catch {
      return iso;
    }
  };

  const pendingAnalyses = analyses.filter((a) => a.needs_review && !a.reviewed_at);
  const pendingCount = pendingAnalyses.length;

  const displayedAnalyses =
    tabFilter === 'needs_review' ? pendingAnalyses : analyses;

  return (
    <section className="ai-panel">
      {/* Header */}
      <div className="ai-header">
        <div className="ai-header-left">
          <div className="ai-header-icon-box">
            <TimelyHealthIcon size={32} />
          </div>
          <div className="ai-header-info">
            <div className="ai-header-title-row">
              <h3 className="ai-header-title">Timely Health AI Assistant</h3>
              <span className="ai-autopilot-pill">AUTOPILOT ACTIVE</span>
            </div>
            <p className="ai-header-subtitle">
              Autonomous reply classification, blocker extraction, and escalation monitoring.
            </p>
          </div>
        </div>

        <div className="ai-header-actions">
          <button
            type="button"
            className="notif-btn notif-btn-ghost"
            onClick={load}
            disabled={isRefreshing}
            title="Refresh AI activity"
          >
            <RefreshCw size={13} className={isRefreshing ? 'spin' : ''} />
            <span>{isRefreshing ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>
      </div>

      {/* KPI Stats Overview Bar */}
      <div className="ai-stats-row">
        <div className="ai-stat-card">
          <div
            className="ai-stat-icon-box"
            style={{ background: 'rgba(5, 150, 105, 0.12)', color: '#059669' }}
          >
            <ShieldCheck size={20} />
          </div>
          <div className="ai-stat-content">
            <span className="ai-stat-value">Active</span>
            <span className="ai-stat-label">Autopilot Status</span>
          </div>
        </div>

        <div className="ai-stat-card">
          <div
            className="ai-stat-icon-box"
            style={{
              background: pendingCount > 0 ? 'rgba(245, 158, 11, 0.14)' : 'rgba(100, 116, 139, 0.1)',
              color: pendingCount > 0 ? '#d97706' : '#64748b',
            }}
          >
            <AlertCircle size={20} />
          </div>
          <div className="ai-stat-content">
            <span className="ai-stat-value">{pendingCount}</span>
            <span className="ai-stat-label">Pending Reviews</span>
          </div>
        </div>

        <div className="ai-stat-card">
          <div
            className="ai-stat-icon-box"
            style={{ background: 'rgba(139, 92, 246, 0.12)', color: '#7c3aed' }}
          >
            <Sparkles size={20} />
          </div>
          <div className="ai-stat-content">
            <span className="ai-stat-value">{analyses.length}</span>
            <span className="ai-stat-label">Total Analyzed</span>
          </div>
        </div>

        <div className="ai-stat-card">
          <div
            className="ai-stat-icon-box"
            style={{ background: 'rgba(2, 132, 199, 0.12)', color: '#0284c7' }}
          >
            <Activity size={20} />
          </div>
          <div className="ai-stat-content">
            <span className="ai-stat-value">{activity.length}</span>
            <span className="ai-stat-label">Operations Logged</span>
          </div>
        </div>
      </div>

      {error && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '10px 14px',
            borderRadius: 10,
            background: '#fff1f2',
            border: '1px solid rgba(225, 29, 72, 0.25)',
            color: '#e11d48',
            fontSize: 13,
            marginBottom: 16,
          }}
        >
          <AlertCircle size={15} />
          <span>{error}</span>
        </div>
      )}

      {/* Sub-Filters */}
      <div className="notif-filter-bar" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className={`notif-filter-chip ${tabFilter === 'needs_review' ? 'active' : ''}`}
          onClick={() => setTabFilter('needs_review')}
        >
          Needs Review
          {pendingCount > 0 ? (
            <span className="notif-filter-chip-count badge-unread">{pendingCount}</span>
          ) : (
            <span className="notif-filter-chip-count">0</span>
          )}
        </button>

        <button
          type="button"
          className={`notif-filter-chip ${tabFilter === 'all' ? 'active' : ''}`}
          onClick={() => setTabFilter('all')}
        >
          All Analyses
          <span className="notif-filter-chip-count">{analyses.length}</span>
        </button>

        <button
          type="button"
          className={`notif-filter-chip ${tabFilter === 'audit' ? 'active' : ''}`}
          onClick={() => setTabFilter('audit')}
        >
          Audit Log
          <span className="notif-filter-chip-count">{activity.length}</span>
        </button>
      </div>

      {/* Tab: Audit Log View */}
      {tabFilter === 'audit' ? (
        activity.length === 0 ? (
          <div className="ai-empty-state">
            <div className="ai-empty-icon">
              <Activity size={22} />
            </div>
            <h4 className="ai-empty-title">No audit logs recorded yet</h4>
            <p className="ai-empty-desc">
              When the assistant processes messages or executes escalation rules, operations will appear here.
            </p>
          </div>
        ) : (
          <div className="ai-audit-list">
            {activity.map((log) => (
              <div key={log.id} className="ai-audit-item">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 6,
                      background: 'rgba(139, 92, 246, 0.1)',
                      color: '#7c3aed',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <CheckSquare size={14} />
                  </div>
                  <div>
                    <strong style={{ color: 'var(--text-main)', marginRight: 6 }}>
                      Task #{log.task_id}
                    </strong>
                    <span style={{ color: 'var(--text-subtle)' }}>·</span>
                    <span
                      style={{
                        marginLeft: 6,
                        textTransform: 'capitalize',
                        color: 'var(--text-main)',
                        fontWeight: 600,
                      }}
                    >
                      {log.action?.replaceAll('_', ' ')}
                    </span>
                  </div>
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 11.5,
                    color: 'var(--text-subtle)',
                    flexWrap: 'wrap',
                  }}
                >
                  <span>
                    Rule: <span className="ai-meta-tag">{log.rule_applied}</span>
                  </span>
                  <span>·</span>
                  <span>{log.agent_model}</span>
                </div>
              </div>
            ))}
          </div>
        )
      ) : displayedAnalyses.length === 0 ? (
        /* Empty State */
        <div className="ai-empty-state">
          <div className="ai-empty-icon">
            <Sparkles size={22} />
          </div>
          <h4 className="ai-empty-title">
            {tabFilter === 'needs_review'
              ? 'All caught up! No reviews pending'
              : 'No analyzed records found'}
          </h4>
          <p className="ai-empty-desc">
            {tabFilter === 'needs_review'
              ? 'All analyzed employee responses are reviewed. Autopilot is monitoring active task conversations.'
              : 'No employee replies have been classified yet.'}
          </p>
        </div>
      ) : (
        /* Analyses Card Grid */
        <div className="ai-grid">
          {displayedAnalyses.map((record) => {
            const confidencePct = Math.round((record.analysis?.confidence ?? 0) * 100);
            const intentText = (record.analysis?.intent || 'Update').replaceAll('_', ' ');

            return (
              <article key={record.id} className="ai-card">
                <div className="ai-card-top">
                  <div className="ai-card-title-group">
                    <span className="ai-task-tag">Task #{record.task_id}</span>
                    <span className="ai-intent-title">{intentText}</span>
                  </div>

                  <div className="ai-card-badges">
                    <span
                      className={`ai-badge ${confidencePct >= 80 ? 'conf-high' : 'conf-medium'}`}
                    >
                      {confidencePct}% Confidence
                    </span>
                    {record.reviewed_at ? (
                      <span className="ai-badge status-reviewed">
                        <CheckCircle size={12} /> Reviewed
                      </span>
                    ) : record.needs_review ? (
                      <span className="ai-badge status-review">Needs Review</span>
                    ) : null}
                  </div>
                </div>

                <div className="ai-summary-callout">
                  <p className="ai-summary-text">
                    {record.analysis?.summary || 'No summary available.'}
                  </p>
                  {record.analysis?.expected_completion && (
                    <div className="ai-expected-completion">
                      <Calendar size={13} />
                      <span>
                        Expected:{' '}
                        <strong>{formatDate(record.analysis.expected_completion)}</strong>
                      </span>
                    </div>
                  )}
                </div>

                <div className="ai-card-meta">
                  <span>
                    Backend: <span className="ai-meta-tag">{record.backend || 'rules-v2'}</span>
                  </span>
                  {record.analysis?.fallback_reason && (
                    <span className="ai-fallback-text">
                      · Fallback: {record.analysis.fallback_reason}
                    </span>
                  )}
                </div>

                <div className="ai-card-actions">
                  <button
                    type="button"
                    className="notif-btn notif-btn-ghost"
                    style={{ fontSize: 12, padding: '5px 12px' }}
                    onClick={() =>
                      openTaskChat(record.task_id)
                        .then(openChat)
                        .catch((e) => setError(String(e)))
                    }
                  >
                    <span>Open Discussion</span>
                    <ArrowUpRight size={13} />
                  </button>

                  {record.needs_review && !record.reviewed_at && (
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ fontSize: 12, padding: '5px 14px' }}
                      onClick={() => review(record.id)}
                    >
                      <CheckCircle size={13} />
                      <span>Mark Reviewed</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
