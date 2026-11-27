import React, { useEffect, useState } from 'react';
import { Phone, Video, PhoneOff } from 'lucide-react';
import { useChat } from '../../context/ChatContext';
import { useAuth } from '../../context/AuthContext';

import type { IncomingCall } from '../../types';

interface IncomingCallBannerProps {
  onAccept: (call?: IncomingCall) => void;
}

export const IncomingCallBanner: React.FC<IncomingCallBannerProps> = ({ onAccept }) => {
  const { incomingCall, clearIncomingCall, sendWsMessage } = useChat();
  const { users } = useAuth();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let audioInterval: any;
    if (incomingCall) {
      setVisible(true);

      const playRing = async () => {
        try {
          const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            if (ctx.state === 'suspended') {
              await ctx.resume();
            }
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.type = 'sine';
            osc.frequency.setValueAtTime(520, ctx.currentTime);
            gain.gain.setValueAtTime(0.3, ctx.currentTime);
            osc.start();
            osc.stop(ctx.currentTime + 0.5);
          }
        } catch (_) {}
      };

      playRing();
      audioInterval = setInterval(playRing, 1500);

      // Auto-decline after 30 seconds
      const timer = setTimeout(() => {
        setVisible(false);
        sendWsMessage({
          event: 'call.reject',
          data: { conversation_id: incomingCall.roomId }
        });
        clearIncomingCall();
      }, 30000);

      return () => {
        clearInterval(audioInterval);
        clearTimeout(timer);
      };
    } else {
      setVisible(false);
    }
  }, [incomingCall]);

  if (!incomingCall || !visible) return null;

  const caller = users.find(u => u.id === incomingCall.callerId);
  const callerName = caller?.full_name || caller?.username || 'A teammate';
  const isVideo = incomingCall.type === 'video';

  const handleAccept = () => {
    const callToAccept = incomingCall;
    setVisible(false);
    sendWsMessage({
      event: 'call.accept',
      data: { conversation_id: incomingCall.roomId }
    });
    onAccept(callToAccept);
    clearIncomingCall();
  };

  const handleDecline = () => {
    setVisible(false);
    sendWsMessage({
      event: 'call.reject',
      data: { conversation_id: incomingCall.roomId }
    });
    clearIncomingCall();
  };

  return (
    <div style={{
      position: 'fixed',
      top: 24,
      right: 24,
      zIndex: 9999,
      width: 320,
      background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
      border: '1px solid rgba(123,104,238,0.4)',
      borderRadius: 16,
      boxShadow: '0 20px 60px rgba(0,0,0,0.6), 0 0 0 1px rgba(123,104,238,0.2)',
      padding: 20,
      animation: 'slideInCall 0.4s cubic-bezier(0.34,1.56,0.64,1)',
    }}>
      <style>{`
        @keyframes slideInCall {
          from { transform: translateX(120%); opacity: 0; }
          to   { transform: translateX(0);   opacity: 1; }
        }
        @keyframes ringPulse {
          0%,100% { box-shadow: 0 0 0 0 rgba(61,183,127,0.5); }
          50%      { box-shadow: 0 0 0 12px rgba(61,183,127,0); }
        }
      `}</style>

      {/* Caller Info */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 18 }}>
        <div style={{
          width: 50, height: 50,
          borderRadius: '50%',
          background: 'linear-gradient(135deg, #7b68ee, #3ec9c9)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 20, fontWeight: 700, color: '#fff',
          animation: 'ringPulse 1.5s ease-in-out infinite',
        }}>
          {callerName.charAt(0).toUpperCase()}
        </div>
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#fff' }}>{callerName}</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
            {isVideo ? <Video size={12} /> : <Phone size={12} />}
            Incoming {isVideo ? 'Video' : 'Voice'} Call…
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div style={{ display: 'flex', gap: 10 }}>
        <button
          onClick={handleDecline}
          style={{
            flex: 1, height: 42, borderRadius: 10,
            background: 'rgba(224,95,95,0.15)',
            border: '1px solid rgba(224,95,95,0.4)',
            color: '#e05f5f',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            cursor: 'pointer', fontWeight: 600, fontSize: 13,
            transition: 'all 0.2s',
          }}
          onMouseEnter={e => (e.currentTarget.style.background = 'rgba(224,95,95,0.3)')}
          onMouseLeave={e => (e.currentTarget.style.background = 'rgba(224,95,95,0.15)')}
        >
          <PhoneOff size={16} /> Decline
        </button>
        <button
          onClick={handleAccept}
          style={{
            flex: 1, height: 42, borderRadius: 10,
            background: 'rgba(61,183,127,0.15)',
            border: '1px solid rgba(61,183,127,0.4)',
            color: '#3db77f',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            cursor: 'pointer', fontWeight: 600, fontSize: 13,
            transition: 'all 0.2s',
          }}
          onMouseEnter={e => (e.currentTarget.style.background = 'rgba(61,183,127,0.3)')}
          onMouseLeave={e => (e.currentTarget.style.background = 'rgba(61,183,127,0.15)')}
        >
          {isVideo ? <Video size={16} /> : <Phone size={16} />} Accept
        </button>
      </div>
    </div>
  );
};
