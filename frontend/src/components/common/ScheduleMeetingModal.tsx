import React, { useState, useEffect, useRef } from 'react';
import { Calendar, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { apiService } from '../../services/api';
import type { CalendarMeeting } from '../../types';

interface ScheduleMeetingModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTitle?: string;
  initialAttendeeIds?: number[];
  onMeetingCreated?: (meeting: CalendarMeeting) => void;
}

function getLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getDefaultMeetingTime(): string {
  const now = new Date();
  const currentMinutes = now.getMinutes();
  const remainder = currentMinutes % 15;
  const addMinutes = remainder === 0 ? 15 : 15 - remainder;
  now.setMinutes(currentMinutes + addMinutes);
  now.setSeconds(0);
  const hours = String(now.getHours()).padStart(2, '0');
  const mins = String(now.getMinutes()).padStart(2, '0');
  return `${hours}:${mins}`;
}

const DURATION_PRESETS = [15, 30, 45, 60];

export const ScheduleMeetingModal: React.FC<ScheduleMeetingModalProps> = ({
  isOpen,
  onClose,
  initialTitle = '',
  initialAttendeeIds = [],
  onMeetingCreated,
}) => {
  const { users, currentUser } = useAuth();
  const [title, setTitle] = useState(initialTitle);
  const [date, setDate] = useState(() => getLocalDateKey(new Date()));
  const [time, setTime] = useState(getDefaultMeetingTime);
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [attendeeIds, setAttendeeIds] = useState<number[]>(initialAttendeeIds);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const prevIsOpen = useRef(false);

  useEffect(() => {
    if (isOpen && !prevIsOpen.current) {
      setTitle(initialTitle);
      setDate(getLocalDateKey(new Date()));
      setTime(getDefaultMeetingTime());
      setDurationMinutes(30);
      const defaultAttendees = initialAttendeeIds.length > 0
        ? initialAttendeeIds.filter(id => id !== currentUser?.id)
        : users.filter(u => u.id !== currentUser?.id).map(u => u.id);
      setAttendeeIds(defaultAttendees);
      setErrorMessage('');
    }
    prevIsOpen.current = isOpen;
  }, [isOpen, initialTitle, initialAttendeeIds, currentUser?.id, users]);

  if (!isOpen) return null;

  const setTimeToNow = () => {
    const now = new Date();
    const hours = String(now.getHours()).padStart(2, '0');
    const mins = String(now.getMinutes()).padStart(2, '0');
    setTime(`${hours}:${mins}`);
    setDate(getLocalDateKey(now));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMessage('Please enter a meeting title.');
      return;
    }
    if (!currentUser) {
      setErrorMessage('You must be logged in to schedule a meeting.');
      return;
    }
    if (!date || !time) {
      setErrorMessage('Please select date and start time.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');

    try {
      const [year, month, day] = date.split('-').map(Number);
      const [hours, minutes] = time.split(':').map(Number);
      const startDate = new Date(year, month - 1, day, hours, minutes, 0);

      const meeting = await apiService.createMeeting({
        title: title.trim(),
        starts_at: startDate.toISOString(),
        duration_minutes: durationMinutes,
        attendee_ids: attendeeIds,
      });

      if (onMeetingCreated) {
        onMeetingCreated(meeting);
      }
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Could not schedule meeting. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const otherTeamMembers = users.filter(user => user.id !== currentUser?.id);

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0, 0, 0, 0.7)',
      backdropFilter: 'blur(4px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 10000,
      padding: 16,
    }}>
      <div style={{
        background: 'var(--teams-sidebar, #1e1e24)',
        border: '1px solid var(--teams-border, rgba(255, 255, 255, 0.12))',
        borderRadius: 12,
        width: 480,
        maxWidth: '100%',
        maxHeight: '90vh',
        overflowY: 'auto',
        padding: 24,
        boxShadow: '0 16px 48px rgba(0, 0, 0, 0.6)',
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#fff', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Calendar size={19} color="var(--primary, #7b68ee)" /> Schedule Teams Meeting
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: 'none', color: '#888', cursor: 'pointer', padding: 4 }}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted, #aaa)', display: 'block', marginBottom: 5 }}>
              Meeting Title <span style={{ color: '#ef4444' }}>*</span>
            </label>
            <input
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="e.g. Design Sync / Sprint Review"
              required
              style={{
                width: '100%',
                boxSizing: 'border-box',
                background: 'var(--teams-panel, #25242b)',
                border: '1px solid var(--teams-border, rgba(255, 255, 255, 0.12))',
                color: '#fff',
                padding: '9px 12px',
                borderRadius: 7,
                fontSize: 13.5,
                outline: 'none',
              }}
              autoFocus
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted, #aaa)', display: 'block', marginBottom: 5 }}>
                Date
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={e => setDate(e.target.value)}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  background: 'var(--teams-panel, #25242b)',
                  border: '1px solid var(--teams-border, rgba(255, 255, 255, 0.12))',
                  color: '#fff',
                  padding: '8px 10px',
                  borderRadius: 7,
                  fontSize: 13,
                  outline: 'none',
                }}
              />
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted, #aaa)' }}>
                  Start Time
                </label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    onClick={setTimeToNow}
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
                    Now
                  </button>
                  <span style={{ color: '#555', fontSize: 11 }}>•</span>
                  <button
                    type="button"
                    onClick={() => setTime('18:30')}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: time === '18:30' ? '#38bdf8' : 'var(--primary, #7b68ee)',
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0,
                    }}
                    title="Set to 6:30 PM (Evening)"
                  >
                    6:30 PM
                  </button>
                </div>
              </div>
              <input
                type="time"
                required
                value={time}
                onChange={e => setTime(e.target.value)}
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  background: 'var(--teams-panel, #25242b)',
                  border: '1px solid var(--teams-border, rgba(255, 255, 255, 0.12))',
                  color: '#fff',
                  padding: '8px 10px',
                  borderRadius: 7,
                  fontSize: 13,
                  outline: 'none',
                }}
              />
              {/* 12-Hour AM/PM Helper with quick switch */}
              {time && (
                <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
                  <span style={{ color: '#c4b5fd', fontWeight: 600 }}>
                    🔔 {(() => {
                      const [h, m] = time.split(':').map(Number);
                      if (isNaN(h) || isNaN(m)) return time;
                      const period = h >= 12 ? 'PM' : 'AM';
                      const displayH = h % 12 === 0 ? 12 : h % 12;
                      return `${displayH}:${String(m).padStart(2, '0')} ${period} (${h < 12 ? 'Morning' : (h < 17 ? 'Afternoon' : 'Evening')})`;
                    })()}
                  </span>
                  {(() => {
                    const [h, m] = time.split(':').map(Number);
                    if (isNaN(h) || isNaN(m)) return null;
                    if (h < 12) {
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            const pmHour = String(h + 12).padStart(2, '0');
                            setTime(`${pmHour}:${String(m).padStart(2, '0')}`);
                          }}
                          style={{
                            background: 'rgba(123, 104, 238, 0.2)',
                            border: '1px solid var(--primary, #7b68ee)',
                            color: '#c4b5fd',
                            borderRadius: 4,
                            padding: '1px 5px',
                            fontSize: 10.5,
                            cursor: 'pointer',
                          }}
                          title="Switch to Evening (PM)"
                        >
                          To PM 🌙
                        </button>
                      );
                    } else {
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            const amHour = String(h - 12).padStart(2, '0');
                            setTime(`${amHour}:${String(m).padStart(2, '0')}`);
                          }}
                          style={{
                            background: 'rgba(255, 255, 255, 0.08)',
                            border: '1px solid rgba(255,255,255,0.15)',
                            color: '#bbb',
                            borderRadius: 4,
                            padding: '1px 5px',
                            fontSize: 10.5,
                            cursor: 'pointer',
                          }}
                          title="Switch to Morning (AM)"
                        >
                          To AM ☀️
                        </button>
                      );
                    }
                  })()}
                </div>
              )}
            </div>
          </div>

          <div>
            <label style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-muted, #aaa)', display: 'block', marginBottom: 6 }}>
              Duration
            </label>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              {DURATION_PRESETS.map(mins => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setDurationMinutes(mins)}
                  style={{
                    flex: 1,
                    padding: '6px 0',
                    borderRadius: 6,
                    border: durationMinutes === mins ? '1.5px solid var(--primary, #7b68ee)' : '1px solid var(--teams-border, rgba(255, 255, 255, 0.12))',
                    background: durationMinutes === mins ? 'rgba(123, 104, 238, 0.25)' : 'var(--teams-panel, #25242b)',
                    color: durationMinutes === mins ? '#fff' : 'var(--text-subtle, #888)',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  {mins}m
                </button>
              ))}
            </div>
            <input
              type="number"
              min={5}
              max={480}
              step={5}
              value={durationMinutes}
              onChange={e => setDurationMinutes(Number(e.target.value))}
              style={{
                width: '100%',
                boxSizing: 'border-box',
                background: 'var(--teams-panel, #25242b)',
                border: '1px solid var(--teams-border, rgba(255, 255, 255, 0.12))',
                color: '#fff',
                padding: '7px 10px',
                borderRadius: 6,
                fontSize: 12.5,
                outline: 'none',
              }}
            />
          </div>

          <fieldset style={{
            border: '1px solid var(--teams-border, rgba(255, 255, 255, 0.12))',
            borderRadius: 8,
            padding: 12,
            display: 'grid',
            gap: 8,
            maxHeight: 160,
            overflowY: 'auto',
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <legend style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted, #aaa)', padding: '0 6px' }}>
                Invite Attendees ({attendeeIds.length} of {otherTeamMembers.length} selected)
              </legend>
              <button
                type="button"
                onClick={() => {
                  const allIds = otherTeamMembers.map(u => u.id);
                  if (attendeeIds.length === allIds.length) {
                    setAttendeeIds([]);
                  } else {
                    setAttendeeIds(allIds);
                  }
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--primary, #7b68ee)',
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: '2px 4px',
                }}
              >
                {attendeeIds.length === otherTeamMembers.length ? 'Deselect All' : 'Select All Team'}
              </button>
            </div>
            {otherTeamMembers.map(user => (
              <label key={user.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-main, #fff)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={attendeeIds.includes(user.id)}
                  onChange={event => setAttendeeIds(previous => event.target.checked
                    ? [...previous, user.id]
                    : previous.filter(id => id !== user.id))}
                  style={{ accentColor: 'var(--primary, #7b68ee)', cursor: 'pointer' }}
                />
                <span style={{ fontWeight: 500 }}>{user.full_name || user.username}</span>
                <span style={{ fontSize: 11, color: 'var(--text-subtle, #888)' }}>(@{user.username})</span>
              </label>
            ))}
            <span style={{ fontSize: 11, color: 'var(--text-subtle, #888)', marginTop: 2 }}>
              You are automatically included as the organizer (total: {attendeeIds.length + 1} participants).
            </span>
          </fieldset>

          {errorMessage && (
            <div role="alert" style={{
              background: 'rgba(239, 68, 68, 0.12)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              color: '#f87171',
              fontSize: 12.5,
              padding: '8px 12px',
              borderRadius: 6,
            }}>
              ⚠️ {errorMessage}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost"
              style={{ padding: '8px 16px', borderRadius: 7 }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="t-btn-primary"
              style={{ padding: '8px 20px', borderRadius: 7, fontWeight: 600 }}
            >
              {isSubmitting ? 'Scheduling...' : 'Schedule Meeting'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
