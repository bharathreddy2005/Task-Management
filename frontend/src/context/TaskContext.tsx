import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import type { Task, TaskStatus, TaskUpdateInput } from '../types';
import { apiService } from '../services/api';
import { useAuth } from './AuthContext';

interface TaskContextType {
  tasks: Task[];
  isLoading: boolean;
  filterStatus: TaskStatus | 'ALL';
  filterSearch: string;
  setFilterStatus: (status: TaskStatus | 'ALL') => void;
  setFilterSearch: (query: string) => void;
  createNewTask: (task: Partial<Task>) => Promise<void>;
  updateTask: (taskId: number, task: TaskUpdateInput) => Promise<void>;
  convertMessageToTask: (payload: {
    message_id: number;
    title?: string;
    assignee_id?: number;
    due_date?: string;
    priority?: Task['priority'];
  }) => Promise<Task>;
  updateStatus: (taskId: number, status: TaskStatus) => Promise<void>;
  acceptTask: (taskId: number) => Promise<Task>;
  rejectTask: (taskId: number, reason: string) => Promise<Task>;
  deleteTask: (taskId: number) => Promise<void>;
  refreshTasks: () => Promise<void>;
}

const TaskContext = createContext<TaskContextType | undefined>(undefined);

export const TaskProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { currentUser } = useAuth();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [filterStatus, setFilterStatus] = useState<TaskStatus | 'ALL'>('ALL');
  const [filterSearch, setFilterSearch] = useState<string>('');

  const loadTasks = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await apiService.getTasks();
      setTasks(data);
    } catch (err) {
      console.error("Failed to load tasks", err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Reload when currentUser changes
  useEffect(() => {
    loadTasks();
  }, [currentUser?.id, loadTasks]);

  // Listen for real-time WebSocket task events
  useEffect(() => {
    const handleWsEvent = (e: Event) => {
      const customEvent = e as CustomEvent;
      const data = customEvent.detail;
      const eventType = data?.event || data?.type;
      if (eventType === 'task.created' || eventType === 'task.updated' || eventType === 'task.status_changed' || eventType === 'task.deleted') {
        loadTasks();
      }
    };

    window.addEventListener('app:ws_event', handleWsEvent);
    window.addEventListener('app:notif_ws_event', handleWsEvent);
    window.addEventListener('app:socket_reconnected', loadTasks);
    return () => {
      window.removeEventListener('app:ws_event', handleWsEvent);
      window.removeEventListener('app:notif_ws_event', handleWsEvent);
      window.removeEventListener('app:socket_reconnected', loadTasks);
    };
  }, [loadTasks]);

  const createNewTask = async (task: Partial<Task>) => {
    const created = await apiService.createTask(task);
    setTasks(prev => [created, ...prev.filter(t => t.id !== created.id)]);
  };

  const updateTask = async (taskId: number, task: TaskUpdateInput) => {
    const updated = await apiService.updateTask(taskId, task);
    setTasks(prev => prev.map(existing => existing.id === taskId ? updated : existing));
  };

  const convertMessageToTask = async (payload: {
    message_id: number;
    title?: string;
    assignee_id?: number;
    due_date?: string;
    priority?: Task['priority'];
  }): Promise<Task> => {
    const created = await apiService.convertMessageToTask(payload);
    setTasks(prev => [created, ...prev.filter(t => t.id !== created.id)]);
    return created;
  };

  const updateStatus = async (taskId: number, newStatus: TaskStatus) => {
    // Optimistic update
    setTasks(prev =>
      prev.map(t => (t.id === taskId ? { ...t, status: newStatus } : t))
    );
    try {
      await apiService.updateTaskStatus(taskId, newStatus);
    } catch (err) {
      console.error("Failed to update status", err);
    }
  };

  const acceptTask = async (taskId: number): Promise<Task> => {
    setTasks(prev =>
      prev.map(t => (t.id === taskId ? { ...t, acceptance_status: 'accepted', rejection_reason: undefined } : t))
    );
    try {
      const updated = await apiService.acceptTask(taskId);
      setTasks(prev => prev.map(t => (t.id === taskId ? updated : t)));
      return updated;
    } catch (err) {
      console.error("Failed to accept task", err);
      loadTasks();
      throw err;
    }
  };

  const rejectTask = async (taskId: number, reason: string): Promise<Task> => {
    setTasks(prev =>
      prev.map(t => (t.id === taskId ? { ...t, acceptance_status: 'rejected', rejection_reason: reason } : t))
    );
    try {
      const updated = await apiService.rejectTask(taskId, reason);
      setTasks(prev => prev.map(t => (t.id === taskId ? updated : t)));
      return updated;
    } catch (err) {
      console.error("Failed to reject task", err);
      loadTasks();
      throw err;
    }
  };

  const deleteTask = async (taskId: number): Promise<void> => {
    // Optimistic removal
    setTasks(prev => prev.filter(t => t.id !== taskId));
    try {
      await apiService.deleteTask(taskId);
    } catch (err) {
      console.error("Failed to delete task", err);
      loadTasks();
      throw err;
    }
  };

  return (
    <TaskContext.Provider
      value={{
        tasks,
        isLoading,
        filterStatus,
        filterSearch,
        setFilterStatus,
        setFilterSearch,
        createNewTask,
        updateTask,
        convertMessageToTask,
        updateStatus,
        acceptTask,
        rejectTask,
        deleteTask,
        refreshTasks: loadTasks,
      }}
    >
      {children}
    </TaskContext.Provider>
  );
};

export const useTasks = () => {
  const context = useContext(TaskContext);
  if (!context) {
    throw new Error('useTasks must be used within a TaskProvider');
  }
  return context;
};
