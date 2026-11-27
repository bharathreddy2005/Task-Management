import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Mic, MicOff, Video, VideoOff, Monitor, PhoneOff, X, Users, Maximize2, Minimize2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useChat } from '../../context/ChatContext';
import { apiService, tokenStorage } from '../../services/api';

export interface VideoCallModalProps {
  roomId?: number;
  meetingId?: number;
  attendees?: any[];
  roomName: string;
  isGroup: boolean;
  callType?: 'audio' | 'video';
  isInitiator?: boolean;
  autoShareScreen?: boolean;
  onClose: () => void;
}

const AV_COLORS = ['#7b68ee', '#3ec9c9', '#3db77f', '#f0a732', '#e05f5f', '#ec4899', '#8b5cf6', '#06b6d4'];

// ── Standard Safe Audio Constraints (compatible with all sound cards and drivers) ────
const SAFE_AUDIO_CONSTRAINTS = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

// ── Tune Opus SDP parameters for crystal-clear HD voice ────────────
function tuneOpusSdp(sdp: string, bitrate = 48000): string {
  if (!sdp) return sdp;
  const opusMatch = sdp.match(/a=rtpmap:(\d+)\s+opus\/48000/i);
  if (!opusMatch) return sdp;
  const pt = opusMatch[1];
  // Standard 20ms ptime with FEC and DTX enabled to leave bandwidth for video streams
  const params = `minptime=20;useinbandfec=1;usedtx=1;maxaveragebitrate=${bitrate}`;
  const fmtpRegex = new RegExp(`(a=fmtp:${pt}\\s+)([^\\r\\n]+)`, 'i');
  if (fmtpRegex.test(sdp)) {
    return sdp.replace(fmtpRegex, (_match, prefix, existing) => `${prefix}${existing};${params}`);
  } else {
    const rtpmapRegex = new RegExp(`(a=rtpmap:${pt}\\s+opus\\/48000[^\\r\\n]*)`, 'i');
    return sdp.replace(rtpmapRegex, `$1\r\na=fmtp:${pt} ${params}`);
  }
}

// ── Memoized Call Timer Display to prevent parent modal re-renders ──
const CallTimerDisplay: React.FC<{ secondsRef: React.MutableRefObject<number> }> = React.memo(({ secondsRef }) => {
  const [sec, setSec] = useState(secondsRef.current);
  useEffect(() => {
    const t = setInterval(() => {
      secondsRef.current += 1;
      setSec(secondsRef.current);
    }, 1000);
    return () => clearInterval(t);
  }, [secondsRef]);

  const m = Math.floor(sec / 60).toString().padStart(2, '0');
  const s = (sec % 60).toString().padStart(2, '0');
  return <>{`${m}:${s}`}</>;
});

// ── Ultra-Stable Video Tile (Prevents decoder freeze and ref thrashing) ──
interface VideoTileProps {
  stream: MediaStream | null;
  isLocal?: boolean;
  isMuted?: boolean;
  hasVideo: boolean;
  name: string;
  avatarColor: string;
  fitMode?: 'contain' | 'cover';
  onToggleFit?: () => void;
  isLive?: boolean;
  statusLabel?: string;
  isSharing?: boolean;
  mirrored?: boolean;
  aspectRatio?: string;
  style?: React.CSSProperties;
}

const VideoTile: React.FC<VideoTileProps> = React.memo(({
  stream,
  isLocal = false,
  isMuted = false,
  hasVideo,
  name,
  avatarColor,
  fitMode = 'cover',
  onToggleFit,
  isLive = true,
  statusLabel,
  isSharing = false,
  mirrored = false,
  aspectRatio = '16 / 9',
  style,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  // Directly verify if the media stream has an active, enabled video track
  const hasStreamVideo = Boolean(
    stream &&
    stream.getVideoTracks().some(t => t.readyState === 'live' && t.enabled)
  );

  // Video is showing only if enabled AND has a live video track
  const isVideoShowing = hasVideo && hasStreamVideo;


  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (!stream) {
      video.srcObject = null;
      return;
    }

    // Attach the stream and enable inline autoplay.
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;

    if (video.srcObject !== stream) {
      video.srcObject = stream;
    }

    const playVideo = async () => {
      try {
        await video.play();
      } catch (error) {
        console.error('[VideoTile] Video playback failed:', error);
      }
    };

    const tracks = stream.getVideoTracks();

    if (tracks.length === 0) {
      console.warn('[VideoTile] Stream contains no video tracks.');
    }

    tracks.forEach(track => {
      console.log('[VideoTile] Camera track:', {
        state: track.readyState,
        enabled: track.enabled,
        muted: track.muted,
        label: track.label,
      });

      track.addEventListener('unmute', playVideo);
      track.addEventListener('ended', () => {
        console.warn('[VideoTile] Video track ended:', track.label);
      });
    });

    video.addEventListener('loadedmetadata', playVideo);
    video.addEventListener('canplay', playVideo);

    void playVideo();

    return () => {
      tracks.forEach(track => {
        track.removeEventListener('unmute', playVideo);
      });

      video.removeEventListener('loadedmetadata', playVideo);
      video.removeEventListener('canplay', playVideo);

      // Do not stop tracks here; the call owns the stream lifecycle.
    };
  }, [stream]);

  return (
    <div style={{
      position: 'relative',
      borderRadius: 14,
      overflow: 'hidden',
      border: isSharing
        ? '2px solid #a78bfa'
        : (isLive ? (isLocal ? '2px solid var(--primary, #7b68ee)' : '2px solid #3db77f') : '1px solid rgba(255,255,255,0.1)'),
      background: '#121217',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '100%',
      height: '100%',
      maxWidth: '100%',
      maxHeight: '100%',
      aspectRatio,
      margin: 'auto',
      boxShadow: isSharing ? '0 0 16px rgba(123,104,238,0.25)' : '0 4px 20px rgba(0,0,0,0.3)',
      flexShrink: 0,
      ...style,
    }}>
      <video
        ref={(el) => {
          videoRef.current = el;
          if (el) {
            el.muted = true;
            el.defaultMuted = true;
            if (stream && el.srcObject !== stream) {
              el.srcObject = stream;
              el.play().catch(() => { });
            }
          }
        }}
        autoPlay
        playsInline
        muted
        style={{
          width: '100%',
          height: '100%',
          objectFit: fitMode,
          objectPosition: 'center center',
          transform: mirrored ? 'scaleX(-1)' : 'none',
          opacity: isVideoShowing ? 1 : 0,
          transition: 'opacity 0.2s ease',
          display: 'block',
          pointerEvents: 'none',
        }}
      />

      {/* Avatar circle overlay when video track is disabled */}
      <div style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        pointerEvents: 'none',
        opacity: isVideoShowing ? 0 : 1,
        transition: 'opacity 0.2s ease',
      }}>
        <div style={{
          width: 76,
          height: 76,
          borderRadius: '50%',
          background: avatarColor,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 26,
          fontWeight: 700,
          color: '#fff',
          boxShadow: `0 0 24px ${avatarColor}55`,
        }}>
          {name.slice(0, 2).toUpperCase()}
        </div>
      </div>

      {/* Fit/Fill Mode Button */}
      {isVideoShowing && onToggleFit && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleFit();
          }}
          style={{
            position: 'absolute',
            top: 10,
            left: 10,
            background: 'rgba(0,0,0,0.6)',
            backdropFilter: 'blur(6px)',
            border: '1px solid rgba(255,255,255,0.15)',
            borderRadius: 6,
            padding: '3px 8px',
            fontSize: 11,
            color: '#e2e8f0',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            zIndex: 4,
          }}
          title={fitMode === 'contain' ? 'Fit active: showing full camera feed. Click to fill frame.' : 'Fill active: frame filled. Click to fit full camera feed.'}
        >
          {fitMode === 'contain' ? <Maximize2 size={11} /> : <Minimize2 size={11} />}
          <span>{fitMode === 'contain' ? 'Fit' : 'Fill'}</span>
        </button>
      )}

      {/* Status Badge */}
      {(!isLocal || isSharing) && (
        <div style={{
          position: 'absolute',
          top: 10,
          right: 10,
          background: isSharing
            ? 'rgba(123,104,238,0.85)'
            : (isLive ? 'rgba(61,183,127,0.85)' : 'rgba(0,0,0,0.6)'),
          padding: '3px 8px',
          borderRadius: 6,
          fontSize: 11,
          color: '#fff',
          fontWeight: 600,
          zIndex: 3,
        }}>
          {statusLabel || (isSharing ? '🖥️ Presenting' : (isLive ? 'Live' : 'Calling…'))}
        </div>
      )}

      {/* Bottom Name Label & Mute Icon */}
      <div style={{
        position: 'absolute',
        bottom: 12,
        left: 12,
        background: 'rgba(0,0,0,0.65)',
        backdropFilter: 'blur(4px)',
        padding: '3px 10px',
        borderRadius: 6,
        fontSize: 13,
        fontWeight: 600,
        color: '#fff',
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        zIndex: 3,
      }}>
        <span>{name}</span>
        {isLocal && isMuted && <MicOff size={12} color="#e05f5f" />}
      </div>
    </div>
  );
});


// ── Dedicated Remote Audio Sink for crystal-clear multi-party playback ────
const RemoteAudioSink: React.FC<{ stream: MediaStream; peerId: string | number }> = ({ stream, peerId }) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (audioRef.current && stream) {
      if (audioRef.current.srcObject !== stream) {
        audioRef.current.srcObject = stream;
      }
      audioRef.current.volume = 1.0;
      audioRef.current.play().catch(e => {
        console.warn(`[WebRTC Audio] Remote playback warning for peer ${peerId}:`, e);
      });
    }
  }, [stream, peerId]);

  return (
    <audio
      ref={audioRef}
      autoPlay
      playsInline
      style={{
        position: 'fixed',
        top: -9999,
        left: -9999,
        width: 1,
        height: 1,
        opacity: 0,
        pointerEvents: 'none',
      }}
    />
  );
};

interface PeerConnectionEntry {
  pc: RTCPeerConnection;
  iceQueue: RTCIceCandidateInit[];
  isMakingOffer: boolean;
}

const createFallbackMediaStream = (name: string): MediaStream => {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#1e1e24';
    ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = '#7b68ee';
    ctx.font = 'bold 36px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name || 'Teammate', 320, 180);
  }
  const stream = (canvas as any).captureStream ? (canvas as any).captureStream(10) : new MediaStream();
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (AudioCtx) {
      const actx = new AudioCtx();
      const osc = actx.createOscillator();
      const dst = actx.createMediaStreamDestination();
      const gain = actx.createGain();
      gain.gain.value = 0.0;
      osc.connect(gain);
      gain.connect(dst);
      osc.start();
      dst.stream.getAudioTracks().forEach(t => stream.addTrack(t));
    }
  } catch (_) { }
  return stream;
};

export const VideoCallModal: React.FC<VideoCallModalProps> = ({
  roomId,
  meetingId,
  attendees,
  roomName,
  isGroup,
  callType = 'video',
  isInitiator = false,
  autoShareScreen = false,
  onClose,
}) => {
  const { currentUser, users } = useAuth();
  const { activeRoom, sendWsMessage, subscribeWs, activeRoomCalls } = useChat();

  const callConvId = roomId || activeRoom?.id || 1;

  // Stable refs for prop & context values so callbacks have rock-solid dependencies
  const meetingIdRef = useRef(meetingId);
  meetingIdRef.current = meetingId;
  const callConvIdRef = useRef(callConvId);
  callConvIdRef.current = callConvId;
  const callTypeRef = useRef(callType);
  callTypeRef.current = callType;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;
  const isInitiatorRef = useRef(isInitiator);
  isInitiatorRef.current = isInitiator;

  // Dedicated Meeting WebSocket ref
  const meetingWsRef = useRef<WebSocket | null>(null);
  const pendingMeetingMsgsRef = useRef<any[]>([]);

  const sendSignalingMessage = useCallback((payload: { event: string; data?: any }) => {
    if (meetingIdRef.current) {
      const mWs = meetingWsRef.current;
      if (mWs && mWs.readyState === WebSocket.OPEN) {
        mWs.send(JSON.stringify(payload));
      } else {
        pendingMeetingMsgsRef.current.push(payload);
      }
    } else {
      sendWsMessage(payload);
    }
  }, [sendWsMessage]);

  const [isMuted, setIsMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(callType === 'audio');
  const [isSharing, setIsSharing] = useState(false);
  const [videoFitMode, setVideoFitMode] = useState<'contain' | 'cover'>('contain');
  const isAudioOnly = callType === 'audio';
  const secondsRef = useRef(0);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);

  // Multi-Party Mesh state
  const [remoteStreams, setRemoteStreams] = useState<Record<number, MediaStream>>({});
  const [connectedPeers, setConnectedPeers] = useState<Record<number, boolean>>({});
  const connectedPeersRef = useRef<Record<number, boolean>>({});
  const [remoteSharingPeerId, setRemoteSharingPeerId] = useState<number | null>(null);
  const [teammateStatusNotice, setTeammateStatusNotice] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' ? window.innerWidth <= 768 : false);

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth <= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const screenVideoRef = useRef<HTMLVideoElement>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);

  // Master registry of all acquired media tracks (camera, mic, display)
  const activeTracksRef = useRef<Set<MediaStreamTrack>>(new Set());
  const isDestroyedRef = useRef(false);

  // Helper to register tracks and ensure they are tracked until stopped
  const registerTrack = useCallback((track: MediaStreamTrack) => {
    activeTracksRef.current.add(track);
    track.addEventListener('ended', () => {
      activeTracksRef.current.delete(track);
    }, { once: true });
  }, []);

  // Multi-party peer connection map: peerId -> { pc, iceQueue, isMakingOffer }
  const peersRef = useRef<Map<number, PeerConnectionEntry>>(new Map());

  // Stop all media tracks and close all peer connections
  const stopAllMedia = useCallback(() => {
    // 1. Force stop all tracked media tracks in master registry
    activeTracksRef.current.forEach(track => {
      try {
        track.stop();
        track.enabled = false;
      } catch (_) { }
    });
    activeTracksRef.current.clear();

    // 2. Stop localStreamRef
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
          track.enabled = false;
        } catch (_) { }
      });
      localStreamRef.current = null;
    }

    // 3. Stop screenStreamRef
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach(track => {
        try {
          track.stop();
          track.enabled = false;
        } catch (_) { }
      });
      screenStreamRef.current = null;
    }

    // 4. Detach and stop video element streams
    if (localVideoRef.current && localVideoRef.current.srcObject) {
      try {
        const ms = localVideoRef.current.srcObject as MediaStream;
        ms.getTracks().forEach(t => {
          try { t.stop(); t.enabled = false; } catch (_) { }
        });
      } catch (_) { }
      localVideoRef.current.srcObject = null;
    }

    if (screenVideoRef.current && screenVideoRef.current.srcObject) {
      try {
        const ms = screenVideoRef.current.srcObject as MediaStream;
        ms.getTracks().forEach(t => {
          try { t.stop(); t.enabled = false; } catch (_) { }
        });
      } catch (_) { }
      screenVideoRef.current.srcObject = null;
    }

    // 5. Close all mesh peer connections and stop their senders
    peersRef.current.forEach(entry => {
      try {
        entry.pc.getSenders().forEach(sender => {
          if (sender.track) {
            try {
              sender.track.stop();
              sender.track.enabled = false;
            } catch (_) { }
          }
        });
        entry.pc.close();
      } catch (_) { }
    });
    peersRef.current.clear();

    setStream(null);
    setRemoteStreams({});
    setConnectedPeers({});
    connectedPeersRef.current = {};
  }, []);

  // Ensure camera and mic are disconnected on component unmount or window close
  useEffect(() => {
    isDestroyedRef.current = false;
    const handleUnload = () => {
      isDestroyedRef.current = true;
      stopAllMedia();
    };
    window.addEventListener('beforeunload', handleUnload);
    window.addEventListener('pagehide', handleUnload);

    return () => {
      isDestroyedRef.current = true;
      window.removeEventListener('beforeunload', handleUnload);
      window.removeEventListener('pagehide', handleUnload);
      stopAllMedia();
    };
  }, [stopAllMedia]);

  // ── Resolve participants dynamically for multi-party call ──
  const getOtherParticipants = () => {
    if (!currentUser) return [];

    // Gather all known IDs: room members, activeRoomCalls, connected peers, and remoteStreams
    const connectedOrStreamIds = [
      ...Object.keys(remoteStreams).map(Number),
      ...Object.keys(connectedPeers).map(Number),
    ];
    const reportedCallParticipantIds = activeRoomCalls[callConvId]?.participants || [];

    // 1. If activeRoom has members
    const roomMembers = (activeRoom?.members || []).filter(m => m.id !== currentUser.id);

    // Build a map of users keyed by ID
    const participantMap = new Map<number, any>();

    // 0. If explicit meeting attendees were provided (e.g. from calendar meeting)
    if (attendees && attendees.length > 0) {
      attendees
        .filter((a: any) => {
          const aid = a.id ?? a.employee_id;
          return aid && aid !== currentUser.id;
        })
        .forEach((a: any) => {
          const aid = a.id ?? a.employee_id;
          participantMap.set(aid, {
            id: aid,
            username: a.username || `User ${aid}`,
            full_name: a.full_name || a.username || `Teammate ${aid}`,
            role: a.role || 'Member',
            avatar_url: a.avatar_url,
          });
        });
    }

    // Add room members first
    roomMembers.forEach(m => {
      if (!participantMap.has(m.id)) participantMap.set(m.id, m);
    });

    // Add any reported or connected peer IDs
    const allPeerIds = Array.from(new Set([...reportedCallParticipantIds, ...connectedOrStreamIds])).filter(id => id && id !== currentUser.id);
    for (const pid of allPeerIds) {
      if (!participantMap.has(pid)) {
        const found = users.find(u => u.id === pid);
        if (found) {
          participantMap.set(pid, found);
        } else {
          participantMap.set(pid, {
            id: pid,
            username: `User ${pid}`,
            full_name: `Teammate ${pid}`,
            role: 'Member',
          });
        }
      }
    }

    // If group call with participants found, return them
    if (participantMap.size > 0) {
      return Array.from(participantMap.values());
    }

    // 2. Direct message fallback: match by roomName
    const searchName = (roomName || activeRoom?.name || '').toLowerCase();
    if (searchName && searchName !== 'direct message') {
      const matchedUser = users.find(u =>
        u.id !== currentUser.id &&
        (searchName.includes(u.username.toLowerCase()) ||
          (u.full_name && searchName.includes(u.full_name.toLowerCase())))
      );
      if (matchedUser) return [matchedUser];
    }

    // 3. For group calls without explicit members, show other workspace users
    if (isGroup) {
      const others = users.filter(u => u.id !== currentUser.id);
      if (others.length > 0) return others;
    }

    // 4. Default fallback: at least one remote participant tile
    const otherUsers = users.filter(u => u.id !== currentUser.id);
    if (otherUsers.length > 0) {
      return [otherUsers[0]];
    }

    return [{ id: 999999, username: 'Teammate', full_name: 'Teammate', role: 'Teammate' } as any];
  };

  const otherParticipants = getOtherParticipants();
  const otherParticipantsRef = useRef(otherParticipants);
  otherParticipantsRef.current = otherParticipants;
  const participants = [currentUser, ...otherParticipants].filter(Boolean);

  const anyPeerConnected = Object.values(connectedPeers).some(Boolean) || Object.keys(remoteStreams).length > 0;
  const isCallActive = anyPeerConnected || !isInitiator;

  // ── Ensure local camera video element receives stream ─────────
  useEffect(() => {
    const camStream = localStreamRef.current || stream;
    if (localVideoRef.current && camStream && callType !== 'audio') {
      if (localVideoRef.current.srcObject !== camStream) {
        localVideoRef.current.srcObject = camStream;
      }
      localVideoRef.current.play().catch(() => { });
    }
  }, [stream, isSharing, callType]);

  // ── Ensure screen share video element receives presentation stream ──
  const isPresentationActive = isSharing || Boolean(remoteSharingPeerId && remoteStreams[remoteSharingPeerId]);
  useEffect(() => {
    const activeScreenStream = isSharing
      ? screenStreamRef.current
      : (remoteSharingPeerId ? remoteStreams[remoteSharingPeerId] : null);
    if (screenVideoRef.current && activeScreenStream) {
      if (screenVideoRef.current.srcObject !== activeScreenStream) {
        screenVideoRef.current.srcObject = activeScreenStream;
      }
      screenVideoRef.current.play().catch(() => { });
    }
  }, [isSharing, remoteSharingPeerId, remoteStreams]);

  // ── Multi-Peer Mesh WebRTC Helper: Get or Create PeerConnection ──
  const getOrCreatePeer = useCallback((peerId: number): RTCPeerConnection => {
    const existing = peersRef.current.get(peerId);
    if (existing && existing.pc.signalingState !== 'closed') {
      return existing.pc;
    }

    const pc = new RTCPeerConnection({
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
      ],
    });

    const entry: PeerConnectionEntry = { pc, iceQueue: [], isMakingOffer: false };
    peersRef.current.set(peerId, entry);

    // Attach local media tracks to this peer if available, or add transceivers
    const currentStream = screenStreamRef.current || localStreamRef.current;
    if (currentStream) {
      currentStream.getTracks().forEach(track => {
        try {
          const senders = pc.getSenders();
          if (!senders.some(s => s.track && s.track.id === track.id)) {
            const sender = pc.addTrack(track, currentStream);
            if (track.kind === 'video' && sender) {
              try {
                const params = sender.getParameters();
                if (params && params.encodings && params.encodings.length > 0) {
                  params.encodings[0].maxBitrate = 1500000;
                  sender.setParameters(params).catch(() => { });
                }
              } catch (_) { }
            }
          }
        } catch (err) {
          console.warn(`[WebRTC Mesh] Track add error for peer ${peerId}:`, err);
        }
      });
    } else {
      try {
        if (!pc.getTransceivers().some(t => t.receiver.track.kind === 'audio')) {
          pc.addTransceiver('audio', { direction: 'sendrecv' });
        }
        if (callTypeRef.current !== 'audio' && !pc.getTransceivers().some(t => t.receiver.track.kind === 'video')) {
          pc.addTransceiver('video', { direction: 'sendrecv' });
        }
      } catch (_) { }
    }

    // Handle incoming remote tracks from this peer (preserving existing MediaStream object)
    pc.ontrack = (event) => {
      console.log(`[WebRTC Mesh] Received remote track from peer ${peerId}:`, event.track.kind);
      setRemoteStreams(prev => {
        const existing = prev[peerId];
        if (existing) {
          if (event.track && !existing.getTracks().some(t => t.id === event.track.id)) {
            existing.addTrack(event.track);
          }
          return { ...prev, [peerId]: existing };
        } else {
          const newStream = new MediaStream(event.track ? [event.track] : []);
          return { ...prev, [peerId]: newStream };
        }
      });
      setConnectedPeers(prev => ({ ...prev, [peerId]: true }));
      connectedPeersRef.current[peerId] = true;
    };

    // Handle ICE candidates targeted specifically to this peer
    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignalingMessage({
          event: 'call.signal',
          data: {
            signal: { type: 'candidate', candidate: event.candidate.toJSON() },
            target_id: peerId,
            conversation_id: callConvIdRef.current,
            meeting_id: meetingIdRef.current,
          },
        });
      }
    };

    pc.onconnectionstatechange = () => {
      console.log(`[WebRTC Mesh] Peer ${peerId} connectionState:`, pc.connectionState);
      if (pc.connectionState === 'connected') {
        setConnectedPeers(prev => ({ ...prev, [peerId]: true }));
        connectedPeersRef.current[peerId] = true;
      } else if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        setConnectedPeers(prev => ({ ...prev, [peerId]: false }));
        connectedPeersRef.current[peerId] = false;
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        setConnectedPeers(prev => ({ ...prev, [peerId]: true }));
        connectedPeersRef.current[peerId] = true;
      } else if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'closed') {
        setConnectedPeers(prev => ({ ...prev, [peerId]: false }));
        connectedPeersRef.current[peerId] = false;
      }
    };

    return pc;
  }, [sendSignalingMessage]);

  // Create and send WebRTC offer to a specific peer
  const createAndSendOffer = useCallback(async (peerId: number) => {
    const pc = getOrCreatePeer(peerId);
    const entry = peersRef.current.get(peerId);
    if (!entry) return;

    if (entry.isMakingOffer || pc.signalingState === 'have-local-offer') {
      return;
    }

    try {
      entry.isMakingOffer = true;
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: callTypeRef.current !== 'audio',
      });
      await pc.setLocalDescription(offer);
      const sdpToSend = tuneOpusSdp(offer.sdp || '', 48000);
      sendSignalingMessage({
        event: 'call.signal',
        data: {
          signal: { type: offer.type, sdp: sdpToSend },
          target_id: peerId,
          conversation_id: callConvIdRef.current,
          meeting_id: meetingIdRef.current,
        },
      });
    } catch (err) {
      console.warn(`[WebRTC Mesh] Failed to send offer to peer ${peerId}:`, err);
    } finally {
      if (entry) entry.isMakingOffer = false;
    }
  }, [getOrCreatePeer, sendSignalingMessage]);

  // ── WebRTC & Media Lifecycle Setup ────────────────────────────
  useEffect(() => {
    isDestroyedRef.current = false;
    let isCancelled = false;
    console.log('[Camera Debug] WebRTC effect START', Date.now());
    let localStream: MediaStream | null = null;
    let readyHeartbeatInterval: any = null;

    const initWebRTC = async () => {
      // If we already have a live stream for this modal session, reuse it
      if (
        localStreamRef.current &&
        localStreamRef.current.getTracks().some(t => t.readyState === 'live')
      ) {
        console.log('[Camera Debug] Reusing existing live stream');
        localStream = localStreamRef.current;
      } else if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        if (callType === 'audio') {
          try {
            localStream = await navigator.mediaDevices.getUserMedia({
              audio: SAFE_AUDIO_CONSTRAINTS,
              video: false,
            });
          } catch (_) {
            try {
              localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            } catch (_) {
              localStream = null;
            }
          }
        } else {
          // callType === 'video': resilient multi-tier acquisition
          // Tier 1: Ideal 720p constraints + standard safe audio (works for 99% of webcams)
          try {
            localStream = await navigator.mediaDevices.getUserMedia({
              audio: SAFE_AUDIO_CONSTRAINTS,
              video: { width: { ideal: 1280 }, height: { ideal: 720 } },
            });
          } catch (err1) {
            console.warn('[WebRTC] Tier 1 ideal getUserMedia failed, trying Tier 2 simple boolean:', err1);
            // Tier 2: Pure boolean { audio: true, video: true } (zero constraints, cannot overconstrain)
            try {
              localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
            } catch (err2) {
              console.warn('[WebRTC] Tier 2 boolean capture failed, trying Tier 3 separate track acquisition:', err2);
              // Tier 3: Separate queries for video and audio (resolves Windows single-device audio/camera locks)
              let vStream: MediaStream | null = null;
              let aStream: MediaStream | null = null;
              try {
                vStream = await navigator.mediaDevices.getUserMedia({ video: true });
              } catch (ve) {
                console.warn('[WebRTC] Video-only acquisition failed:', ve);
              }
              try {
                aStream = await navigator.mediaDevices.getUserMedia({ audio: true });
              } catch (ae) {
                console.warn('[WebRTC] Audio-only acquisition failed:', ae);
              }

              if (vStream || aStream) {
                const combinedTracks: MediaStreamTrack[] = [
                  ...(vStream ? vStream.getVideoTracks() : []),
                  ...(aStream ? aStream.getAudioTracks() : []),
                ];
                localStream = new MediaStream(combinedTracks);
              } else {
                localStream = null;
              }
            }
          }
        }
      }

      // If hardware capture failed (device locked, no webcam/mic, or denied), use safe fallback stream so user can still connect & listen
      if (!localStream) {
        localStream = createFallbackMediaStream(currentUser?.full_name || currentUser?.username || 'You');
        if (!isCancelled) {
          setIsVideoOff(true);
          setIsMuted(true);
          const isNetworkHttp = typeof window !== 'undefined' && !window.isSecureContext && window.location.protocol === 'http:' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1';
          if (isNetworkHttp) {
            setMediaError('Camera/microphone blocked by browser security: Browsers disable camera on HTTP network IPs. Use HTTPS or enable chrome://flags/#unsafely-treat-insecure-origin-as-secure');
          } else {
            setMediaError('Microphone/camera not detected. Connected in listen mode.');
          }
        }
      } else {
        if (!isCancelled) {
          const hasVideoTrack =
            callType !== 'audio' &&
            localStream.getVideoTracks().some(
              t => t.readyState === 'live' && t.enabled
            );

          const hasAudioTrack = localStream.getAudioTracks().some(
            t => t.readyState === 'live' && t.enabled
          );

          setIsVideoOff(callType === 'audio' || !hasVideoTrack);
          setIsMuted(!hasAudioTrack);

          if (callType !== 'audio' && !hasVideoTrack) {
            setMediaError(
              'Camera did not start. Check camera permissions, close other apps using the camera, and turn your video on again.'
            );
            console.error(
              '[WebRTC] Stream acquired without a live video track.',
              localStream.getTracks().map(track => ({
                kind: track.kind,
                state: track.readyState,
                enabled: track.enabled,
                label: track.label,
              }))
            );
          } else {
            setMediaError(null);
          }
        }
      }

      console.log('[Camera Debug] Stream acquired', {
        streamExists: !!localStream,
        videoTracks: localStream?.getVideoTracks().map(track => ({
          state: track.readyState,
          enabled: track.enabled,
        })),
        cancelled: isCancelled,
        destroyed: isDestroyedRef.current,
      });

      // Register all tracks in master registry immediately & optimize contentHint
      if (localStream) {
        localStream.getTracks().forEach(t => {
          registerTrack(t);
          if (t.kind === 'video') {
            (t as any).contentHint = 'motion';
          }
        });

        if (isCancelled || isDestroyedRef.current) {
          localStream.getTracks().forEach(track => {
            try { track.stop(); track.enabled = false; } catch (_) { }
          });
          return;
        }

        localStreamRef.current = localStream;
        setStream(localStream);
        if (localVideoRef.current && callType !== 'audio') {
          localVideoRef.current.srcObject = localStream;
          localVideoRef.current.play().catch(() => { });
        }
      } else {
        if (isCancelled || isDestroyedRef.current) {
          return;
        }
      }

      // Attach tracks to all already created peers in peersRef
      peersRef.current.forEach((entry, peerId) => {
        const pc = entry.pc;
        if (localStream) {
          localStream.getTracks().forEach(track => {
            const senders = pc.getSenders();
            const existing = senders.find(s => s.track?.kind === track.kind);
            if (existing) {
              existing.replaceTrack(track).catch(() => { });
            } else {
              try { pc.addTrack(track, localStream!); } catch (_) { }
            }
          });
        }
        if (pc.signalingState === 'stable' && !entry.isMakingOffer) {
          createAndSendOffer(peerId).catch(() => { });
        }
      });

      // Announce presence in the room mesh so existing peers can negotiate offers
      sendSignalingMessage({
        event: 'call.ready',
        data: {
          conversation_id: callConvId,
          meeting_id: meetingId,
          employee_id: currentUser?.id,
          type: callType,
        },
      });

      // If initiator, send offers to initial participants
      if (isInitiator) {
        const initialTargets = otherParticipantsRef.current.map(p => p.id);
        for (const targetId of initialTargets) {
          if (targetId && targetId !== currentUser?.id) {
            await createAndSendOffer(targetId);
          }
        }
      } else {
        // Callee heartbeat: retry ready announcement up to 4 times or until connected
        let attempts = 0;
        readyHeartbeatInterval = setInterval(() => {
          attempts++;
          const hasConnection = Object.values(connectedPeersRef.current).some(Boolean);
          if (!isCancelled && !hasConnection && attempts < 5) {
            sendSignalingMessage({
              event: 'call.ready',
              data: {
                conversation_id: callConvId,
                meeting_id: meetingId,
                employee_id: currentUser?.id,
                type: callType,
              },
            });
          } else {
            clearInterval(readyHeartbeatInterval);
          }
        }, 3000);
      }
    };

    initWebRTC();

    // ── Dedicated Meeting WebSocket setup when meetingId is present ──
    let meetingWs: WebSocket | null = null;

    // ── Handler for incoming WebRTC mesh signaling messages ──
    const handleSignalMessage = async (msg: any) => {
      const eventType = msg.event || msg.type;
      const data = msg.data || msg;

      if (eventType === 'call.signal') {
        const { signal, employee_id: senderId, target_id: targetId } = data;
        if (!senderId || senderId === currentUser?.id) return; // ignore self
        if (targetId && targetId !== currentUser?.id) return; // ignore signals meant for other peers

        const pc = getOrCreatePeer(senderId);
        const entry = peersRef.current.get(senderId);
        if (!pc || !signal || !entry) return;

        try {
          if (signal.type === 'offer') {
            const isPolite = (currentUser?.id || 0) > senderId;
            const offerCollision = entry.isMakingOffer || pc.signalingState !== 'stable';

            if (offerCollision) {
              if (!isPolite) {
                // Impolite peer ignores colliding offer; polite peer rolls back
                return;
              }
              try {
                await pc.setLocalDescription({ type: 'rollback' } as any);
              } catch (_) { }
            }

            await pc.setRemoteDescription(new RTCSessionDescription(signal));

            // Attach local tracks if available
            const streamToAttach = screenStreamRef.current || localStreamRef.current;
            if (streamToAttach) {
              streamToAttach.getTracks().forEach(track => {
                const senders = pc.getSenders();
                const existing = senders.find(s => s.track?.kind === track.kind);
                if (existing) {
                  existing.replaceTrack(track).catch(() => { });
                } else {
                  try { pc.addTrack(track, streamToAttach); } catch (_) { }
                }
              });
            }

            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            const sdpToSend = tuneOpusSdp(answer.sdp || '', 48000);
            sendSignalingMessage({
              event: 'call.signal',
              data: {
                signal: { type: answer.type, sdp: sdpToSend },
                target_id: senderId,
                conversation_id: callConvId,
                meeting_id: meetingId,
              },
            });

            // Drain queued ICE candidates for this peer
            while (entry.iceQueue.length > 0) {
              const cand = entry.iceQueue.shift();
              if (cand && (cand.candidate || (cand as any).sdpMid !== undefined)) {
                try {
                  await pc.addIceCandidate(cand);
                } catch (_) { }
              }
            }
          } else if (signal.type === 'answer') {
            if (pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(signal));
              setConnectedPeers(prev => ({ ...prev, [senderId]: true }));
              connectedPeersRef.current[senderId] = true;

              // Drain queued ICE candidates
              while (entry.iceQueue.length > 0) {
                const cand = entry.iceQueue.shift();
                if (cand && (cand.candidate || (cand as any).sdpMid !== undefined)) {
                  try {
                    await pc.addIceCandidate(cand);
                  } catch (_) { }
                }
              }
            }
          } else if (signal.type === 'candidate' && signal.candidate) {
            if (pc.remoteDescription && pc.remoteDescription.type) {
              try {
                await pc.addIceCandidate(signal.candidate);
              } catch (e) {
                console.warn(`Error adding ICE candidate from peer ${senderId}:`, e);
              }
            } else {
              entry.iceQueue.push(signal.candidate);
            }
          }
        } catch (e) {
          console.warn(`WebRTC signal handling error from peer ${senderId}:`, e);
        }
      } else if (eventType === 'call.ready' || eventType === 'call.accept') {
        const senderId = data.employee_id;
        if (!senderId || senderId === currentUser?.id) return;
        setTeammateStatusNotice(null);
        // Avoid sending duplicate offers if connection is already established (prevents video freeze)
        const existingEntry = peersRef.current.get(senderId);
        if (existingEntry) {
          if (existingEntry.isMakingOffer) return;
          if (existingEntry.pc.connectionState === 'connected' || existingEntry.pc.iceConnectionState === 'connected') {
            return;
          }
        }
        // Existing member sends an offer to the joiner
        await createAndSendOffer(senderId);
      } else if (eventType === 'call.participant_left') {
        const senderId = data.employee_id;
        if (senderId) {
          const peerEntry = peersRef.current.get(senderId);
          if (peerEntry) {
            try { peerEntry.pc.close(); } catch (_) { }
            peersRef.current.delete(senderId);
          }
          setRemoteStreams(prev => {
            const next = { ...prev };
            delete next[senderId];
            return next;
          });
          setConnectedPeers(prev => {
            const next = { ...prev };
            delete next[senderId];
            return next;
          });
          connectedPeersRef.current[senderId] = false;
          const name = data.employee_name || 'A teammate';
          setTeammateStatusNotice(`${name} left the call • Call is still active`);
          setTimeout(() => setTeammateStatusNotice(null), 4000);
        }
      } else if (eventType === 'call.screenshare') {
        const { isSharing: peerIsSharing, employee_id: senderId } = data;
        if (senderId && senderId !== currentUser?.id) {
          setRemoteSharingPeerId(peerIsSharing ? senderId : null);
        }
      } else if (eventType === 'call.end') {
        stopAllMedia();
        onClose();
      }
    };

    if (meetingId) {
      const token = tokenStorage.get() || '';
      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProtocol}//${window.location.host}/ws/meeting/${meetingId}?token=${token}`;
      meetingWs = new WebSocket(wsUrl);
      meetingWsRef.current = meetingWs;

      meetingWs.onopen = () => {
        while (pendingMeetingMsgsRef.current.length > 0) {
          const item = pendingMeetingMsgsRef.current.shift();
          try { meetingWs?.send(JSON.stringify(item)); } catch (_) { }
        }
        try {
          meetingWs?.send(JSON.stringify({ event: 'call.get_status', data: { meeting_id: meetingId } }));
          meetingWs?.send(JSON.stringify({
            event: 'call.ready',
            data: { meeting_id: meetingId, employee_id: currentUser?.id, type: callType },
          }));
        } catch (_) { }
      };

      meetingWs.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data);
          handleSignalMessage(parsed);
        } catch (_) { }
      };
    }

    const unsubscribe = meetingId ? () => { } : subscribeWs(handleSignalMessage);

    return () => {
      isCancelled = true;
      if (readyHeartbeatInterval) clearInterval(readyHeartbeatInterval);
      if (meetingWs) {
        try { meetingWs.close(); } catch (_) { }
        meetingWsRef.current = null;
      }
      unsubscribe();
      console.log('[Camera Debug] WebRTC signaling cleanup — preserving camera stream');
    };
  }, [callConvId, meetingId, callType, currentUser?.id, isInitiator, createAndSendOffer, getOrCreatePeer, sendSignalingMessage, subscribeWs]);

  // ── Mute / Unmute Local Microphone ────────────────────────────
  const toggleMute = useCallback(() => {
    const newMuted = !isMuted;
    const src = localStreamRef.current || stream;
    if (src) {
      src.getAudioTracks().forEach(t => { t.enabled = !newMuted; });
    }
    setIsMuted(newMuted);
  }, [stream, isMuted]);

  // ── Toggle Local Camera ───────────────────────────────────────
  const toggleVideo = useCallback(async () => {
    const newVideoOff = !isVideoOff;
    setIsVideoOff(newVideoOff);
    const src = localStreamRef.current || stream;

    if (newVideoOff) {
      if (src) {
        src.getVideoTracks().forEach(t => {
          try { t.stop(); t.enabled = false; } catch (_) { }
        });
      }
      // Replace video track with null on all mesh peers
      for (const [, entry] of peersRef.current.entries()) {
        const sender = entry.pc.getSenders().find(s => s.track?.kind === 'video');
        if (sender) sender.replaceTrack(null);
      }
    } else {
      try {
        let videoStream: MediaStream;
        try {
          videoStream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          });
        } catch (_) {
          videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
        }
        videoStream.getTracks().forEach(t => registerTrack(t));

        if (isDestroyedRef.current) {
          videoStream.getTracks().forEach(t => { try { t.stop(); t.enabled = false; } catch (_) { } });
          return;
        }

        const newTrack = videoStream.getVideoTracks()[0];
        if (newTrack) {
          (newTrack as any).contentHint = 'motion';
          if (src) {
            src.getVideoTracks().forEach(t => { try { t.stop(); t.enabled = false; src.removeTrack(t); } catch (_) { } });
            src.addTrack(newTrack);
          }
          localStreamRef.current = src;
          setStream(new MediaStream(src ? src.getTracks() : [newTrack]));
          if (localVideoRef.current && src) {
            localVideoRef.current.srcObject = src;
            localVideoRef.current.play().catch(() => { });
          }
          // Replace track on all mesh peers
          for (const [peerId, entry] of peersRef.current.entries()) {
            const sender = entry.pc.getSenders().find(s => s.track?.kind === 'video');
            if (sender) {
              sender.replaceTrack(newTrack);
            } else if (src) {
              entry.pc.addTrack(newTrack, src);
              createAndSendOffer(peerId);
            }
          }
        }
      } catch (e) {
        console.warn('Failed to re-enable video camera track:', e);
        setIsVideoOff(true);
      }
    }
  }, [stream, isVideoOff, createAndSendOffer, registerTrack]);

  // ── Screen Share Across Mesh ──────────────────────────────────
  const toggleScreenShare = useCallback(async () => {
    if (isSharing) {
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach(t => {
          try { t.stop(); t.enabled = false; } catch (_) { }
        });
        screenStreamRef.current = null;
      }
      setIsSharing(false);
      sendSignalingMessage({
        event: 'call.screenshare',
        data: { isSharing: false, employee_id: currentUser?.id, conversation_id: callConvId, meeting_id: meetingId },
      });

      const camTrack = (localStreamRef.current || stream)?.getVideoTracks()[0] || null;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = camTrack ? (localStreamRef.current || stream) : null;
      }

      // Restore camera track on all peers
      for (const [, entry] of peersRef.current.entries()) {
        const videoSender = entry.pc.getSenders().find(s => s.track?.kind === 'video');
        if (videoSender) {
          try {
            await videoSender.replaceTrack(isVideoOff ? null : camTrack);
          } catch (e) {
            console.warn('Error restoring camera track after screen share:', e);
          }
        }
      }
    } else {
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            cursor: 'always',
            frameRate: { ideal: 30, max: 60 },
            width: { ideal: 1920, max: 2560 },
            height: { ideal: 1080, max: 1440 },
          } as any,
          audio: false,
        });
        screenStream.getTracks().forEach(t => registerTrack(t));

        if (isDestroyedRef.current) {
          screenStream.getTracks().forEach(t => { try { t.stop(); t.enabled = false; } catch (_) { } });
          return;
        }

        screenStreamRef.current = screenStream;

        if (screenVideoRef.current) {
          screenVideoRef.current.srcObject = screenStream;
          screenVideoRef.current.play().catch(() => { });
        }

        const screenVideoTrack = screenStream.getVideoTracks()[0];
        // Send screen track to all peers in the mesh
        for (const [peerId, entry] of peersRef.current.entries()) {
          const videoSender = entry.pc.getSenders().find(s => s.track?.kind === 'video');
          if (videoSender && screenVideoTrack) {
            await videoSender.replaceTrack(screenVideoTrack);
          } else if (screenVideoTrack) {
            entry.pc.addTrack(screenVideoTrack, screenStream);
            createAndSendOffer(peerId);
          }
        }

        sendSignalingMessage({
          event: 'call.screenshare',
          data: { isSharing: true, employee_id: currentUser?.id, conversation_id: callConvId, meeting_id: meetingId },
        });

        screenVideoTrack.onended = () => {
          setIsSharing(false);
          if (screenStreamRef.current) {
            screenStreamRef.current.getTracks().forEach(t => { try { t.stop(); t.enabled = false; } catch (_) { } });
            screenStreamRef.current = null;
          }
          sendSignalingMessage({
            event: 'call.screenshare',
            data: { isSharing: false, employee_id: currentUser?.id, conversation_id: callConvId, meeting_id: meetingId },
          });
          const camTrack = (localStreamRef.current || stream)?.getVideoTracks()[0] || null;
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = camTrack ? (localStreamRef.current || stream) : null;
          }
          for (const [, entry] of peersRef.current.entries()) {
            const videoSender = entry.pc.getSenders().find(s => s.track?.kind === 'video');
            if (videoSender) {
              videoSender.replaceTrack(isVideoOff ? null : camTrack).catch(() => { });
            }
          }
        };

        setIsSharing(true);
      } catch (err: any) {
        if (err.name !== 'NotAllowedError') {
          console.warn('Screen share failed:', err);
        }
      }
    }
  }, [isSharing, stream, isVideoOff, callConvId, meetingId, currentUser?.id, createAndSendOffer, sendSignalingMessage, registerTrack]);

  // Handle autoShareScreen parameter
  useEffect(() => {
    if (autoShareScreen && !isSharing) {
      const timer = setTimeout(() => {
        toggleScreenShare();
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [autoShareScreen]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60).toString().padStart(2, '0');
    const s = (sec % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  const handleLeave = () => {
    isDestroyedRef.current = true;
    try {
      sendSignalingMessage({
        event: 'call.leave',
        data: {
          duration: formatTimer(secondsRef.current),
          conversation_id: callConvId,
          meeting_id: meetingId,
          employee_id: currentUser?.id,
          employee_name: currentUser?.full_name || currentUser?.username || 'Teammate',
        }
      });
      if (currentUser && !meetingId) {
        const leaveMsg = `${callType === 'audio' ? '📞 Voice' : '📹 Video'} call • ${currentUser.full_name || currentUser.username} left (${formatTimer(secondsRef.current)})`;
        apiService.sendMessage(callConvId, currentUser.id, leaveMsg).catch(() => { });
      }
    } catch (err) {
      console.warn('Error during leave execution:', err);
    } finally {
      stopAllMedia();
      onClose();
    }
  };

  const handleEndCallForEveryone = () => {
    isDestroyedRef.current = true;
    try {
      sendSignalingMessage({
        event: 'call.end',
        data: {
          duration: formatTimer(secondsRef.current),
          conversation_id: callConvId,
          meeting_id: meetingId,
          employee_id: currentUser?.id,
        }
      });
      if (currentUser && !meetingId) {
        const endMsg = `${callType === 'audio' ? '📞 Voice' : '📹 Video'} call ended for everyone • ${formatTimer(secondsRef.current)}`;
        apiService.sendMessage(callConvId, currentUser.id, endMsg).catch(() => { });
      }
    } catch (err) {
      console.warn('Error during end call execution:', err);
    } finally {
      stopAllMedia();
      onClose();
    }
  };

  const hasLocalVideo = !isVideoOff && Boolean((localStreamRef.current || stream)?.getVideoTracks().some(t => t.readyState === 'live' && t.enabled));
  const hasAnyRemoteVideo = Object.values(remoteStreams).some(s => s && s.getVideoTracks().some(t => t.readyState === 'live' && t.enabled));
  const hasVideoFeed = hasLocalVideo || isPresentationActive || hasAnyRemoteVideo;
  const showAudioOnlyView = isAudioOnly && !hasVideoFeed;

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0d0d0e', zIndex: 2000, display: 'flex', flexDirection: 'column' }}>
      <style>{`
        @keyframes audioRing {
          0%, 100% { box-shadow: 0 0 0 8px rgba(123,104,238,0.2), 0 0 0 16px rgba(123,104,238,0.08); }
          50%       { box-shadow: 0 0 0 16px rgba(123,104,238,0.15), 0 0 0 28px rgba(123,104,238,0.04); }
        }
      `}</style>

      {/* ── Dedicated Remote Audio Sinks (Full Duplex Mesh Audio for Every Peer) ── */}
      {Object.entries(remoteStreams).map(([peerId, rStream]) => (
        <RemoteAudioSink key={peerId} stream={rStream} peerId={peerId} />
      ))}

      {/* ── Header ─────────────────────────────────────────────── */}
      <div style={{
        height: isMobile ? 46 : 52,
        padding: isMobile ? '0 12px' : '0 20px',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        background: '#161517', borderBottom: '1px solid rgba(255,255,255,0.08)',
        flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 6 : 10, minWidth: 0, flex: 1 }}>
          <div style={{ width: 8, height: 8, borderRadius: '50%', background: '#3db77f', flexShrink: 0 }} />
          <span style={{
            fontWeight: 700, fontSize: isMobile ? 14 : 15, color: '#fff',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            maxWidth: isMobile ? 100 : 200,
          }}>
            {roomName}
          </span>
          {!isMobile && (
            <span style={{
              fontSize: 11, color: isAudioOnly && !isPresentationActive ? '#3db77f' : '#7b68ee',
              background: isAudioOnly && !isPresentationActive ? 'rgba(61,183,127,0.12)' : 'rgba(123,104,238,0.12)',
              border: `1px solid ${isAudioOnly && !isPresentationActive ? 'rgba(61,183,127,0.3)' : 'rgba(123,104,238,0.3)'}`,
              padding: '2px 8px', borderRadius: 12, fontWeight: 600,
              whiteSpace: 'nowrap', flexShrink: 0,
            }}>
              {isPresentationActive ? '🖥️ Screen Sharing' : (isAudioOnly ? '🎙️ Voice Call' : '📹 Video Call')}
            </span>
          )}
          <span style={{
            fontSize: 11,
            color: isCallActive ? '#3db77f' : '#f0a732',
            background: isCallActive ? 'rgba(61,183,127,0.12)' : 'rgba(240,167,50,0.12)',
            border: `1px solid ${isCallActive ? 'rgba(61,183,127,0.3)' : 'rgba(240,167,50,0.3)'}`,
            padding: '2px 7px', borderRadius: 12, fontWeight: 600,
            whiteSpace: 'nowrap', flexShrink: 0,
          }}>
            {isCallActive ? '🟢 Live' : '🟡 Calling…'}
          </span>
          <span style={{
            fontSize: 12, color: '#aaa', background: '#252428',
            padding: '2px 8px', borderRadius: 10,
            fontFamily: 'monospace', fontWeight: 600, flexShrink: 0,
          }}>
            <CallTimerDisplay secondsRef={secondsRef} />
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 12, flexShrink: 0 }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 5,
            background: 'rgba(255,255,255,0.06)', padding: '3px 9px', borderRadius: 12,
            fontSize: 12, color: '#ddd', fontWeight: 600
          }}>
            <Users size={13} color="#a78bfa" />
            <span>{participants.length}</span>
          </div>
          <button onClick={handleLeave} style={{ background: 'none', border: 'none', color: '#aaa', cursor: 'pointer', padding: 4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <X size={19} />
          </button>
        </div>
      </div>

      {/* ── Media Error Banner ──────────────────────────────────── */}
      {mediaError && (
        <div style={{
          background: 'rgba(224,95,95,0.12)', border: '1px solid rgba(224,95,95,0.4)',
          color: '#e05f5f', padding: '10px 20px', fontSize: 13, textAlign: 'center',
        }}>
          ⚠️ {mediaError}
        </div>
      )}

      {/* ── Teammate Left / Status Banner ────────────────────────── */}
      {teammateStatusNotice && (
        <div style={{
          background: 'linear-gradient(90deg, rgba(240,167,50,0.18), rgba(123,104,238,0.18))',
          borderBottom: '1px solid rgba(240,167,50,0.35)',
          color: '#facc15',
          padding: '10px 24px',
          fontSize: 13,
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
        }}>
          <span style={{
            display: 'inline-block',
            width: 8,
            height: 8,
            borderRadius: '50%',
            background: '#facc15',
            boxShadow: '0 0 10px #facc15',
          }} />
          <span>{teammateStatusNotice}</span>
        </div>
      )}

      {/* ── Media Stage ─────────────────────────────────────────── */}
      <div style={{
        flex: 1,
        padding: isMobile ? 8 : 16,
        display: 'flex',
        gap: isMobile ? 8 : 16,
        overflow: 'hidden',
        width: '100%',
        boxSizing: 'border-box',
        alignItems: showAudioOnlyView ? 'center' : 'stretch',
        justifyContent: showAudioOnlyView ? 'center' : 'stretch',
        flexDirection: showAudioOnlyView ? 'column' : 'row',
      }}>

        {/* 1. Audio-Only Layout for Voice Calls */}
        {showAudioOnlyView && (
          <div style={{ display: 'flex', gap: 32, flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
            {participants.map((p, idx) => {
              const isMe = p?.id === currentUser?.id;
              const name = p?.full_name || p?.username || 'You';
              const color = AV_COLORS[idx % AV_COLORS.length];
              const isPeerLive = isMe ? true : (connectedPeers[p.id] || Boolean(remoteStreams[p.id]));

              return (
                <div key={p?.id || idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
                  <div style={{
                    width: 120, height: 120, borderRadius: '50%',
                    background: `linear-gradient(135deg, ${color}, ${color}99)`,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: 40, fontWeight: 700, color: '#fff',
                    boxShadow: `0 0 0 8px ${color}22, 0 0 0 16px ${color}11`,
                    animation: (!isMe && !isPeerLive) ? 'audioRing 1.8s ease-in-out infinite' : 'none',
                    transition: 'box-shadow 0.3s',
                  }}>
                    {name.slice(0, 2).toUpperCase()}
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: 15, fontWeight: 600, color: '#fff' }}>{isMe ? 'You' : name}</div>
                    <div style={{ fontSize: 12, color: '#aaa', marginTop: 4, display: 'flex', alignItems: 'center', gap: 4, justifyContent: 'center' }}>
                      {isMe
                        ? (isMuted ? <><MicOff size={12} color="#e05f5f" /> Muted</> : <><Mic size={12} color="#3db77f" /> Speaking</>)
                        : (isPeerLive ? <><div style={{ width: 8, height: 8, borderRadius: '50%', background: '#3db77f' }} /> Connected</> : 'Calling…')
                      }
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* 2. Presentation Stage Layout (Hero Presentation + Sidebar Filmstrip) */}
        {!showAudioOnlyView && isPresentationActive && (
          <div style={{
            display: 'flex',
            flexDirection: 'row',
            gap: 16,
            width: '100%',
            height: '100%',
            overflow: 'hidden',
          }}>
            {/* HERO PRESENTATION STAGE (~80% width) */}
            <div style={{
              flex: 1,
              height: '100%',
              borderRadius: 16,
              overflow: 'hidden',
              position: 'relative',
              background: '#0a0a0d',
              border: '1px solid rgba(255,255,255,0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
            }}>
              {/* Floating Top Presentation Bar */}
              <div style={{
                position: 'absolute',
                top: 14,
                left: 16,
                right: 16,
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                zIndex: 10,
                pointerEvents: 'none',
              }}>
                <div style={{
                  pointerEvents: 'auto',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  background: 'rgba(18,18,22,0.85)',
                  backdropFilter: 'blur(10px)',
                  border: isSharing ? '1px solid rgba(61,183,127,0.45)' : '1px solid rgba(123,104,238,0.45)',
                  padding: '6px 14px',
                  borderRadius: 24,
                  color: '#fff',
                  fontSize: 13,
                  fontWeight: 600,
                  boxShadow: '0 4px 16px rgba(0,0,0,0.4)',
                }}>
                  <Monitor size={16} color={isSharing ? '#3db77f' : '#a78bfa'} />
                  <span>
                    {isSharing
                      ? 'You are presenting your screen'
                      : `${users.find(u => u.id === remoteSharingPeerId)?.full_name || 'Teammate'} is presenting`}
                  </span>
                  <span style={{
                    width: 8, height: 8, borderRadius: '50%',
                    background: isSharing ? '#3db77f' : '#a78bfa',
                    boxShadow: isSharing ? '0 0 8px #3db77f' : '0 0 8px #a78bfa',
                  }} />
                </div>

                <div style={{ pointerEvents: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{
                    background: 'rgba(18,18,22,0.85)',
                    backdropFilter: 'blur(10px)',
                    border: '1px solid rgba(255,255,255,0.15)',
                    color: '#ddd',
                    padding: '5px 12px',
                    borderRadius: 20,
                    fontSize: 12,
                    fontWeight: 600,
                    letterSpacing: 0.5,
                  }}>
                    1080p HD • Presentation
                  </div>

                  {isSharing && (
                    <button
                      onClick={toggleScreenShare}
                      style={{
                        background: '#e05f5f',
                        border: 'none',
                        color: '#fff',
                        padding: '6px 14px',
                        borderRadius: 20,
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        boxShadow: '0 2px 10px rgba(224,95,95,0.4)',
                        transition: 'transform 0.15s, background 0.2s',
                      }}
                      onMouseEnter={e => e.currentTarget.style.transform = 'scale(1.03)'}
                      onMouseLeave={e => e.currentTarget.style.transform = 'scale(1)'}
                      title="Stop Screen Share"
                    >
                      <PhoneOff size={14} /> Stop Presenting
                    </button>
                  )}
                </div>
              </div>

              {/* The Crisp High-Definition Screen Video Stream */}
              <video
                ref={screenVideoRef}
                autoPlay
                playsInline
                muted
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'contain',
                  background: '#09090c',
                  display: 'block',
                }}
              />
            </div>

            {/* SIDEBAR FILMSTRIP (~280px width) */}
            <div style={{
              width: 280,
              minWidth: 260,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              height: '100%',
              justifyContent: 'flex-start',
              overflowY: 'auto',
            }}>
              {/* Local Participant Card */}
              <VideoTile
                key="local-filmstrip"
                stream={localStreamRef.current || stream}
                isLocal
                isMuted={isMuted}
                hasVideo={hasLocalVideo}
                name="You"
                avatarColor="#7b68ee"
                fitMode="cover"
                isLive={true}
                isSharing={isSharing}
                mirrored
                aspectRatio="16 / 9"
                style={{ height: 180 }}
              />

              {/* Remote Participants Cards in Filmstrip */}
              {otherParticipants.map((p, idx) => {
                const peerStream = remoteStreams[p.id];
                const isLive = connectedPeers[p.id] || Boolean(peerStream);
                const hasVideo = Boolean(peerStream && peerStream.getVideoTracks().some(t => t.readyState === 'live' && t.enabled));
                const isPeerSharing = p.id === remoteSharingPeerId;

                return (
                  <VideoTile
                    key={`filmstrip-${p.id}`}
                    stream={peerStream}
                    isLocal={false}
                    hasVideo={hasVideo && !isPeerSharing}
                    name={p.full_name || p.username}
                    avatarColor={AV_COLORS[(idx + 1) % AV_COLORS.length]}
                    fitMode="cover"
                    isLive={isLive}
                    isSharing={isPeerSharing}
                    statusLabel={isPeerSharing ? '🖥️ Presenting' : (isLive ? 'Live' : 'Calling…')}
                    aspectRatio="16 / 9"
                    style={{ height: 180 }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* 3. Dynamic Multi-Party Mesh Video Grid (for 2, 3, 4, 5, 8+ participants) */}
        {!showAudioOnlyView && !isPresentationActive && (
          <div style={{
            display: 'grid',
            gridTemplateColumns: isMobile
              ? '1fr'
              : participants.length <= 2
                ? 'repeat(2, minmax(0, 1fr))'
                : participants.length <= 4
                  ? 'repeat(2, minmax(0, 1fr))'
                  : participants.length <= 6
                    ? 'repeat(3, minmax(0, 1fr))'
                    : 'repeat(auto-fit, minmax(280px, 1fr))',
            gridAutoRows: 'minmax(0, 1fr)',
            gap: isMobile ? 8 : 14,
            width: '100%',
            height: '100%',
            maxWidth: participants.length <= 2 ? 1400 : 1600,
            margin: '0 auto',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            {/* YOUR TILE */}
            <VideoTile
              key="local-grid"
              stream={localStreamRef.current || stream}
              isLocal
              isMuted={isMuted}
              hasVideo={hasLocalVideo}
              name="You"
              avatarColor="#7b68ee"
              fitMode={videoFitMode}
              onToggleFit={hasLocalVideo ? () => setVideoFitMode(m => m === 'contain' ? 'cover' : 'contain') : undefined}
              isLive={true}
              mirrored
              aspectRatio="16 / 9"
            />

            {/* ALL REMOTE PARTICIPANT TILES IN THE MESH */}
            {otherParticipants.map((p, idx) => {
              const peerStream = remoteStreams[p.id];
              const isLive = connectedPeers[p.id] || Boolean(peerStream);
              const hasVideo = Boolean(peerStream && peerStream.getVideoTracks().some(t => t.readyState === 'live' && t.enabled));

              return (
                <VideoTile
                  key={`grid-${p.id}`}
                  stream={peerStream}
                  isLocal={false}
                  hasVideo={hasVideo}
                  name={p.full_name || p.username}
                  avatarColor={AV_COLORS[(idx + 1) % AV_COLORS.length]}
                  fitMode={videoFitMode}
                  onToggleFit={hasVideo ? () => setVideoFitMode(m => m === 'contain' ? 'cover' : 'contain') : undefined}
                  isLive={isLive}
                  statusLabel={isLive ? 'Live' : 'Calling…'}
                  aspectRatio="16 / 9"
                />
              );
            })}
          </div>
        )}
      </div>

      {/* ── Control Toolbar ─────────────────────────────────────── */}
      <div style={{
        height: isMobile ? 66 : 76, background: '#161517',
        borderTop: '1px solid rgba(255,255,255,0.08)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        gap: isMobile ? 8 : 14,
        padding: isMobile ? '0 10px' : 0,
        flexShrink: 0,
      }}>
        <button
          onClick={toggleMute}
          style={{
            width: isMobile ? 42 : 46, height: isMobile ? 42 : 46, borderRadius: '50%',
            background: isMuted ? '#e05f5f' : '#2b2a30',
            border: 'none', color: '#fff', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            transition: 'background 0.2s', flexShrink: 0,
          }}
          title={isMuted ? 'Unmute' : 'Mute'}
        >
          {isMuted ? <MicOff size={isMobile ? 18 : 20} /> : <Mic size={isMobile ? 18 : 20} />}
        </button>

        {!isAudioOnly && (
          <button
            onClick={toggleVideo}
            style={{
              width: isMobile ? 42 : 46, height: isMobile ? 42 : 46, borderRadius: '50%',
              background: isVideoOff ? '#e05f5f' : '#2b2a30',
              border: 'none', color: '#fff', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              transition: 'background 0.2s', flexShrink: 0,
            }}
            title={isVideoOff ? 'Turn Video On' : 'Turn Video Off'}
          >
            {isVideoOff ? <VideoOff size={isMobile ? 18 : 20} /> : <Video size={isMobile ? 18 : 20} />}
          </button>
        )}

        {/* Screen Share button available in both audio & video calls */}
        <button
          onClick={toggleScreenShare}
          style={{
            height: isMobile ? 42 : 46,
            borderRadius: isMobile ? 21 : 23,
            padding: isMobile ? '0 12px' : '0 18px',
            background: isSharing ? '#3db77f' : '#2b2a30',
            border: isSharing ? '1px solid #3db77f' : '1px solid rgba(255,255,255,0.12)',
            color: '#fff',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            fontSize: isMobile ? 12 : 13,
            fontWeight: 600,
            transition: 'all 0.2s',
            boxShadow: isSharing ? '0 0 16px rgba(61,183,127,0.3)' : 'none',
            flexShrink: 0,
          }}
          title={isSharing ? 'Stop Sharing Screen' : 'Share Screen'}
        >
          <Monitor size={isMobile ? 16 : 18} />
          <span>{isSharing ? 'Stop' : (isMobile ? 'Share' : 'Share Screen')}</span>
        </button>

        {/* Fit / Fill Frame Toggle */}
        {!isAudioOnly && (
          <button
            onClick={() => setVideoFitMode(m => m === 'contain' ? 'cover' : 'contain')}
            style={{
              height: isMobile ? 42 : 46,
              borderRadius: isMobile ? 21 : 23,
              padding: isMobile ? '0 12px' : '0 16px',
              background: videoFitMode === 'contain' ? '#35343d' : '#2b2a30',
              border: '1px solid rgba(255,255,255,0.14)',
              color: '#fff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              fontSize: isMobile ? 12 : 13,
              fontWeight: 600,
              transition: 'all 0.2s',
              flexShrink: 0,
            }}
            title={videoFitMode === 'contain' ? "Fit: Showing full camera feed without cropping. Click to fill frame." : "Fill: Frame filled (edges cropped). Click to fit full camera feed."}
          >
            {videoFitMode === 'contain' ? <Maximize2 size={isMobile ? 15 : 18} /> : <Minimize2 size={isMobile ? 15 : 18} />}
            <span>{videoFitMode === 'contain' ? 'Fit' : 'Fill'}</span>
          </button>
        )}

        <button
          onClick={handleLeave}
          style={{
            height: isMobile ? 42 : 46, borderRadius: isMobile ? 21 : 23,
            padding: isMobile ? '0 14px' : '0 20px',
            background: '#e05f5f',
            border: 'none', color: '#fff', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            gap: 6, fontWeight: 600, fontSize: isMobile ? 13 : 14,
            flexShrink: 0,
          }}
          title="Leave Call"
        >
          <PhoneOff size={isMobile ? 17 : 20} />
          <span>Leave</span>
        </button>

        {isInitiator && (
          <button
            onClick={handleEndCallForEveryone}
            style={{
              height: isMobile ? 42 : 46, borderRadius: isMobile ? 21 : 23,
              padding: isMobile ? '0 10px' : '0 16px',
              background: '#991b1b',
              border: 'none', color: '#fff', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              gap: 5, fontWeight: 600, fontSize: isMobile ? 12 : 13,
              flexShrink: 0,
            }}
            title="End Call for Everyone"
          >
            <PhoneOff size={isMobile ? 15 : 18} />
            <span>End All</span>
          </button>
        )}
      </div>
    </div>
  );
};
