import React from 'react';
import { Search, Bell, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTasks } from '../../context/TaskContext';
import { useNotifications } from '../../context/NotificationContext';
import type { ActiveTab } from './Sidebar';

interface HeaderProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
}

export const Header: React.FC<HeaderProps> = ({ activeTab, setActiveTab }) => {
  const { currentUser, logout } = useAuth();
  const { filterSearch, setFilterSearch } = useTasks();
  const { unreadCount } = useNotifications();

  const titles: Record<ActiveTab, string> = {
    dashboard: 'Dashboard Overview',
    tasks: 'Tasks & Sprint Board',
    chat: 'Chat Workspace & Copilot',
    teams: 'Teams & Departments',
    notifications: 'Notifications Center',
    profile: 'User Profile & Settings',
  };

  return (
    <header style={{
      height: '64px',
      borderBottom: '1px solid var(--border-glass)',
      background: 'rgba(15, 23, 42, 0.7)',
      backdropFilter: 'blur(12px)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: '0 24px',
    }}>
      {/* Title */}
      <div>
        <h1 style={{ fontSize: '1.2rem', fontWeight: 700, color: '#fff' }}>{titles[activeTab]}</h1>
      </div>

      {/* Center Search */}
      <div style={{
        position: 'relative',
        width: '320px',
      }}>
        <Search size={16} color="var(--text-muted)" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
        <input
          type="text"
          placeholder="Search tasks, teams, messages..."
          value={filterSearch}
          onChange={(e) => setFilterSearch(e.target.value)}
          style={{
            width: '100%',
            padding: '8px 12px 8px 36px',
            background: 'rgba(255, 255, 255, 0.05)',
            border: '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-sm)',
            color: '#fff',
            fontSize: '0.85rem',
            outline: 'none',
          }}
        />
      </div>

      {/* Right Controls */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>


        {/* Notification Bell */}
        <button
          onClick={() => setActiveTab('notifications')}
          style={{
            position: 'relative',
            background: 'rgba(255, 255, 255, 0.05)',
            border: '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-sm)',
            width: '36px',
            height: '36px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: 'var(--text-muted)',
          }}
        >
          <Bell size={18} />
          {unreadCount > 0 && (
            <span style={{
              position: 'absolute',
              top: '-4px',
              right: '-4px',
              width: '10px',
              height: '10px',
              borderRadius: '50%',
              background: 'var(--accent-rose)',
            }} />
          )}
        </button>

        {/* Logout Button */}
        <button
          onClick={logout}
          title="Sign out"
          style={{
            background: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.2)',
            borderRadius: 'var(--radius-sm)',
            width: '36px',
            height: '36px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: '#f87171',
          }}
        >
          <LogOut size={16} />
        </button>

        {/* User Avatar */}
        <div 
          onClick={() => setActiveTab('profile')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            cursor: 'pointer',
            padding: '4px 8px',
            borderRadius: 'var(--radius-sm)',
            transition: 'var(--transition)',
          }}
        >
          <div style={{
            width: '34px',
            height: '34px',
            borderRadius: '50%',
            background: 'var(--primary-gradient)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontWeight: 700,
            fontSize: '0.9rem',
            color: '#fff',
            position: 'relative',
          }}>
            {currentUser?.username.charAt(0).toUpperCase() || 'U'}
            <span style={{
              position: 'absolute',
              bottom: '0',
              right: '0',
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: currentUser?.is_online ? 'var(--accent-emerald)' : 'var(--text-subtle)',
              border: '2px solid #0b0f19',
            }} />
          </div>
        </div>
      </div>
    </header>
  );
};
