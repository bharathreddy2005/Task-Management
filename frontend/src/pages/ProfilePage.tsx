import React, { useState, useEffect } from 'react';
import { Check } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AutomationSettings } from '../components/common/AutomationSettings';

export const ProfilePage: React.FC = () => {
  const { currentUser } = useAuth();
  const [isOnline, setIsOnline] = useState<boolean>(currentUser?.is_online ?? true);
  const [savedAlert, setSavedAlert] = useState<boolean>(false);
  useEffect(() => { setIsOnline(currentUser?.is_online ?? false); }, [currentUser?.is_online]);

  const handleSave = () => {
    setSavedAlert(true);
    setTimeout(() => setSavedAlert(false), 2500);
  };

  return (
    <div style={{ maxWidth: '720px', display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {currentUser?.role === 'admin' && <AutomationSettings />}
      {/* Profile Header */}
      <div className="glass-panel" style={{ padding: '28px', display: 'flex', alignItems: 'center', gap: '20px' }}>
        <div style={{
          width: '72px',
          height: '72px',
          borderRadius: '50%',
          background: 'var(--primary-gradient)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '2rem',
          fontWeight: 700,
          color: '#fff',
          boxShadow: 'var(--shadow-glow)',
        }}>
          {currentUser?.username.charAt(0).toUpperCase() || 'U'}
        </div>
        <div>
          <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--text-main)' }}>{currentUser?.username}</h2>
          <span style={{ fontSize: '0.85rem', color: 'var(--primary)', fontWeight: 600 }}>{currentUser?.role || 'Clinical Lead'} • {currentUser?.department || 'Healthcare Services'}</span>
          <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: isOnline ? '#059669' : 'var(--text-subtle)',
            }} />
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: isOnline ? '#059669' : 'var(--text-muted)' }}>
              {isOnline ? 'Online Presence Active' : 'Offline Mode'}
            </span>
          </div>
        </div>
      </div>

      {/* Settings Form */}
      <div className="glass-panel" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-main)' }}>User Preferences & Identity</h3>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)' }}>Username</label>
          <input
            type="text"
            readOnly
            value={currentUser?.username || ''}
            style={{
              padding: '10px 14px',
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-main)',
              fontSize: '0.9rem',
            }}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-muted)' }}>Email Address</label>
          <input
            type="email"
            readOnly
            value={currentUser?.email || `${currentUser?.username}@timelyhealth.com`}
            style={{
              padding: '10px 14px',
              background: '#f8fafc',
              border: '1px solid #cbd5e1',
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-main)',
              fontSize: '0.9rem',
            }}
          />
        </div>

        {/* Presence Toggle */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 0', borderTop: '1px solid #e2e8f0' }}>
          <div>
            <h4 style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--text-main)' }}>Online Presence</h4>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Broadcast live online status to teammates over WebSocket</span>
          </div>
          <input
            type="checkbox"
            checked={isOnline}
            onChange={(e) => setIsOnline(e.target.checked)}
            style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: '#059669' }}
          />
        </div>

        <button className="btn-primary" onClick={handleSave} style={{ marginTop: '12px' }}>
          <Check size={16} /> {savedAlert ? 'Preferences Saved!' : 'Save Changes'}
        </button>
      </div>
    </div>
  );
};
