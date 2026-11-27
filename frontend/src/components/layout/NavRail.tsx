import React from 'react';
import { LayoutDashboard, CheckSquare, MessageSquare, Users, Bell, User, Calendar } from 'lucide-react';
import { useNotifications } from '../../context/NotificationContext';
import { TimelyHealthIcon } from '../common/TimelyHealthLogo';
import type { ActiveTab } from './AppShell';

interface NavRailProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
}

const items = [
  { id: 'activity'      as ActiveTab, icon: Bell,            label: 'Activity'       },
  { id: 'chat'          as ActiveTab, icon: MessageSquare,   label: 'Chat'           },
  { id: 'teams'         as ActiveTab, icon: Users,           label: 'Teams'          },
  { id: 'calendar'      as ActiveTab, icon: Calendar,        label: 'Calendar'       },
  { id: 'tasks'         as ActiveTab, icon: CheckSquare,     label: 'Tasks / Planner'},
  { id: 'dashboard'     as ActiveTab, icon: LayoutDashboard, label: 'Dashboard'      },
];

export const NavRail: React.FC<NavRailProps> = ({ activeTab, setActiveTab }) => {
  const { unreadCount } = useNotifications();

  return (
    <aside className="nav-rail">
      {/* Timely Health Brand Logo */}
      <div
        className="nav-brand-logo"
        style={{
          width: 44,
          height: 44,
          borderRadius: 14,
          background: 'linear-gradient(135deg, rgba(5, 150, 105, 0.12) 0%, rgba(2, 132, 199, 0.10) 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: 16,
          boxShadow: '0 2px 10px rgba(5, 150, 105, 0.15)',
          border: '1px solid rgba(5, 150, 105, 0.3)',
          cursor: 'pointer',
          transition: 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)',
          padding: 4,
        }}
        onClick={() => setActiveTab('dashboard')}
        title="Timely Health — Connecting Communities..."
      >
        <TimelyHealthIcon size={34} />
      </div>

      <div className="nav-divider" style={{ width: 32, height: 1, background: '#e2e8f0', margin: '2px 0 10px' }} />

      {/* Nav items */}
      {items.map(({ id, icon: Icon, label }) => {
        const isActive = activeTab === id;
        // Show unread badge on the Activity (bell) icon
        const hasBadge = id === 'activity' && unreadCount > 0;
        return (
          <button
            key={id}
            className={`rail-item ${isActive ? 'active' : ''}`}
            onClick={() => setActiveTab(id)}
            title={label}
          >
            <Icon size={20} />
            {hasBadge && (
              <span className="rail-badge" style={{
                position: 'absolute',
                top: 4,
                right: 4,
                minWidth: 16,
                height: 16,
                padding: '0 4px',
                borderRadius: 8,
                background: '#25d366',
                color: '#fff',
                fontSize: 10,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1.5px solid var(--teams-sidebar)',
                boxShadow: '0 0 8px rgba(37, 211, 102, 0.4)',
              }}>
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
            <span className="rail-label">{label}</span>
            <span className="rail-tooltip">{label}</span>
          </button>
        );
      })}

      {/* Profile at bottom */}
      <div className="nav-spacer" style={{ flex: 1 }} />
      <button
        className={`rail-item ${activeTab === 'profile' ? 'active' : ''}`}
        onClick={() => setActiveTab('profile')}
        title="Profile"
      >
        <User size={20} />
        <span className="rail-label">Profile</span>
        <span className="rail-tooltip">Profile</span>
      </button>
    </aside>
  );
};
