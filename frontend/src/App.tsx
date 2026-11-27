import './index.css';
import { AppShell } from './components/layout/AppShell';
import { AuthProvider } from './context/AuthContext';
import { TaskProvider } from './context/TaskContext';
import { ChatProvider } from './context/ChatContext';
import { NotificationProvider } from './context/NotificationContext';

export default function App() {
  return (
    <AuthProvider>
      <TaskProvider>
        <NotificationProvider>
          <ChatProvider>
            <AppShell />
          </ChatProvider>
        </NotificationProvider>
      </TaskProvider>
    </AuthProvider>
  );
}
