import React, { createContext, useContext, useState, useEffect } from 'react';
import type { User } from '../types';
import { apiService, authService, tokenStorage } from '../services/api';

interface AuthContextType {
  currentUser: User | null;
  users: User[];
  setCurrentUser: (user: User) => void;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUsers: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);

  const fetchUsers = async () => {
    try {
      const data = await apiService.getUsers();
      setUsers(data);
    } catch (err) {
      console.error('Failed to load users', err);
    }
  };

  // On mount: check if we already have a token and restore session
  useEffect(() => {
    const restoreSession = async () => {
      setIsLoading(true);
      const token = tokenStorage.get();
      if (token) {
        try {
          const me = await authService.getMe();
          const user: User = {
            id: me.id,
            username: (me as any).username,
            full_name: (me as any).full_name || (me as any).username,
            email: (me as any).email,
            role: (me as any).role,
            is_online: (me as any).is_online ?? true,
            is_ai_agent: (me as any).is_ai_agent ?? false,
          };
          setCurrentUser(user);
          setIsAuthenticated(true);
          await fetchUsers();
        } catch {
          // Token expired or invalid
          tokenStorage.clear();
        }
      }
      setIsLoading(false);
    };
    restoreSession();
  }, []);

  const login = async (username: string, password: string) => {
    await authService.login(username, password);
    const me = await authService.getMe();
    const user: User = {
      id: me.id,
      username: (me as any).username,
      full_name: (me as any).full_name || (me as any).username,
      email: (me as any).email,
      role: (me as any).role,
      is_online: true,
      is_ai_agent: false,
    };
    setCurrentUser(user);
    setIsAuthenticated(true);
    await fetchUsers();
  };

  useEffect(() => {
    if (!currentUser?.id) return;
    const updatePresence = (event: Event) => {
      const raw = (event as CustomEvent).detail;
      if (raw?.event === 'presence.update') {
        const presence = raw.data;
        setUsers(prev => prev.map(user => user.id === presence.employee_id ? { ...user, is_online: presence.is_online } : user));
        setCurrentUser(prev => prev && prev.id === presence.employee_id && prev.is_online !== presence.is_online
          ? { ...prev, is_online: presence.is_online } : prev);
      } else if (raw?.event === 'connection.resync') {
        fetchUsers();
      }
    };
    const refresh = () => { fetchUsers(); };
    window.addEventListener('app:ws_event', updatePresence);
    window.addEventListener('app:notif_ws_event', updatePresence);
    window.addEventListener('app:socket_reconnected', refresh);
    return () => {
      window.removeEventListener('app:ws_event', updatePresence);
      window.removeEventListener('app:notif_ws_event', updatePresence);
      window.removeEventListener('app:socket_reconnected', refresh);
    };
  }, [currentUser?.id]);

  const logout = () => {
    authService.logout();
    setCurrentUser(null);
    setIsAuthenticated(false);
    setUsers([]);
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        users,
        setCurrentUser,
        isLoading,
        isAuthenticated,
        login,
        logout,
        refreshUsers: fetchUsers,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
