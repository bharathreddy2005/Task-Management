import React, { useState, useEffect } from 'react';
import { Users, Circle, Plus, ShieldCheck } from 'lucide-react';
import { apiService } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { CreateChannelModal } from '../components/common/CreateChannelModal';
import type { Team, User } from '../types';

export const TeamsPage: React.FC = () => {
  const { currentUser } = useAuth();
  const [teams, setTeams] = useState<Team[]>([]);
  const [members, setMembers] = useState<User[]>([]);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const isAdmin = currentUser?.role === 'admin';

  useEffect(() => {
    const loadTeams = async () => {
      try {
        const teamsData = await apiService.getTeams();
        setTeams(teamsData);
        const usersData = await apiService.getUsers();
        setMembers(usersData);
      } catch (err) {
        console.error("Failed to load teams", err);
      }
    };
    loadTeams();
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Teams Grid */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-main)', margin: 0 }}>
          Departments & Healthcare Teams
        </h3>
        {isAdmin && (
          <button
            onClick={() => setShowCreateModal(true)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: 'var(--primary-gradient)',
              color: '#fff',
              border: 'none',
              borderRadius: 9999,
              padding: '8px 16px',
              fontSize: '0.85rem',
              fontWeight: 600,
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(5, 150, 105, 0.25)',
            }}
          >
            <Plus size={15} />
            <span>Create Channel</span>
            <ShieldCheck size={13} style={{ opacity: 0.9 }} />
          </button>
        )}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '20px' }}>
        {teams.map((team) => (
          <div key={team.id} className="glass-panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: 'var(--primary-gradient)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 4px 12px rgba(5, 150, 105, 0.2)',
              }}>
                <Users size={20} color="#fff" />
              </div>
              <div>
                <h4 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-main)' }}>{team.name}</h4>
                <span style={{ fontSize: '0.75rem', color: 'var(--primary)', fontWeight: 600 }}>{team.members_count || 3} Members</span>
              </div>
            </div>
            <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', margin: 0 }}>{team.description}</p>
          </div>
        ))}
      </div>

      {/* Roster Table */}
      <h3 style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-main)', marginTop: '12px' }}>Care Team & Member Roster</h3>
      <div className="glass-panel" style={{ padding: '20px' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', color: 'var(--text-main)', fontSize: '0.85rem' }}>
          <thead>
            <tr style={{ borderBottom: '1px solid #e2e8f0', textAlign: 'left', color: 'var(--text-muted)' }}>
              <th style={{ padding: '12px' }}>Member</th>
              <th style={{ padding: '12px' }}>Role</th>
              <th style={{ padding: '12px' }}>Department</th>
              <th style={{ padding: '12px' }}>Status</th>
            </tr>
          </thead>
          <tbody>
            {members.map((member) => (
              <tr key={member.id} style={{ borderBottom: '1px solid #e2e8f0' }}>
                <td style={{ padding: '12px', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '30px',
                    height: '30px',
                    borderRadius: '50%',
                    background: member.is_ai_agent ? 'var(--primary-gradient)' : '#f1f5f9',
                    color: member.is_ai_agent ? '#fff' : '#0f172a',
                    border: '1px solid #cbd5e1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                  }}>
                    {member.username.charAt(0).toUpperCase()}
                  </div>
                  {member.username} {member.is_ai_agent && '(AI Copilot)'}
                </td>
                <td style={{ padding: '12px', color: 'var(--text-muted)' }}>{member.role || 'Contributor'}</td>
                <td style={{ padding: '12px', color: 'var(--text-muted)' }}>{member.department || 'Clinical Care'}</td>
                <td style={{ padding: '12px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', fontWeight: 600, color: member.is_online ? '#059669' : 'var(--text-subtle)' }}>
                    <Circle size={8} fill={member.is_online ? 'var(--accent-emerald)' : 'var(--text-subtle)'} color="transparent" />
                    {member.is_online ? 'Active Now' : 'Offline'}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {isAdmin && (
        <CreateChannelModal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
        />
      )}
    </div>
  );
};
