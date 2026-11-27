import React, { useEffect, useState, useRef } from 'react';
import { Calendar as CalendarIcon, Plus, Video, Clock, ChevronLeft, ChevronRight, Trash2, CheckCircle2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { VideoCallModal } from '../components/common/VideoCallModal';
import { ScheduleMeetingModal } from '../components/common/ScheduleMeetingModal';
import { apiService } from '../services/api';
import type { CalendarMeeting } from '../types';

const TIME_ZONE = typeof Intl !== 'undefined'
  ? (Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata')
  : 'Asia/Kolkata';

function getDateKey(date: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function getMeetingHour(date: Date): number {
  return Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(date));
}

function formatHourLabel(hour: number): string {
  if (hour === 0) return '12:00 AM';
  if (hour === 12) return '12:00 PM';
  if (hour > 12) return `${hour - 12}:00 PM`;
  return `${hour}:00 AM`;
}

const WORK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const FULL_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const CalendarPage: React.FC = () => {
  const { currentUser, users } = useAuth();
  const [meetings, setMeetings] = useState<CalendarMeeting[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [activeMeetingCall, setActiveMeetingCall] = useState<CalendarMeeting | null>(null);
  const [weekOffset, setWeekOffset] = useState(0);
  const [showFullWeek, setShowFullWeek] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [successToast, setSuccessToast] = useState('');

  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const fetchMeetings = () => {
    apiService.getMeetings()
      .then(data => {
        const sorted = (data || []).sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
        setMeetings(sorted);
      })
      .catch((error: Error) => setErrorMessage(error.message || 'Could not load meetings.'));
  };

  useEffect(() => {
    fetchMeetings();
  }, []);

  // Real-time synchronization for scheduled meetings across all connected teammates
  useEffect(() => {
    const handleMeetingWs = (e: any) => {
      const evt = e.detail?.event || e.detail?.type;
      const data = e.detail?.data || e.detail?.payload || e.detail;
      if (evt === 'meeting.created') {
        const created = data.meeting || data;
        if (!created || !created.id) return;
        // Only add if relevant to this employee
        const isRelevant = currentUser && (
          created.organizer_id === currentUser.id ||
          created.attendees?.some((a: any) => a.id === currentUser.id || a.employee_id === currentUser.id)
        );
        if (!isRelevant) return;
        setMeetings(prev => {
          if (prev.some(m => m.id === created.id)) return prev;
          return [...prev, created].sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
        });
      } else if (evt === 'meeting.deleted') {
        const deletedId = data.meeting_id || data.id;
        if (deletedId) {
          setMeetings(prev => prev.filter(m => m.id !== deletedId));
        }
      }
    };

    window.addEventListener('app:ws_event', handleMeetingWs);
    window.addEventListener('app:notif_ws_event', handleMeetingWs);
    return () => {
      window.removeEventListener('app:ws_event', handleMeetingWs);
      window.removeEventListener('app:notif_ws_event', handleMeetingWs);
    };
  }, [currentUser]);

  // Auto-detect if any meetings fall on weekend days (Saturday or Sunday)
  const hasWeekendMeeting = meetings.some(m => {
    const d = new Date(m.starts_at);
    const day = d.getDay();
    return day === 0 || day === 6;
  });
  const daysList = (showFullWeek || hasWeekendMeeting) ? FULL_DAYS : WORK_DAYS;
  const currentDateKey = getDateKey(new Date());
  const currentHour = getMeetingHour(new Date());

  const weekStart = new Date(`${currentDateKey}T00:00:00Z`);
  const mondayOffset = (weekStart.getUTCDay() + 6) % 7;
  weekStart.setUTCDate(weekStart.getUTCDate() - mondayOffset + weekOffset * 7);

  const weekDateKeys = daysList.map((_, index) => {
    const day = new Date(weekStart);
    day.setUTCDate(day.getUTCDate() + index);
    return day.toISOString().slice(0, 10);
  });

  // Calculate the hours to display: minimum 7 AM to 10 PM (7..22), expanded dynamically if meetings are scheduled earlier or later
  const meetingHours = meetings
    .map(m => getMeetingHour(new Date(m.starts_at)))
    .filter(h => !isNaN(h) && isFinite(h));
  const minHour = meetingHours.length > 0 ? Math.min(7, ...meetingHours) : 7;
  const maxHour = meetingHours.length > 0 ? Math.max(22, ...meetingHours) : 22; // Covers 10:00 PM; hour 18 (6:00 PM - 7:00 PM) is fully included
  const hoursToDisplay = Array.from({ length: maxHour - minHour + 1 }, (_, i) => minHour + i);

  // Auto-scroll to near current hour or earliest meeting on mount
  useEffect(() => {
    if (scrollContainerRef.current) {
      const targetHour = Math.max(minHour, Math.min(currentHour - 1, maxHour));
      const rowHeight = 78;
      const targetScroll = (targetHour - minHour) * rowHeight;
      scrollContainerRef.current.scrollTop = Math.max(0, targetScroll);
    }
  }, [minHour, maxHour, currentHour]);

  const [meetingToDelete, setMeetingToDelete] = useState<CalendarMeeting | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const confirmDeleteMeeting = async () => {
    if (!meetingToDelete) return;
    const meetingId = meetingToDelete.id;
    setDeletingId(meetingId);
    setErrorMessage('');
    try {
      await apiService.deleteMeeting(meetingId);
      setMeetings(prev => prev.filter(m => m.id !== meetingId));
      setSuccessToast(`Meeting "${meetingToDelete.title}" cancelled.`);
      setTimeout(() => setSuccessToast(''), 3000);
      setMeetingToDelete(null);
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not cancel meeting.');
    } finally {
      setDeletingId(null);
    }
  };

  // Filter today's scheduled meetings for the quick-action overview
  const todaysMeetings = meetings.filter(m => getDateKey(new Date(m.starts_at)) === currentDateKey);

  return (
    <div style={{ padding: '20px 24px', background: 'var(--teams-bg)', minHeight: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* Success Notification */}
      {successToast && (
        <div style={{
          position: 'fixed',
          top: 20,
          right: 20,
          background: '#065f46',
          border: '1px solid #10b981',
          color: '#ecfdf5',
          padding: '12px 20px',
          borderRadius: 8,
          boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          zIndex: 9999,
          fontWeight: 600,
          fontSize: 13,
          animation: 'fadeIn 0.2s ease',
        }}>
          <CheckCircle2 size={18} color="#34d399" />
          <span>{successToast}</span>
        </div>
      )}

      {/* Top Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 700, color: 'var(--text-main)', margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
            <CalendarIcon size={22} color="var(--primary)" /> Teams Calendar
          </h2>
          <p style={{ fontSize: 13, color: 'var(--text-subtle)', margin: '4px 0 0' }}>
            Schedule and join team syncs & video calls
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={() => setShowModal(true)}
            className="t-btn-primary"
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 16px', borderRadius: 8, cursor: 'pointer', fontWeight: 600 }}
          >
            <Plus size={16} /> Schedule Meeting
          </button>
        </div>
      </div>

      {errorMessage && (
        <div style={{ background: 'rgba(239, 68, 68, 0.12)', border: '1px solid rgba(239, 68, 68, 0.35)', color: '#f87171', fontSize: 13, padding: '10px 14px', borderRadius: 8, marginBottom: 16 }}>
          ⚠️ {errorMessage}
        </div>
      )}

      {/* Today's Scheduled Meetings Quick-Action Banner */}
      <div style={{
        background: 'linear-gradient(135deg, rgba(123, 104, 238, 0.15) 0%, rgba(30, 30, 36, 0.95) 100%)',
        border: '1px solid rgba(123, 104, 238, 0.35)',
        borderRadius: 10,
        padding: '14px 18px',
        marginBottom: 20,
        boxShadow: '0 4px 16px rgba(0, 0, 0, 0.3)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: todaysMeetings.length > 0 ? 12 : 0, flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 26,
              height: 26,
              borderRadius: '50%',
              background: 'rgba(123, 104, 238, 0.25)',
              color: 'var(--primary)',
            }}>
              <Clock size={15} />
            </span>
            <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-main)' }}>
              Today's Scheduled Syncs ({todaysMeetings.length})
            </span>
            <span style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
              • {new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, weekday: 'long', month: 'short', day: 'numeric' }).format(new Date())}
            </span>
          </div>
          {todaysMeetings.length === 0 && (
            <span style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
              No meetings scheduled for today yet. Use "+ Schedule Meeting" above to create one.
            </span>
          )}
        </div>

        {todaysMeetings.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 12 }}>
            {todaysMeetings.map(m => {
              const canDelete = Boolean(
                currentUser && (
                  m.organizer_id === currentUser.id ||
                  currentUser.role === 'admin' ||
                  currentUser.role === 'team_lead' ||
                  m.attendees?.some(a => a.id === currentUser.id || (a as any).employee_id === currentUser.id)
                )
              );
              const meetingStart = new Date(m.starts_at);
              const timeLabel = new Intl.DateTimeFormat('en-IN', {
                timeZone: TIME_ZONE,
                hour: 'numeric',
                minute: '2-digit',
                hour12: true,
              }).format(meetingStart);
              const totalCount = m.attendees.length + 1;

              return (
                <div
                  key={`today-${m.id}`}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #e2e8f0',
                    borderLeft: '4px solid var(--primary)',
                    borderRadius: 10,
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 10,
                    boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
                      <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {m.title}
                      </span>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setMeetingToDelete(m);
                          }}
                          title="Cancel Meeting"
                          style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 2, display: 'flex' }}
                          onMouseEnter={e => (e.currentTarget.style.color = '#ef4444')}
                          onMouseLeave={e => (e.currentTarget.style.color = '#94a3b8')}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#059669', fontSize: 12, fontWeight: 600 }}>
                      <Clock size={12} /> {timeLabel} ({m.duration_minutes >= 60 ? `${m.duration_minutes / 60}h` : `${m.duration_minutes}m`})
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 4 }}>
                      👥 {totalCount} Attendees {m.attendees.length > 0 ? `(${m.attendees.map(a => a.full_name || a.username).join(', ')})` : ''}
                    </div>
                  </div>

                  <button
                    onClick={() => setActiveMeetingCall(m)}
                    style={{
                      background: 'var(--primary-gradient)',
                      color: '#fff',
                      border: 'none',
                      borderRadius: 9999,
                      padding: '8px 14px',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      boxShadow: '0 2px 8px rgba(5, 150, 105, 0.3)',
                    }}
                  >
                    <Video size={13} /> Join Call ({totalCount} Teammates)
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Week Header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        background: 'var(--teams-sidebar)',
        padding: '12px 16px',
        borderRadius: '8px 8px 0 0',
        border: '1px solid var(--teams-border)',
        flexWrap: 'wrap',
        gap: 10,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <span style={{ fontWeight: 600, fontSize: 14 }}>
            {weekOffset === 0
              ? `Current Week (${new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, month: 'long', year: 'numeric' }).format(weekStart)})`
              : `Week of ${weekStart.toISOString().slice(0, 10)}`}
          </span>
          <div style={{ display: 'flex', gap: 4 }}>
            <button onClick={() => setWeekOffset(w => w - 1)} title="Previous Week" style={{ background: 'var(--teams-panel)', border: '1px solid var(--teams-border)', color: 'var(--text-main)', borderRadius: 4, padding: '4px 8px', cursor: 'pointer' }}>
              <ChevronLeft size={16} />
            </button>
            <button onClick={() => setWeekOffset(0)} style={{ background: 'var(--teams-panel)', border: '1px solid var(--teams-border)', color: 'var(--text-main)', borderRadius: 4, padding: '4px 10px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
              Today
            </button>
            <button onClick={() => setWeekOffset(w => w + 1)} title="Next Week" style={{ background: 'var(--teams-panel)', border: '1px solid var(--teams-border)', color: 'var(--text-main)', borderRadius: 4, padding: '4px 8px', cursor: 'pointer' }}>
              <ChevronRight size={16} />
            </button>
          </div>
        </div>

        {/* View Switcher: Work Week (5d) vs Full Week (7d) */}
        <div style={{ display: 'flex', gap: 4, background: 'var(--teams-panel)', padding: 3, borderRadius: 8 }}>
          <button
            onClick={() => setShowFullWeek(false)}
            style={{
              background: !showFullWeek ? 'var(--primary)' : 'transparent',
              color: !showFullWeek ? '#fff' : 'var(--text-subtle)',
              border: 'none',
              borderRadius: 6,
              padding: '4px 10px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            Work Week
          </button>
          <button
            onClick={() => setShowFullWeek(true)}
            style={{
              background: showFullWeek ? 'var(--primary)' : 'transparent',
              color: showFullWeek ? '#fff' : 'var(--text-subtle)',
              border: 'none',
              borderRadius: 6,
              padding: '4px 10px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            Full Week (7 Days)
          </button>
        </div>
      </div>

      {/* Responsive Calendar Grid with Horizontal & Vertical Scroll */}
      <div
        ref={scrollContainerRef}
        style={{
          overflowX: 'auto',
          overflowY: 'auto',
          maxHeight: 'calc(100vh - 220px)',
          WebkitOverflowScrolling: 'touch',
          border: '1px solid var(--teams-border)',
          borderTop: 'none',
          borderRadius: '0 0 8px 8px',
          background: 'var(--teams-sidebar)',
          position: 'relative',
        }}
      >
        <div style={{
          minWidth: showFullWeek ? 860 : 700,
          display: 'grid',
          gridTemplateColumns: `70px repeat(${daysList.length}, 1fr)`,
          background: 'var(--teams-sidebar)',
        }}>
          {/* Days Header Row with Sticky Positioning */}
          <div style={{
            position: 'sticky',
            top: 0,
            zIndex: 10,
            background: 'var(--teams-sidebar)',
            padding: 12,
            borderRight: '1px solid var(--teams-border)',
            borderBottom: '2px solid var(--teams-border)',
            textAlign: 'center',
            color: 'var(--text-subtle)',
            fontSize: 12,
            fontWeight: 600,
          }}>
            Time
          </div>
          {daysList.map((day, idx) => {
            const isToday = weekDateKeys[idx] === currentDateKey;
            return (
              <div
                key={day}
                style={{
                  position: 'sticky',
                  top: 0,
                  zIndex: 20,
                  background: isToday ? 'rgba(5, 150, 105, 0.12)' : 'var(--teams-sidebar)',
                  padding: 12,
                  borderRight: idx < daysList.length - 1 ? '1px solid var(--teams-border)' : 'none',
                  borderBottom: isToday ? '2px solid var(--primary)' : '2px solid var(--teams-border)',
                  textAlign: 'center',
                  fontWeight: 600,
                  fontSize: 13,
                  color: isToday ? 'var(--primary)' : 'var(--text-muted)',
                }}
              >
                {day} {new Date(`${weekDateKeys[idx]}T12:00:00Z`).getUTCDate()}
                {isToday && (
                  <span style={{
                    display: 'inline-block',
                    marginLeft: 6,
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: 'var(--primary)',
                    boxShadow: '0 0 8px var(--primary)',
                  }} />
                )}
              </div>
            );
          })}

          {/* Time Slots (Hour rows) */}
          {hoursToDisplay.map(hour => (
            <React.Fragment key={hour}>
              <div style={{
                padding: '16px 8px',
                borderRight: '1px solid var(--teams-border)',
                borderBottom: '1px solid var(--teams-border)',
                fontSize: 11,
                color: 'var(--text-subtle)',
                textAlign: 'right',
                fontWeight: hour === currentHour ? 700 : 500,
              }}>
                {formatHourLabel(hour)}
              </div>

              {daysList.map((_, dayIdx) => {
                const isToday = weekDateKeys[dayIdx] === currentDateKey;
                const matchedMeetings = meetings.filter(meeting => {
                  const startsAt = new Date(meeting.starts_at);
                  const meetingHour = getMeetingHour(startsAt);
                  return getDateKey(startsAt) === weekDateKeys[dayIdx] && meetingHour === hour;
                });

                return (
                  <div
                    key={dayIdx}
                    style={{
                      minHeight: 78,
                      borderRight: dayIdx < daysList.length - 1 ? '1px solid var(--teams-border)' : 'none',
                      borderBottom: '1px solid var(--teams-border)',
                      padding: 4,
                      position: 'relative',
                      background: isToday ? 'rgba(5, 150, 105, 0.04)' : 'transparent',
                    }}
                  >
                    {matchedMeetings.map(m => {
                      const canDelete = Boolean(
                        currentUser && (
                          m.organizer_id === currentUser.id ||
                          currentUser.role === 'admin' ||
                          currentUser.role === 'team_lead' ||
                          m.attendees?.some(a => a.id === currentUser.id || (a as any).employee_id === currentUser.id)
                        )
                      );
                      return (
                        <div key={m.id} style={{
                          background: 'rgba(123, 104, 238, 0.22)',
                          borderLeft: '3px solid var(--primary)',
                          borderRadius: 6,
                          padding: 8,
                          marginBottom: 4,
                          fontSize: 12,
                          boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
                          transition: 'transform 0.15s ease',
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                            <div style={{ fontWeight: 600, color: 'var(--text-main)', marginBottom: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {m.title}
                            </div>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setMeetingToDelete(m);
                                }}
                                title="Cancel Meeting"
                                style={{ background: 'none', border: 'none', color: '#888', cursor: 'pointer', padding: 2, display: 'flex' }}
                                onMouseEnter={e => (e.currentTarget.style.color = '#ef4444')}
                                onMouseLeave={e => (e.currentTarget.style.color = '#888')}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#c4b5fd', fontSize: 11, fontWeight: 500 }}>
                            <Clock size={11} /> {new Intl.DateTimeFormat('en-IN', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(m.starts_at))} ({m.duration_minutes >= 60 ? `${m.duration_minutes / 60}h` : `${m.duration_minutes}m`})
                          </div>
                          {m.attendees.length > 0 && (
                            <div style={{ color: 'var(--text-subtle)', fontSize: 10, marginTop: 3 }}>
                              With {m.attendees.map(attendee => attendee.full_name || attendee.username).join(', ')}
                            </div>
                          )}
                          <button
                            onClick={() => setActiveMeetingCall(m)}
                            style={{
                              marginTop: 6,
                              background: 'var(--primary)',
                              color: '#fff',
                              border: 'none',
                              borderRadius: 4,
                              padding: '5px 12px',
                              fontSize: 11,
                              fontWeight: 600,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              boxShadow: '0 2px 6px rgba(123, 104, 238, 0.4)',
                            }}
                          >
                            <Video size={11} /> Join Call
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* Schedule Modal */}
      <ScheduleMeetingModal
        isOpen={showModal}
        onClose={() => setShowModal(false)}
        onMeetingCreated={(meeting) => {
          setMeetings(prev => {
            if (prev.some(m => m.id === meeting.id)) return prev;
            return [...prev, meeting].sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime());
          });
          setSuccessToast(`Meeting "${meeting.title}" scheduled successfully!`);
          setTimeout(() => setSuccessToast(''), 4000);
        }}
      />

      {/* Video Call Modal */}
      {activeMeetingCall && (
        <VideoCallModal
          meetingId={activeMeetingCall.id}
          roomId={activeMeetingCall.id}
          roomName={activeMeetingCall.title}
          attendees={[
            ...activeMeetingCall.attendees,
            ...(activeMeetingCall.organizer_id
              ? [users.find(u => u.id === activeMeetingCall.organizer_id) || { id: activeMeetingCall.organizer_id, username: 'Organizer', full_name: 'Organizer' }]
              : []
            ),
          ]}
          isGroup={true}
          callType="video"
          isInitiator={currentUser?.id === activeMeetingCall.organizer_id}
          onClose={() => setActiveMeetingCall(null)}
        />
      )}

      {/* Cancel Meeting Confirmation Modal */}
      {meetingToDelete && (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(0, 0, 0, 0.75)',
          backdropFilter: 'blur(4px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 10000,
          padding: 20,
        }}>
          <div style={{
            background: 'var(--teams-sidebar, #1e1e24)',
            border: '1px solid rgba(239, 68, 68, 0.4)',
            borderRadius: 12,
            padding: 24,
            maxWidth: 420,
            width: '100%',
            boxShadow: '0 8px 32px rgba(0, 0, 0, 0.6)',
            animation: 'fadeIn 0.15s ease',
          }}>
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
                flexShrink: 0,
              }}>
                <Trash2 size={20} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-main)' }}>
                  Cancel Meeting?
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: 'var(--text-subtle)' }}>
                  This action cannot be undone.
                </p>
              </div>
            </div>

            <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5, margin: '0 0 20px' }}>
              Are you sure you want to cancel <strong style={{ color: 'var(--text-main)' }}>"{meetingToDelete.title}"</strong>?
              It will be removed from everyone's calendar immediately.
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setMeetingToDelete(null)}
                disabled={Boolean(deletingId)}
                style={{
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  color: '#ccc',
                  padding: '8px 16px',
                  borderRadius: 6,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Keep Meeting
              </button>
              <button
                type="button"
                onClick={confirmDeleteMeeting}
                disabled={Boolean(deletingId)}
                style={{
                  background: '#ef4444',
                  border: 'none',
                  color: '#fff',
                  padding: '8px 18px',
                  borderRadius: 6,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: deletingId ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                {deletingId ? 'Cancelling…' : 'Cancel Meeting'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
