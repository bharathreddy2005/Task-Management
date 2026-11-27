import React from 'react';
import { LayoutDashboard, CheckSquare, MessageSquare, Users, Bell, User } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useNotifications } from '../../context/NotificationContext';
import { TimelyHealthIcon } from '../common/TimelyHealthLogo';

export type ActiveTab = 'dashboard' | 'tasks' | 'chat' | 'teams' | 'notifications' | 'profile';

interface NavItem {
  id: ActiveTab;
  label: string;
  icon: LucideIcon;
  badge?: number;
}

interface SidebarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ activeTab, setActiveTab }) => {
  const { unreadCount } = useNotifications();

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'tasks', label: 'Tasks Board', icon: CheckSquare },
    { id: 'chat', label: 'Chat Workspace', icon: MessageSquare },
    { id: 'teams', label: 'Teams', icon: Users },
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unreadCount },
    { id: 'profile', label: 'Profile', icon: User },
  ];

  return (
    <aside style={{
      width: '240px',
      background: 'rgba(15, 23, 42, 0.95)',
      borderRight: '1px solid var(--border-glass)',
      display: 'flex',
      flexDirection: 'column',
      padding: '20px 14px',
      gap: '24px',
      userSelect: 'none',
    }}>
      {/* Brand Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '0 8px' }}>
        <div style={{
          width: '38px',
          height: '38px',
          borderRadius: '12px',
          background: 'rgba(20, 29, 48, 0.9)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: '1px solid rgba(0, 168, 150, 0.4)',
          boxShadow: '0 0 16px rgba(0, 168, 150, 0.35)',
          padding: 3,
        }}>
          <TimelyHealthIcon size={30} />
        </div>
        <div>
          <h2 style={{ fontSize: '1.05rem', fontWeight: 800, color: '#fff', letterSpacing: '-0.02em', margin: 0 }}>
            <span style={{ color: '#0072ce' }}>TIMELY</span> <span style={{ color: '#00a896' }}>HEALTH</span>
          </h2>
          <span style={{ fontSize: '0.72rem', color: '#9aa5b8', fontStyle: 'italic', fontFamily: "'Caveat', cursive, sans-serif" }}>
            Connecting Communities...
          </span>
        </div>
      </div>

      {/* Navigation Links */}
      <nav style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1 }}>
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 14px',
                borderRadius: 'var(--radius-sm)',
                border: 'none',
                background: isActive ? 'var(--primary-light)' : 'transparent',
                color: isActive ? '#fff' : 'var(--text-muted)',
                fontWeight: isActive ? 600 : 500,
                fontSize: '0.9rem',
                cursor: 'pointer',
                transition: 'var(--transition)',
                textAlign: 'left',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <Icon size={18} color={isActive ? 'var(--primary)' : 'var(--text-muted)'} />
                <span>{item.label}</span>
              </div>
              {item.badge !== undefined && item.badge > 0 && (
                <span style={{
                  background: 'var(--accent-rose)',
                  color: '#fff',
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  padding: '2px 8px',
                  borderRadius: 'var(--radius-full)',
                }}>
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Footer Info */}
      <div style={{
        padding: '12px',
        borderRadius: 'var(--radius-sm)',
        background: 'rgba(255, 255, 255, 0.03)',
        border: '1px solid var(--border-glass)',
        fontSize: '0.75rem',
        color: 'var(--text-subtle)',
        textAlign: 'center',
      }}>
        Timely Health Workspace • Connected to API
      </div>
    </aside>
  );
};
