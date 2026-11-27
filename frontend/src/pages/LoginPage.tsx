import React, { useState } from 'react';
import { Eye, EyeOff, AlertCircle, Sparkles, ArrowRight, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { TimelyHealthLogo } from '../components/common/TimelyHealthLogo';

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('password123');
  const [showPwd, setShowPwd] = useState(false);
  const [error, setError]  = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(username.trim(), password);
    } catch (err: any) {
      setError(err?.message || 'Invalid username or password');
    } finally {
      setLoading(false);
    }
  };

  const setTestAccount = (user: string) => {
    setUsername(user);
    setPassword('password123');
    setError('');
  };

  return (
    <div className="login-wrap">
      {/* Decorative ambient glowing orbs */}
      <div style={{
        position: 'absolute',
        top: '15%',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 540,
        height: 380,
        background: 'radial-gradient(circle, rgba(0, 168, 150, 0.25) 0%, rgba(0, 114, 206, 0.12) 50%, transparent 70%)',
        filter: 'blur(45px)',
        pointerEvents: 'none',
        zIndex: 1,
      }} />

      <div className="login-card">
        {/* Timely Health Official Brand Logo */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: 28 }}>
          <TimelyHealthLogo size="lg" showTagline={true} />
        </div>

        <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0f172a', marginBottom: 6, letterSpacing: '-0.02em', textAlign: 'center' }}>
          Welcome back
        </h2>
        <p style={{ fontSize: 13.5, color: '#475569', marginBottom: 24, lineHeight: 1.45, textAlign: 'center' }}>
          Sign in to collaborate with your healthcare team and automated workflows.
        </p>

        {/* Quick Demo Fill Pills */}
        <div style={{ marginBottom: 22 }}>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#475569', marginBottom: 9, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={13} color="#059669" /> Quick Demo Sign-in:
          </div>
          <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
            {[
              { id: 'admin', label: 'Admin (admin)' },
              { id: 'manideep', label: 'Team Lead' },
              { id: 'rohith', label: 'Rohith' },
              { id: 'bharath', label: 'Bharath' },
            ].map(acc => (
              <button
                key={acc.id}
                type="button"
                onClick={() => setTestAccount(acc.id)}
                style={{
                  background: username === acc.id ? 'rgba(5, 150, 105, 0.12)' : '#f1f5f9',
                  border: username === acc.id ? '1px solid #059669' : '1px solid #cbd5e1',
                  color: username === acc.id ? '#047857' : '#334155',
                  padding: '5px 12px',
                  borderRadius: 9999,
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                {acc.label}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="form-field">
            <label>Username</label>
            <input
              className="form-input"
              type="text"
              placeholder="e.g. admin or manideep"
              value={username}
              onChange={e => setUsername(e.target.value)}
              required
              autoFocus
            />
          </div>

          <div className="form-field">
            <label>Password</label>
            <div style={{ position: 'relative' }}>
              <input
                className="form-input"
                type={showPwd ? 'text' : 'password'}
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                style={{ width: '100%', paddingRight: 42 }}
              />
              <button
                type="button"
                onClick={() => setShowPwd(p => !p)}
                style={{
                  position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                  background: 'none', border: 'none', cursor: 'pointer', color: '#64748b',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}
              >
                {showPwd ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {error && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 8,
              padding: '10px 14px', borderRadius: 10,
              background: 'rgba(244, 63, 94, 0.12)', border: '1px solid rgba(244, 63, 94, 0.3)',
              color: '#be123c', fontSize: 13,
            }}>
              <AlertCircle size={15} />
              {error}
            </div>
          )}

          <button
            type="submit"
            className="btn-primary"
            disabled={loading}
            style={{
              width: '100%',
              justifyContent: 'center',
              padding: '13px 20px',
              marginTop: 6,
              fontSize: 14,
              fontWeight: 700,
            }}
          >
            {loading ? 'Launching workspace…' : (
              <>
                Sign in to Timely Health <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>

        <div style={{
          marginTop: 24,
          padding: '12px 14px',
          background: 'rgba(5, 150, 105, 0.06)',
          borderRadius: 12,
          border: '1px solid rgba(5, 150, 105, 0.2)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}>
          <ShieldCheck size={18} color="#059669" style={{ flexShrink: 0 }} />
          <p style={{ fontSize: 12, color: '#475569', lineHeight: 1.4, margin: 0 }}>
            <strong style={{ color: '#0f172a' }}>Timely Health Assistant:</strong> Connected to database & background task scheduler.
          </p>
        </div>
      </div>
    </div>
  );
};
