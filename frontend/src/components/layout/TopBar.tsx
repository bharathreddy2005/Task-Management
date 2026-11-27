import React, { useState, useEffect, useRef } from 'react';
import { Search, LogOut, Bell, User } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useNotifications } from '../../context/NotificationContext';
import { GlobalSearchModal } from '../common/GlobalSearchModal';
import { TimelyHealthIcon } from '../common/TimelyHealthLogo';
import type { ActiveTab } from './AppShell';

const PAGE_TITLES: Record<ActiveTab, string> = {
  dashboard:     'Dashboard',
  tasks:         'Tasks',
  chat:          'Chat',
  teams:         'Teams',
  notifications: 'Notifications',
  profile:       'Profile',
  activity:      'Activity Feed',
  calendar:      'Calendar',
};

interface TopBarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
}

function getInitials(name: string) {
  return name.split(' ').map(p => p[0]).join('').toUpperCase().slice(0, 2);
}

const AV_COLORS = ['#059669', '#0284c7', '#0d9488', '#2563eb', '#10b981', '#0369a1'];

type PresenceStatus = 'available' | 'busy' | 'dnd' | 'away';

export const TopBar: React.FC<TopBarProps> = ({ activeTab, setActiveTab }) => {
  const { currentUser, logout } = useAuth();
  const { unreadCount } = useNotifications();
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [showPresenceMenu, setShowPresenceMenu] = useState(false);
  const [presence, setPresence] = useState<PresenceStatus>('available');
  const presenceRef = useRef<HTMLDivElement>(null);

  // Close presence dropdown on outside click
  useEffect(() => {
    if (!showPresenceMenu) return;
    const handler = (e: MouseEvent) => {
      if (presenceRef.current && !presenceRef.current.contains(e.target as Node)) {
        setShowPresenceMenu(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [showPresenceMenu]);

  const avColor = AV_COLORS[(currentUser?.id ?? 0) % AV_COLORS.length];
  const initials = currentUser ? getInitials(currentUser.full_name || currentUser.username) : '?';

  const getStatusDot = (st: PresenceStatus) => {
    switch (st) {
      case 'available': return <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#3db77f', display: 'inline-block' }} />;
      case 'busy':      return <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#e05f5f', display: 'inline-block' }} />;
      case 'dnd':       return <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#e05f5f', display: 'inline-block', outline: '2px solid #fff' }} />;
      case 'away':      return <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#f0a732', display: 'inline-block' }} />;
    }
  };

  return (
    <>
      <header className="topbar">
        {/* Page title */}
        <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-main)', minWidth: 100, letterSpacing: '-0.02em' }}>
          {PAGE_TITLES[activeTab]}
        </span>

        {/* Global Search bar */}
        <div
          className="topbar-search"
          style={{ marginLeft: 8, cursor: 'pointer' }}
          onClick={() => setShowSearchModal(true)}
        >
          <Search size={14} color="#059669" />
          <input
            placeholder="Search tasks, teams, messages… (Ctrl+K)"
            readOnly
            style={{ cursor: 'pointer' }}
          />
        </div>

        {/* Timely Health AI status indicator pill */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '5px 14px',
          borderRadius: 9999,
          background: 'rgba(5, 150, 105, 0.08)',
          border: '1px solid rgba(5, 150, 105, 0.25)',
          color: '#047857',
          fontSize: 12,
          fontWeight: 600,
          letterSpacing: '-0.01em',
          userSelect: 'none',
        }}>
          <TimelyHealthIcon size={18} />
          <span style={{ color: '#047857', fontWeight: 700 }}>Timely Health AI</span>
          <span style={{ color: '#059669', fontSize: 10, background: 'rgba(5, 150, 105, 0.15)', padding: '2px 8px', borderRadius: 9999, fontWeight: 700 }}>ACTIVE</span>
        </div>

        <div style={{ flex: 1 }} />

        {/* Notifications bell with badge */}
        <button
          onClick={() => setActiveTab('notifications')}
          style={{ position: 'relative', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', padding: 6, borderRadius: 6 }}
          onMouseEnter={e => (e.currentTarget.style.background = 'var(--teams-hover)')}
          onMouseLeave={e => (e.currentTarget.style.background = 'none')}
          title="Notifications"
        >
          <Bell size={18} />
          {unreadCount > 0 && (
            <span style={{
              position: 'absolute', top: 2, right: 2,
              minWidth: 16, height: 16, borderRadius: 8,
              background: '#e05f5f', color: '#fff',
              fontSize: 10, fontWeight: 700,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: '0 3px', lineHeight: 1,
              boxShadow: '0 0 0 2px var(--teams-bg)',
            }}>
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          )}
        </button>

        {/* User avatar + Presence badge */}
        <div ref={presenceRef} style={{ position: 'relative' }}>
          <div
            onClick={() => setShowPresenceMenu(!showPresenceMenu)}
            style={{
              width: 30, height: 30,
              borderRadius: '50%',
              background: avColor,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 12, fontWeight: 700, color: '#fff',
              cursor: 'pointer',
              position: 'relative',
            }}
            title={`${currentUser?.full_name || currentUser?.username} (${presence})`}
          >
            {initials}
            <div style={{ position: 'absolute', bottom: -1, right: -1, background: 'var(--teams-sidebar)', padding: 1, borderRadius: '50%' }}>
              {getStatusDot(presence)}
            </div>
          </div>

          {/* Status presence dropdown */}
          {showPresenceMenu && (
            <div style={{
              position: 'absolute',
              top: 38,
              right: 0,
              width: 180,
              background: '#ffffff',
              border: '1px solid #e2e8f0',
              borderRadius: 10,
              boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
              zIndex: 1100,
              padding: '6px 0',
            }}>
              <div style={{ padding: '6px 12px', fontSize: 11, fontWeight: 700, color: 'var(--text-subtle)', textTransform: 'uppercase' }}>
                Set Status
              </div>
              <button
                onClick={() => { setPresence('available'); setShowPresenceMenu(false); }}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 12px', background: 'none', border: 'none', color: 'var(--text-main)', fontSize: 13, cursor: 'pointer', textAlign: 'left', fontWeight: 500 }}
                onMouseEnter={e => (e.currentTarget.style.background = '#f8fafc')}
                onMouseLeave={e => (e.currentTarget.style.background = 'none')}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#059669' }} /> Available
              </button>
              <button
                onClick={() => { setPresence('busy'); setShowPresenceMenu(false); }}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 12px', background: 'none', border: 'none', color: 'var(--text-main)', fontSize: 13, cursor: 'pointer', textAlign: 'left', fontWeight: 500 }}
                onMouseEnter={e => (e.currentTarget.style.background = '#f8fafc')}
                onMouseLeave={e => (e.currentTarget.style.background = 'none')}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#e11d48' }} /> Busy
              </button>
              <button
                onClick={() => { setPresence('dnd'); setShowPresenceMenu(false); }}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 12px', background: 'none', border: 'none', color: 'var(--text-main)', fontSize: 13, cursor: 'pointer', textAlign: 'left', fontWeight: 500 }}
                onMouseEnter={e => (e.currentTarget.style.background = '#f8fafc')}
                onMouseLeave={e => (e.currentTarget.style.background = 'none')}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#e11d48' }} /> Do not disturb
              </button>
              <button
                onClick={() => { setPresence('away'); setShowPresenceMenu(false); }}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 12px', background: 'none', border: 'none', color: 'var(--text-main)', fontSize: 13, cursor: 'pointer', textAlign: 'left', fontWeight: 500 }}
                onMouseEnter={e => (e.currentTarget.style.background = '#f8fafc')}
                onMouseLeave={e => (e.currentTarget.style.background = 'none')}
              >
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#d97706' }} /> Be right back / Away
              </button>
              <div style={{ height: 1, background: '#e2e8f0', margin: '4px 0' }} />
              <button
                onClick={() => { setActiveTab('profile'); setShowPresenceMenu(false); }}
                style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '7px 12px', background: 'none', border: 'none', color: 'var(--text-main)', fontSize: 13, cursor: 'pointer', textAlign: 'left', fontWeight: 600 }}
                onMouseEnter={e => (e.currentTarget.style.background = '#f8fafc')}
                onMouseLeave={e => (e.currentTarget.style.background = 'none')}
              >
                <User size={14} color="#059669" /> Profile Settings
              </button>
            </div>
          )}
        </div>

        {/* Logout */}
        <button
          onClick={logout}
          title="Sign out"
          style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: 'var(--text-subtle)', display: 'flex', alignItems: 'center',
            padding: 6, borderRadius: 6,
          }}
          onMouseEnter={e => { (e.currentTarget as HTMLButtonElement).style.color = 'var(--red)'; }}
          onMouseLeave={e => { (e.currentTarget as HTMLButtonElement).style.color = 'var(--text-subtle)'; }}
        >
          <LogOut size={16} />
        </button>
      </header>

      {/* Floating Global Search Command Palette */}
      {showSearchModal && <GlobalSearchModal onClose={() => setShowSearchModal(false)} setActiveTab={setActiveTab} />}
    </>
  );
};
