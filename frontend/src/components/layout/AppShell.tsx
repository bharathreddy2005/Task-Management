import React, { useState, useEffect } from 'react';
import { NavRail } from './NavRail';
import { ContextPanel } from './ContextPanel';
import { TopBar } from './TopBar';
import { DashboardPage } from '../../pages/DashboardPage';
import { TasksPage } from '../../pages/TasksPage';
import { ChatPage } from '../../pages/ChatPage';
import { TeamsPage } from '../../pages/TeamsPage';
import { NotificationsPage } from '../../pages/NotificationsPage';
import { ProfilePage } from '../../pages/ProfilePage';
import { ActivityPage } from '../../pages/ActivityPage';
import { CalendarPage } from '../../pages/CalendarPage';
import { LoginPage } from '../../pages/LoginPage';
import { useAuth } from '../../context/AuthContext';
import { useChat } from '../../context/ChatContext';
import { CreateTaskModal } from '../common/CreateTaskModal';
import { IncomingCallBanner } from '../common/IncomingCallBanner';
import { VideoCallModal } from '../common/VideoCallModal';
import { ToastContainer } from '../common/ToastContainer';

export type ActiveTab = 'dashboard' | 'tasks' | 'chat' | 'teams' | 'notifications' | 'profile' | 'activity' | 'calendar';

export const AppShell: React.FC = () => {
  const { isAuthenticated, isLoading } = useAuth();
  const { incomingCall, acceptCall, activeCall, endCall, mobileDrawerOpen, setMobileDrawerOpen } = useChat();
  const [activeTab, setActiveTab] = useState<ActiveTab>('chat');
  const [showCreateTask, setShowCreateTask] = useState(false);
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' ? window.innerWidth <= 1024 : false);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth <= 1024);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  if (isLoading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: '#1b1a1a' }}>
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
          {[0,1,2].map(i => (
            <div key={i} className="typing-dot" style={{ animationDelay: `${i*0.2}s` }} />
          ))}
        </div>
      </div>
    );
  }

  if (!isAuthenticated) return <LoginPage />;

  const inChatTab = activeTab === 'chat';

  const renderPage = () => {
    switch (activeTab) {
      case 'dashboard':    return <DashboardPage setActiveTab={setActiveTab} openCreateTaskModal={() => setShowCreateTask(true)} />;
      case 'tasks':        return <TasksPage openCreateTaskModal={() => setShowCreateTask(true)} openChatPage={() => setActiveTab('chat')} />;
      case 'chat':         return <ChatPage setActiveTab={setActiveTab} openCreateTaskModal={() => setShowCreateTask(true)} />;
      case 'teams':        return <TeamsPage />;
      case 'notifications':return <NotificationsPage setActiveTab={setActiveTab} />;
      case 'profile':      return <ProfilePage />;
      case 'activity':     return <ActivityPage setActiveTab={setActiveTab} />;
      case 'calendar':     return <CalendarPage />;
      default:             return null;
    }
  };

  const shellClassName = `app-shell ${isMobile ? 'is-mobile' : 'is-desktop'}`;

  return (
    <div className={shellClassName}>
      {/* Icon Rail (left rail on desktop, bottom navigation on mobile) */}
      <NavRail activeTab={activeTab} setActiveTab={setActiveTab} />

      {/* Context Panel (desktop docked view) */}
      {inChatTab && !isMobile && <ContextPanel />}

      {/* Mobile Context Drawer (slide-over channels & DMs list for mobile) */}
      {inChatTab && isMobile && mobileDrawerOpen && (
        <div className="mobile-drawer-overlay">
          <div className="mobile-drawer-backdrop" onClick={() => setMobileDrawerOpen(false)} />
          <div className="mobile-drawer-content">
            <ContextPanel />
          </div>
        </div>
      )}

      {/* Main content area (always visible so Chat header & calling controls never disappear) */}
      <div className="main-area">
        {/* Top bar - hidden for chat (it has its own header with calling controls) */}
        {!inChatTab && <TopBar activeTab={activeTab} setActiveTab={setActiveTab} />}

        {/* Page content */}
        {inChatTab ? (
          renderPage()
        ) : (
          <div className="main-content-scroll">
            {renderPage()}
          </div>
        )}
      </div>

      {showCreateTask && <CreateTaskModal isOpen={showCreateTask} onClose={() => setShowCreateTask(false)} />}

      {/* Global Incoming Call Banner (rings and displays on any tab) */}
      <IncomingCallBanner onAccept={(call) => {
        const toAccept = call || incomingCall;
        if (toAccept) {
          acceptCall(toAccept);
          setActiveTab('chat');
        }
      }} />

      {/* Global Video & Voice Call Modal */}
      {activeCall && (
        <VideoCallModal
          roomId={activeCall.room.id}
          roomName={activeCall.room.name}
          isGroup={activeCall.room.is_group}
          callType={activeCall.type}
          isInitiator={activeCall.isInitiator ?? false}
          autoShareScreen={activeCall.autoShareScreen ?? false}
          onClose={endCall}
        />
      )}

      {/* Global Real-time Floating Toast Notifications */}
      <ToastContainer setActiveTab={setActiveTab} />
    </div>
  );
};
