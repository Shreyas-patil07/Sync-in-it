// SPDX-License-Identifier: Apache-2.0
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { ArrowDown, ArrowUp, AudioLines, Check, ChevronDown, Copy, Headphones, ListMusic, LogOut, MessageCircle, Music2, Pause, Play, Plus, Radio, Repeat, Search, Send, Settings2, Shuffle, SkipBack, SkipForward, Trash2, Users, Volume2 } from 'lucide-react';
import './lite-room.css';
import { estimateClock, makeClockSample, type ClockFit, type ClockProbeSample } from './clockSync';

type Role = 'idle' | 'host' | 'speaker';
type Track = {
  id: string;
  name: string;
  url: string;
  contentType: string;
  size: number;
  addedAt: number;
  provider?: string;
  artist?: string;
  license?: string;
  licenseUrl?: string;
  sourcePageUrl?: string;
};
type Peer = {
  peerId: string;
  username: string;
  role: 'host' | 'speaker';
  readyTrackIds: string[];
  rttMs: number;
  offsetMs: number;
  position: { x: number; y: number };
  nudgeMs: number;
};
type ChatItem = {
  id: string;
  peerId: string;
  username: string;
  message: string;
  sentAt: number;
};
type Playback = {
  status: 'playing' | 'paused';
  trackId: string | null;
  trackPositionSeconds: number;
  serverTimeToExecute: number;
};
const SIGNALING_URL = ((import.meta.env.VITE_SIGNALING_URL as string | undefined)?.trim() ||
  'wss://sync-in-it.onrender.com/signal');
const SIGNALING_HTTP = new URL(SIGNALING_URL.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:')).origin;
const MAX_QUEUE_FILES = 30;
const MAX_MANUAL_FILE_BYTES = 40 * 1024 * 1024;
type SearchMode = 'catalog' | 'jamendo';

function catalogSourceUrl(item: Record<string, unknown>) {
  const url = new URL('https://music.youtube.com/search');
  url.searchParams.set('q', [item.title, item.artist].filter(Boolean).join(' '));
  return url.href;
}

function downloadSearchUrl(item: Record<string, unknown>) {
  const query = [item.title, item.artist].filter(Boolean).join(' ').trim();
  return 'https://ytmp3s.lt/#' + new URLSearchParams({ q: query }).toString();
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function toAudioTime(context: AudioContext, serverTimeMs: number, offsetMs: number, nudgeMs: number) {
  const localTargetEpoch = serverTimeMs - offsetMs + nudgeMs;
  const targetPerformanceMs = performance.now() + (localTargetEpoch - Date.now());
  const stamp = typeof context.getOutputTimestamp === 'function' ? context.getOutputTimestamp() : null;
  const contextTime = stamp?.contextTime;
  const performanceTime = stamp?.performanceTime;
  const hasOutputTimestamp = typeof contextTime === 'number' && typeof performanceTime === 'number' && performanceTime > 0;
  const audioTime = hasOutputTimestamp
    ? contextTime + (targetPerformanceMs - performanceTime) / 1000
    : context.currentTime + (targetPerformanceMs - performance.now()) / 1000 - Math.max(0, context.outputLatency || 0);
  return Math.max(context.currentTime + 0.005, audioTime);
}

function errorMessage(value: unknown) {
  return value instanceof Error ? value.message : 'The request failed. Please retry.';
}

function randomUsername() {
  return 'Listener-' + String(Math.floor(1000 + Math.random() * 9000));
}

export default function BeatSyncRoom() {
  const [role, setRole] = useState<Role>('idle');
  const [username, setUsername] = useState(randomUsername);
  const [roomCode, setRoomCode] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [hostToken, setHostToken] = useState('');
  const [status, setStatus] = useState('Create a room or join an existing room.');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [selectedTrackId, setSelectedTrackId] = useState('');
  const [loadedTrackIds, setLoadedTrackIds] = useState<string[]>([]);
  const [peers, setPeers] = useState<Peer[]>([]);
  const [playback, setPlayback] = useState<Playback>({
    status: 'paused', trackId: null, trackPositionSeconds: 0, serverTimeToExecute: Date.now(),
  });
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [globalVolume, setGlobalVolume] = useState(1);
  const [lowPassFrequency, setLowPassFrequency] = useState(20_000);
  const [nudgeMs, setNudgeMs] = useState(0);
  const [permissions, setPermissions] = useState<'host' | 'everyone'>('host');
  const [spatialEnabled, setSpatialEnabled] = useState(false);
  const [listenerPosition, setListenerPosition] = useState({ x: 50, y: 50 });
  const [myPosition, setMyPosition] = useState({ x: 50, y: 50 });
  const [chat, setChat] = useState<ChatItem[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const chatLogRef = useRef<HTMLDivElement>(null);
  const [clockFit, setClockFit] = useState<ClockFit | null>(null);
  const [clockReady, setClockReady] = useState(false);
  const [loadingTrackIds, setLoadingTrackIds] = useState<string[]>([]);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('catalog');
  const [searchResults, setSearchResults] = useState<Array<Record<string, unknown>>>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchUnavailable, setSearchUnavailable] = useState('');
  const manualFileRef = useRef<HTMLInputElement | null>(null);
  const manualSelectionRef = useRef<{ item: Record<string, unknown>; roomCode: string; hostToken: string } | null>(null);
  const manualAbortRef = useRef<AbortController | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const [metronomeEnabled, setMetronomeEnabled] = useState(false);
  const [metronomeBpm, setMetronomeBpm] = useState(120);
  const [metronomeStartAt, setMetronomeStartAt] = useState<number | null>(null);
  const [activeRooms, setActiveRooms] = useState<Array<Record<string, unknown>>>([]);
  const [showRooms, setShowRooms] = useState(false);

  const socketRef = useRef<WebSocket | null>(null);
  const roomCodeRef = useRef('');
  const roleRef = useRef<Role>('idle');
  const hostTokenRef = useRef('');
  const peerIdRef = useRef('');
  const pendingRef = useRef(new Map<string, { resolve: (value: Record<string, unknown>) => void; reject: (reason: Error) => void; timer: number }>());
  const requestCounterRef = useRef(0);
  const audioContextRef = useRef<AudioContext | null>(null);
  const lowPassRef = useRef<BiquadFilterNode | null>(null);
  const spatialGainRef = useRef<GainNode | null>(null);
  const pannerRef = useRef<StereoPannerNode | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const buffersRef = useRef(new Map<string, AudioBuffer>());
  const tracksRef = useRef<Track[]>([]);
  const playbackRef = useRef(playback);
  const clockFitRef = useRef<ClockFit | null>(null);
  const ntpSamplesRef = useRef<ClockProbeSample[]>([]);
  const ntpTimerRef = useRef<number | null>(null);
  const playActionIdRef = useRef('');
  const advanceQueueRef = useRef<() => void>(() => {});
  const playStartedAtPerfRef = useRef(0);
  const playStartedAtOffsetRef = useRef(0);
  const nudgeRef = useRef(0);
  const metronomeTimerRef = useRef<number | null>(null);
  const nextBeatTimeRef = useRef(0);
  const metronomeRef = useRef({ enabled: false, bpm: 120, startAt: null as number | null });
  const userClosedRef = useRef(false);
  const loadingRef = useRef(new Set<string>());
  const handleIncomingRef = useRef<(message: Record<string, unknown>) => void>(() => {});
  const loadTrackRef = useRef<(track: Track) => Promise<void>>(async () => undefined);
  const scheduleLocalPlayRef = useRef<(message: Record<string, unknown>) => void>(() => {});
  const scheduleLocalPauseRef = useRef<(message: Record<string, unknown>) => void>(() => {});
  const closeSessionRef = useRef<(announce?: boolean) => void>(() => {});

  useEffect(() => { roleRef.current = role; }, [role]);
  useEffect(() => { roomCodeRef.current = roomCode; }, [roomCode]);
  useEffect(() => { hostTokenRef.current = hostToken; }, [hostToken]);
  useEffect(() => { tracksRef.current = tracks; }, [tracks]);
  useEffect(() => { playbackRef.current = playback; }, [playback]);
  useEffect(() => { clockFitRef.current = clockFit; }, [clockFit]);
  useEffect(() => { nudgeRef.current = nudgeMs; }, [nudgeMs]);
  useEffect(() => { metronomeRef.current = { enabled: metronomeEnabled, bpm: metronomeBpm, startAt: metronomeStartAt }; }, [metronomeEnabled, metronomeBpm, metronomeStartAt]);
  useEffect(() => {
    if (masterGainRef.current && audioContextRef.current) {
      masterGainRef.current.gain.setTargetAtTime(volume * globalVolume, audioContextRef.current.currentTime, 0.04);
    }
  }, [globalVolume, volume]);
  useEffect(() => {
    if (lowPassRef.current && audioContextRef.current) {
      lowPassRef.current.frequency.setTargetAtTime(lowPassFrequency, audioContextRef.current.currentTime, 0.05);
    }
  }, [lowPassFrequency]);

  const ensureAudio = useCallback(async () => {
    let context = audioContextRef.current;
    if (!context || context.state === 'closed') {
      context = new AudioContext({ latencyHint: 'interactive' });
      audioContextRef.current = context;
      const lowPass = context.createBiquadFilter();
      lowPass.type = 'lowpass';
      lowPass.frequency.value = lowPassFrequency;
      const spatialGain = context.createGain();
      const panner = context.createStereoPanner();
      const master = context.createGain();
      master.gain.value = volume * globalVolume;
      lowPass.connect(spatialGain);
      spatialGain.connect(panner);
      panner.connect(master);
      master.connect(context.destination);
      lowPassRef.current = lowPass;
      spatialGainRef.current = spatialGain;
      pannerRef.current = panner;
      masterGainRef.current = master;
    }
    if (context.state !== 'running') await context.resume();
    return context;
  }, [globalVolume, lowPassFrequency, volume]);

  const send = useCallback((type: string, payload: Record<string, unknown> = {}) => {
    const socket = socketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) throw new Error('Room connection is not open.');
    socket.send(JSON.stringify({ type, ...payload }));
  }, []);

  const request = useCallback((type: string, payload: Record<string, unknown> = {}) => {
    const socket = socketRef.current;
    if (socket?.readyState !== WebSocket.OPEN) return Promise.reject(new Error('Room connection is not open.'));
    const requestId = 'req-' + Date.now() + '-' + (++requestCounterRef.current);
    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        pendingRef.current.delete(requestId);
        reject(new Error('The room server did not answer in time.'));
      }, 10_000);
      pendingRef.current.set(requestId, { resolve, reject, timer });
      socket.send(JSON.stringify({ type, requestId, ...payload }));
    });
  }, []);

  const updatePeers = useCallback((value: unknown) => {
    if (Array.isArray(value)) setPeers(value as Peer[]);
  }, []);

  const updateSnapshot = useCallback((value: unknown) => {
    if (!value || typeof value !== 'object') return;
    const snapshot = value as Record<string, unknown>;
    if (typeof snapshot.roomCode === 'string') setRoomCode(snapshot.roomCode);
    if (Array.isArray(snapshot.tracks)) setTracks(snapshot.tracks as Track[]);
    if (Array.isArray(snapshot.peers)) updatePeers(snapshot.peers);
    if (snapshot.playback && typeof snapshot.playback === 'object') setPlayback(snapshot.playback as Playback);
    if (snapshot.permissions === 'everyone' || snapshot.permissions === 'host') setPermissions(snapshot.permissions);
    if (typeof snapshot.globalVolume === 'number') setGlobalVolume(snapshot.globalVolume);
    if (typeof snapshot.lowPassFrequency === 'number') setLowPassFrequency(snapshot.lowPassFrequency);
    if (typeof snapshot.spatialEnabled === 'boolean') setSpatialEnabled(snapshot.spatialEnabled);
    if (snapshot.listenerPosition && typeof snapshot.listenerPosition === 'object') {
      setListenerPosition(snapshot.listenerPosition as { x: number; y: number });
    }
    if (Array.isArray(snapshot.chat)) setChat(snapshot.chat as ChatItem[]);
    if (snapshot.metronome && typeof snapshot.metronome === 'object') {
      const config = snapshot.metronome as { enabled?: boolean; bpm?: number; startAt?: number | null };
      setMetronomeEnabled(Boolean(config.enabled));
      if (typeof config.bpm === 'number') setMetronomeBpm(config.bpm);
      setMetronomeStartAt(typeof config.startAt === 'number' ? config.startAt : null);
    }
  }, [updatePeers]);

  const handleIncoming = useCallback((message: Record<string, unknown>) => {
    if (typeof message.requestId === 'string') {
      const pending = pendingRef.current.get(message.requestId);
      if (pending) {
        window.clearTimeout(pending.timer);
        pendingRef.current.delete(message.requestId);
        if (message.type === 'error') pending.reject(new Error(String(message.message ?? message.code ?? 'Request rejected.')));
        else pending.resolve(message);
      }
    }

    switch (message.type) {
      case 'connected':
        peerIdRef.current = String(message.peerId ?? '');
        break;
      case 'room-created':
      case 'room-joined':
        updateSnapshot(message.snapshot);
        break;
      case 'room-closed':
        setError('The Host closed this room.');
        setStatus('Room closed.');
        closeSessionRef.current(false);
        break;
      case 'peers-updated':
        updatePeers(message.peers);
        break;
      case 'peer-joined':
      case 'peer-left':
        break;
      case 'track-added': {
        const track = message.track as Track;
        if (track?.id && !tracksRef.current.some((item) => item.id === track.id)) {
          setTracks((current) => [...current, track]);
          void loadTrackRef.current(track);
        }
        break;
      }
      case 'tracks-updated':
        if (Array.isArray(message.tracks)) {
          const next = message.tracks as Track[];
          const nextIds = new Set(next.map((track) => track.id));
          for (const id of buffersRef.current.keys()) if (!nextIds.has(id)) buffersRef.current.delete(id);
          setLoadedTrackIds((current) => current.filter((id) => nextIds.has(id)));
          setTracks(next);
          if (!nextIds.has(selectedTrackId)) setSelectedTrackId(next[0]?.id ?? '');
          for (const track of next) void loadTrackRef.current(track);
        }
        break;
      case 'track-readiness': {
        const list = Array.isArray(message.peers) ? message.peers as Peer[] : [];
        updatePeers(list);
        break;
      }
      case 'ntp-response': {
        const sample = makeClockSample(Number(message.t0), Number(message.t1), Number(message.t2), Date.now());
        if (!sample) break;
        ntpSamplesRef.current.push(sample);
        if (ntpSamplesRef.current.length > 120) ntpSamplesRef.current.shift();
        const fit = estimateClock(ntpSamplesRef.current, Date.now());
        setClockFit(fit);
        const stable = Boolean(fit && fit.samplesSeen >= 32 && fit.samplesUsed >= 8 &&
          fit.selectedSpanMs >= 2500 && fit.residualMs <= 3.0);
        setClockReady(stable);
        if (fit) {
          try { send('ntp-quality', { rttMs: fit.rttMedianMs, offsetMs: fit.offsetMs }); }
          catch { /* socket may be closing */ }
        }
        break;
      }
      case 'schedule-play':
        scheduleLocalPlayRef.current(message);
        break;
      case 'schedule-pause':
        scheduleLocalPauseRef.current(message);
        break;
      case 'track-selected':
        setSelectedTrackId(String(message.trackId ?? ''));
        break;
      case 'permissions-updated':
        setPermissions(message.permissions === 'everyone' ? 'everyone' : 'host');
        break;
      case 'global-volume':
        setGlobalVolume(Number(message.volume) || 0);
        break;
      case 'low-pass':
        setLowPassFrequency(Number(message.frequency) || 20_000);
        if (lowPassRef.current && audioContextRef.current) {
          lowPassRef.current.frequency.setTargetAtTime(Number(message.frequency) || 20_000, audioContextRef.current.currentTime, 0.05);
        }
        break;
      case 'metronome': {
        const config = message.config as { enabled?: boolean; bpm?: number; startAt?: number | null };
        setMetronomeEnabled(Boolean(config?.enabled));
        if (typeof config?.bpm === 'number') setMetronomeBpm(config.bpm);
        setMetronomeStartAt(typeof config?.startAt === 'number' ? config.startAt : null);
        break;
      }
      case 'spatial-config': {
        const config = message.config as { enabled?: boolean; listenerPosition?: { x: number; y: number }; gains?: Record<string, { gain: number; pan: number }> };
        setSpatialEnabled(Boolean(config?.enabled));
        if (config?.listenerPosition) setListenerPosition(config.listenerPosition);
        const own = config?.gains?.[peerIdRef.current];
        if (own && audioContextRef.current) {
          spatialGainRef.current?.gain.setTargetAtTime(own.gain, audioContextRef.current.currentTime, 0.08);
          pannerRef.current?.pan.setTargetAtTime(own.pan, audioContextRef.current.currentTime, 0.08);
        }
        break;
      }
      case 'chat-message':
        if (message.chat) {
          const item = message.chat as ChatItem;
          setChat((current) => [...current.slice(-99), item]);
        }
        break;
      case 'nudge':
        setNudgeMs(Number(message.nudgeMs) || 0);
        break;
      case 'play-scheduled':
      case 'pause-scheduled':
      case 'ack':
        break;
      case 'error':
        setError(String(message.message ?? message.code ?? 'Room server error.'));
        break;
      default:
        break;
    }
  }, [send, selectedTrackId, updatePeers, updateSnapshot]);

  const scheduleLocalPlay = useCallback((message: Record<string, unknown>) => {
    const trackId = String(message.trackId ?? '');
    const buffer = buffersRef.current.get(trackId);
    if (!buffer) {
      const track = tracksRef.current.find((item) => item.id === trackId);
      if (track) void loadTrackRef.current(track);
      if (!buffersRef.current.has(trackId)) {
        setError('The selected track is not decoded on this device yet.');
        return;
      }
    }
    const context = audioContextRef.current;
    const decoded = buffersRef.current.get(trackId);
    const fit = clockFitRef.current;
    if (!context || !decoded || !fit) {
      setError('Audio or clock is not ready on this device.');
      return;
    }
    const targetServerTime = Number(message.serverTimeToExecute);
    const targetTime = toAudioTime(context, targetServerTime, fit.offsetMs, nudgeRef.current);
    const offset = Math.min(decoded.duration, Math.max(0, Number(message.trackPositionSeconds) || 0));
    try { sourceRef.current?.stop(); } catch { /* source may already have ended */ }
    const source = context.createBufferSource();
    source.buffer = decoded;
    source.connect(lowPassRef.current ?? context.destination);
    source.onended = () => {
      if (sourceRef.current !== source) return;
      sourceRef.current = null;
      const elapsed = Math.max(0, performance.now() - playStartedAtPerfRef.current) / 1000;
      const reachedEnd = playStartedAtOffsetRef.current + elapsed >= decoded.duration - 0.15;
      if (playbackRef.current.status === 'playing' && playbackRef.current.trackId === trackId && reachedEnd) {
        setPlayback({ status: 'paused', trackId, trackPositionSeconds: decoded.duration, serverTimeToExecute: Date.now() });
        setCurrentTime(decoded.duration);
        if (roleRef.current === 'host') advanceQueueRef.current();
      }
    };
    sourceRef.current = source;
    source.start(targetTime, offset);
    setSelectedTrackId(trackId);
    setDuration(decoded.duration);
    setCurrentTime(offset);
    const actionId = String(message.actionId ?? '');
    playActionIdRef.current = actionId;
    playStartedAtPerfRef.current = performance.now() + (targetServerTime - (Date.now() + fit.offsetMs));
    playStartedAtOffsetRef.current = offset;
    setPlayback({ status: 'playing', trackId, trackPositionSeconds: offset, serverTimeToExecute: targetServerTime });
    setStatus('Scheduled local audio-buffer playback for the shared server timestamp.');
  }, []);
  useEffect(() => { scheduleLocalPlayRef.current = scheduleLocalPlay; }, [scheduleLocalPlay]);

  const scheduleLocalPause = useCallback((message: Record<string, unknown>) => {
    const context = audioContextRef.current;
    const fit = clockFitRef.current;
    if (!context || !fit) return;
    const targetTime = toAudioTime(context, Number(message.serverTimeToExecute), fit.offsetMs, nudgeRef.current);
    const source = sourceRef.current;
    if (source) {
      try { source.stop(targetTime); } catch { /* source is already stopped */ }
    }
    const trackId = String(message.trackId ?? '');
    const position = Math.max(0, Number(message.trackPositionSeconds) || 0);
    playStartedAtOffsetRef.current = position;
    playStartedAtPerfRef.current = performance.now() + (Number(message.serverTimeToExecute) - (Date.now() + fit.offsetMs));
    setPlayback({ status: 'paused', trackId, trackPositionSeconds: position, serverTimeToExecute: Number(message.serverTimeToExecute) });
    setCurrentTime(position);
    setStatus('Pause scheduled against the shared server clock.');
  }, []);
  useEffect(() => { scheduleLocalPauseRef.current = scheduleLocalPause; }, [scheduleLocalPause]);

  const loadTrack = useCallback(async (track: Track) => {
    if (buffersRef.current.has(track.id) || loadingRef.current.has(track.id)) return;
    loadingRef.current.add(track.id);
    setLoadingTrackIds((current) => [...current, track.id]);
    try {
      const context = await ensureAudio();
      const response = await fetch(track.url);
      if (!response.ok) throw new Error('Could not download ' + track.name + ' (' + response.status + ').');
      const data = await response.arrayBuffer();
      const buffer = await context.decodeAudioData(data);
      buffersRef.current.set(track.id, buffer);
      setLoadedTrackIds((current) => current.includes(track.id) ? current : [...current, track.id]);
      if (track.id === selectedTrackId || !selectedTrackId) {
        setSelectedTrackId(track.id);
        setDuration(buffer.duration);
      }
      send('track-ready', { trackId: track.id });
      setStatus('Decoded ' + track.name + '. This device is ready for synchronized playback.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      loadingRef.current.delete(track.id);
      setLoadingTrackIds((current) => current.filter((id) => id !== track.id));
    }
  }, [ensureAudio, selectedTrackId, send]);
  useEffect(() => { loadTrackRef.current = loadTrack; }, [loadTrack]);

  const scheduleNtp = useCallback(() => {
    if (ntpTimerRef.current !== null) window.clearTimeout(ntpTimerRef.current);
    const count = ntpSamplesRef.current.length;
    const interval = count < 32 ? 250 : 1000;
    ntpTimerRef.current = window.setTimeout(() => {
      try { send('ntp-probe', { t0: Date.now() }); } catch { /* socket may be reconnecting */ }
      scheduleNtp();
    }, interval);
  }, [send]);
  const startNtp = useCallback(() => {
    ntpSamplesRef.current = [];
    setClockFit(null);
    setClockReady(false);
    scheduleNtp();
  }, [scheduleNtp]);

  useEffect(() => {
    handleIncomingRef.current = handleIncoming;
  }, [handleIncoming]);

  const openSocket = useCallback(async () => {
    userClosedRef.current = false;
    const socket = new WebSocket(SIGNALING_URL);
    socketRef.current = socket;
    socket.onmessage = (event) => {
      let message: Record<string, unknown>;
      try { message = JSON.parse(String(event.data)) as Record<string, unknown>; } catch { return; }
      handleIncomingRef.current(message);
    };
    socket.onclose = () => {
      if (!userClosedRef.current && roleRef.current !== 'idle') {
        setStatus('Room connection lost. Buffered playback may continue until its current source ends.');
        setError('The room connection closed. Rejoin to synchronize again.');
      }
    };
    await new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        socket.close();
        reject(new Error('Room service did not respond. The free server may be waking from sleep; retry in a moment.'));
      }, 70_000);
      socket.onopen = () => { window.clearTimeout(timeout); resolve(); };
      socket.onerror = () => { window.clearTimeout(timeout); reject(new Error('Could not connect to the room service.')); };
    });
    return socket;
  }, []);

  const createRoom = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      await ensureAudio();
      const socket = await openSocket();
      const response = await request('create-room', { username });
      const snapshot = response.snapshot as Record<string, unknown>;
      const code = String(snapshot.roomCode ?? '');
      setHostToken(String(response.hostToken ?? ''));
      setRoomCode(code);
      setRole('host');
      updateSnapshot(snapshot);
      startNtp();
      setStatus('Room created. Upload audio to the shared queue; every Speaker will decode the same source independently.');
      return socket;
    } catch (cause) {
      setError(errorMessage(cause));
      throw cause;
    } finally {
      setBusy(false);
    }
  }, [ensureAudio, openSocket, request, startNtp, updateSnapshot, username]);

  const joinRoom = useCallback(async (codeValue?: string) => {
    const code = (codeValue ?? joinCode).trim().toUpperCase();
    if (!/^[A-Z2-9]{8}$/.test(code)) {
      setError('Enter the 8-character room code shown by the Host.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await ensureAudio();
      await openSocket();
      const response = await request('join-room', { roomCode: code, username });
      const snapshot = response.snapshot as Record<string, unknown>;
      setRoomCode(code);
      setRole('speaker');
      updateSnapshot(snapshot);
      startNtp();
      for (const track of (snapshot.tracks as Track[] ?? [])) void loadTrackRef.current(track);
      setStatus('Joined. Downloading and decoding the room queue on this device.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }, [ensureAudio, joinCode, openSocket, request, startNtp, updateSnapshot, username]);

  const uploadFiles = useCallback(async (files: FileList | File[]) => {
    if (roleRef.current !== 'host' || !roomCodeRef.current || !hostTokenRef.current) {
      setError('Only the Host can add audio files to this room.');
      return;
    }
    const list = Array.from(files).slice(0, MAX_QUEUE_FILES);
    if (list.length === 0) return;
    setBusy(true);
    setError('');
    try {
      for (const file of list) {
        if (!file.type.startsWith('audio/') && !/\.(mp3|m4a|aac|wav|ogg|opus|flac|webm)$/i.test(file.name)) {
          setStatus('Skipped ' + file.name + ': choose an audio file.');
          continue;
        }
        const response = await fetch(SIGNALING_HTTP + '/upload/' + roomCodeRef.current, {
          method: 'POST',
          headers: {
            authorization: 'Bearer ' + hostTokenRef.current,
            'content-type': file.type || 'audio/mpeg',
            'x-file-name': encodeURIComponent(file.name),
          },
          body: file,
        });
        const payload = await response.json() as { track?: Track; message?: string };
        if (!response.ok || !payload.track) throw new Error(payload.message ?? 'Upload failed (' + response.status + ').');
        setTracks((current) => current.some((track) => track.id === payload.track!.id) ? current : [...current, payload.track!]);
        void loadTrackRef.current(payload.track);
      }
      setStatus('Upload complete. Waiting for every connected browser to finish decoding the queue.');
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }, []);

  const playTrack = useCallback(async (trackId: string, offsetSeconds = 0) => {
    if (!trackId) return;
    const buffer = buffersRef.current.get(trackId);
    if (!buffer) {
      const track = tracksRef.current.find((item) => item.id === trackId);
      if (track) await loadTrackRef.current(track);
      if (!buffersRef.current.has(trackId)) return;
    }
    try {
      const response = await request('play-request', { trackId, trackPositionSeconds: offsetSeconds });
      setStatus('Scheduled for all ready devices at a shared future timestamp.');
      if (response.type === 'error') setError(String(response.message ?? 'Playback failed.'));
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }, [request]);

  const togglePlayback = useCallback(async () => {
    const current = playbackRef.current;
    if (current.status === 'playing') {
      try { await request('pause-request'); } catch (cause) { setError(errorMessage(cause)); }
      return;
    }
    const trackId = selectedTrackId || current.trackId || tracksRef.current[0]?.id || '';
    if (!trackId) {
      setError('Upload or add a track before starting playback.');
      return;
    }
    const offset = current.trackId === trackId ? current.trackPositionSeconds : 0;
    await playTrack(trackId, offset);
  }, [playTrack, request, selectedTrackId]);

  const selectAndPlay = useCallback((trackId: string) => {
    setSelectedTrackId(trackId);
    void playTrack(trackId, 0);
  }, [playTrack]);

  const skipTrack = useCallback((direction: -1 | 1) => {
    const queue = tracksRef.current;
    if (queue.length === 0) return;
    if (queue.length === 1) {
      if (repeat) selectAndPlay(queue[0].id);
      return;
    }
    const currentIndex = Math.max(0, queue.findIndex((track) => track.id === (playbackRef.current.trackId || selectedTrackId)));
    let nextIndex = currentIndex + direction;
    if (shuffle) {
      const possible = queue.map((_, index) => index).filter((index) => index !== currentIndex);
      nextIndex = possible[Math.floor(Math.random() * possible.length)] ?? currentIndex;
    }
    if (repeat && nextIndex < 0) nextIndex = queue.length - 1;
    if (repeat && nextIndex >= queue.length) nextIndex = 0;
    if (nextIndex < 0 || nextIndex >= queue.length) return;
    selectAndPlay(queue[nextIndex].id);
  }, [repeat, selectAndPlay, selectedTrackId, shuffle]);
  useEffect(() => { advanceQueueRef.current = () => skipTrack(1); }, [skipTrack]);

  const sendChat = useCallback(async () => {
    const message = chatDraft.trim().slice(0, 500);
    if (!message) return;
    try {
      await request('chat-message', { message });
      setChatDraft('');
    } catch (cause) { setError(errorMessage(cause)); }
  }, [chatDraft, request]);

  const loadActiveRooms = useCallback(async () => {
    setShowRooms((value) => !value);
    try {
      const response = await fetch(SIGNALING_HTTP + '/active-rooms');
      const payload = await response.json() as { rooms?: Array<Record<string, unknown>> };
      setActiveRooms(payload.rooms ?? []);
    } catch (cause) { setError(errorMessage(cause)); }
  }, []);

  const addMusicResult = useCallback(async (item: Record<string, unknown>) => {
    const roomCode = roomCodeRef.current;
    const hostToken = hostTokenRef.current;
    if (roleRef.current !== 'host' || !roomCode || !hostToken) {
      setError('Only the Host can add tracks to the shared queue.');
      return;
    }
    if (item.download_allowed !== true || typeof item.searchQuery !== 'string') {
      setError('This track is not available for download.');
      return;
    }
    const trackName = String(item.title ?? 'Track');
    if (!window.confirm('Confirm you have permission to download this recording and use it for synchronized playback under its displayed licence.')) return;
    setBusy(true);
    setError('');
    setStatus('Downloading ' + trackName + ' from Jamendo…');
    try {
      const response = await fetch(SIGNALING_HTTP + '/music/jamendo/add/' + roomCode, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + hostToken, 'content-type': 'application/json' },
        body: JSON.stringify({ trackId: item.id, query: item.searchQuery, authorizedUse: true }),
        signal: AbortSignal.timeout(90_000),
      });
      const payload = await response.json() as { track?: Track; message?: string; error?: string };
      if (!response.ok || !payload.track) throw new Error(payload.message ?? payload.error ?? 'Music import failed.');
      if (roomCodeRef.current !== roomCode || hostTokenRef.current !== hostToken) return;
      const track = payload.track;
      setTracks((current) => current.some((entry) => entry.id === track.id) ? current : [...current, track]);
      setSelectedTrackId(track.id);
      void loadTrackRef.current(track);
      setStatus('Added ' + track.name + ' to the shared queue.');
    } catch (cause) {
      if (roomCodeRef.current === roomCode) { setError(errorMessage(cause)); setStatus(''); }
    } finally { setBusy(false); }
  }, []);

  const importManualFile = useCallback(async (file: File, selection: NonNullable<typeof manualSelectionRef.current>) => {
    const { item, roomCode, hostToken } = selection;
    if (roleRef.current !== 'host' || roomCodeRef.current !== roomCode || hostTokenRef.current !== hostToken || manualAbortRef.current) return;
    if (!file.size || file.size > MAX_MANUAL_FILE_BYTES) {
      setError('Choose a non-empty audio or video file up to 40 MB.');
      return;
    }
    const title = String(item.title ?? '').trim();
    const artist = String(item.artist ?? '').trim();
    if (!title) return;
    if (!window.confirm('Confirm you are authorized to upload and share this file, and that it corresponds to ' + title + (artist ? ' by ' + artist : '') + '.')) return;
    const controller = new AbortController();
    manualAbortRef.current = controller;
    setBusy(true);
    setError('');
    setStatus('Uploading and converting ' + title + '…');
    try {
      const response = await fetch(SIGNALING_HTTP + '/music/manual/import/' + roomCode, {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + hostToken,
          'content-type': file.type || 'application/octet-stream',
          'x-track-title': encodeURIComponent(title),
          'x-track-artist': encodeURIComponent(artist),
          'x-authorized-use': 'true',
        },
        body: file,
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(260_000)]),
      });
      const payload = await response.json() as { track?: Track; message?: string; error?: string };
      if (roomCodeRef.current !== roomCode || hostTokenRef.current !== hostToken) return;
      if (!response.ok || !payload.track) throw new Error(payload.message ?? payload.error ?? 'Manual import failed.');
      const track = payload.track;
      setTracks((current) => current.some((entry) => entry.id === track.id) ? current : [...current, track]);
      setSelectedTrackId(track.id);
      void loadTrackRef.current(track);
      setStatus('Added ' + track.name + ' to the shared queue. Waiting for devices to decode it.');
    } catch (cause) {
      if (!controller.signal.aborted && roomCodeRef.current === roomCode && hostTokenRef.current === hostToken) {
        setError(errorMessage(cause));
        setStatus('');
      }
    } finally {
      if (manualAbortRef.current === controller) {
        manualAbortRef.current = null;
        setBusy(false);
      }
    }
  }, []);

  const chooseManualFile = useCallback((item: Record<string, unknown>) => {
    if (roleRef.current !== 'host' || !roomCodeRef.current || !hostTokenRef.current || manualAbortRef.current) return;
    manualSelectionRef.current = { item, roomCode: roomCodeRef.current, hostToken: hostTokenRef.current };
    manualFileRef.current?.click();
  }, []);

  const searchMusic = useCallback(async () => {
    const query = searchQuery.trim();
    const roomCode = roomCodeRef.current;
    const hostToken = hostTokenRef.current;
    if (!query || roleRef.current !== 'host' || !roomCode || !hostToken || searchAbortRef.current) return;
    const controller = new AbortController();
    searchAbortRef.current = controller;
    setSearchBusy(true);
    setSearchUnavailable('');
    setSearchResults([]);
    try {
      const response = await fetch(SIGNALING_HTTP + '/music/' + searchMode + '/search/' + roomCode + '?q=' + encodeURIComponent(query), {
        headers: { authorization: 'Bearer ' + hostToken },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(25_000)]),
        cache: 'no-store',
      });
      const payload = await response.json() as { items?: Array<Record<string, unknown>>; message?: string; error?: string };
      if (roomCodeRef.current !== roomCode || hostTokenRef.current !== hostToken) return;
      if (!response.ok) throw new Error(payload.message ?? payload.error ?? 'Music search is unavailable.');
      const results = Array.isArray(payload.items) ? payload.items : [];
      setSearchResults(results.map((item) => ({ ...item, searchQuery: query })));
      if (!results.length) setSearchUnavailable('No matching tracks. Try another title or artist.');
    } catch (cause) {
      if (!controller.signal.aborted && roomCodeRef.current === roomCode && hostTokenRef.current === hostToken) setSearchUnavailable(errorMessage(cause));
    } finally {
      if (searchAbortRef.current === controller) {
        searchAbortRef.current = null;
        setSearchBusy(false);
      }
    }
  }, [searchQuery, searchMode]);

  const closeSession = useCallback((announce = true) => {
    userClosedRef.current = !announce;
    if (announce && socketRef.current?.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({ type: 'leave-room' }));
    }
    socketRef.current?.close();
    socketRef.current = null;
    for (const pending of pendingRef.current.values()) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error('Room closed.'));
    }
    pendingRef.current.clear();
    if (ntpTimerRef.current !== null) window.clearTimeout(ntpTimerRef.current);
    ntpTimerRef.current = null;
    if (metronomeTimerRef.current !== null) window.clearInterval(metronomeTimerRef.current);
    metronomeTimerRef.current = null;
    try { sourceRef.current?.stop(); } catch { /* no source */ }
    sourceRef.current = null;
    buffersRef.current.clear();
    loadingRef.current.clear();
    setTracks([]);
    setLoadedTrackIds([]);
    setPeers([]);
    setChat([]);
    setSearchResults([]);
    setSearchUnavailable('');
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
    manualAbortRef.current?.abort();
    manualAbortRef.current = null;
    manualSelectionRef.current = null;
    setSearchBusy(false);
    setBusy(false);
    setRoomCode('');
    setHostToken('');
    setRole('idle');
    setPlayback({ status: 'paused', trackId: null, trackPositionSeconds: 0, serverTimeToExecute: Date.now() });
    setCurrentTime(0);
    setDuration(0);
    setClockFit(null);
    setClockReady(false);
    setLoadingTrackIds([]);
    setStatus('Disconnected.');
    setError('');
  }, []);
  useEffect(() => { closeSessionRef.current = closeSession; }, [closeSession]);

  const movePosition = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointermove' && event.buttons !== 1) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.round(Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100)));
    const y = Math.round(Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100)));
    setMyPosition({ x, y });
    try { send('set-position', { x, y }); } catch { /* disconnected */ }
  }, [send]);

  const applyNudge = useCallback((value: number) => {
    const next = Math.max(-500, Math.min(500, value));
    setNudgeMs(next);
    try { send('set-nudge', { nudgeMs: next }); } catch { /* disconnected */ }
  }, [send]);

  useEffect(() => {
    if (!roomCode) return;
    try { send('set-position', myPosition); } catch { /* not connected yet */ }
  }, [roomCode, myPosition, send]);

  useEffect(() => {
    const context = audioContextRef.current;
    if (!context || !playbackRef.current.trackId) return;
    if (playbackRef.current.status === 'playing') {
      const elapsed = Math.max(0, performance.now() - playStartedAtPerfRef.current) / 1000;
      setCurrentTime(Math.min(duration || Number.POSITIVE_INFINITY, playStartedAtOffsetRef.current + elapsed));
    } else {
      setCurrentTime(playbackRef.current.trackPositionSeconds);
    }
  }, [duration, playback.status, playback.serverTimeToExecute]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (playbackRef.current.status === 'playing') {
        const elapsed = Math.max(0, performance.now() - playStartedAtPerfRef.current) / 1000;
        setCurrentTime(Math.min(duration || Number.POSITIVE_INFINITY, playStartedAtOffsetRef.current + elapsed));
      } else {
        setCurrentTime(playbackRef.current.trackPositionSeconds);
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [duration]);

  useEffect(() => {
    const context = audioContextRef.current;
    const fit = clockFitRef.current;
    if (metronomeTimerRef.current !== null) window.clearInterval(metronomeTimerRef.current);
    metronomeTimerRef.current = null;
    if (!context || !metronomeEnabled || !clockReady || !fit || metronomeStartAt === null) return;

    const intervalMs = 60_000 / metronomeBpm;
    const serverNow = Date.now() + fit.offsetMs;
    let firstBeatAt = metronomeStartAt;
    if (firstBeatAt <= serverNow) {
      firstBeatAt += Math.ceil((serverNow - firstBeatAt) / intervalMs) * intervalMs;
    }
    nextBeatTimeRef.current = toAudioTime(context, firstBeatAt, fit.offsetMs, nudgeRef.current);
    const interval = 60 / metronomeBpm;
    metronomeTimerRef.current = window.setInterval(() => {
      const ctx = audioContextRef.current;
      if (!ctx || ctx.state !== 'running') return;
      const horizon = ctx.currentTime + 0.15;
      while (nextBeatTimeRef.current < horizon) {
        const oscillator = ctx.createOscillator();
        const gain = ctx.createGain();
        oscillator.type = 'sine';
        oscillator.frequency.value = 1000;
        gain.gain.setValueAtTime(0.0001, nextBeatTimeRef.current);
        gain.gain.exponentialRampToValueAtTime(0.22, nextBeatTimeRef.current + 0.002);
        gain.gain.exponentialRampToValueAtTime(0.0001, nextBeatTimeRef.current + 0.035);
        oscillator.connect(gain);
        gain.connect(ctx.destination);
        oscillator.start(nextBeatTimeRef.current);
        oscillator.stop(nextBeatTimeRef.current + 0.04);
        nextBeatTimeRef.current += interval;
      }
    }, 25);
    return () => {
      if (metronomeTimerRef.current !== null) window.clearInterval(metronomeTimerRef.current);
      metronomeTimerRef.current = null;
    };
  }, [clockReady, metronomeEnabled, metronomeBpm, metronomeStartAt, playback.trackId]);

  useEffect(() => () => {
    userClosedRef.current = true;
    socketRef.current?.close();
    if (ntpTimerRef.current !== null) window.clearTimeout(ntpTimerRef.current);
    if (metronomeTimerRef.current !== null) window.clearInterval(metronomeTimerRef.current);
    try { sourceRef.current?.stop(); } catch { /* no source */ }
    audioContextRef.current?.close().catch(() => undefined);
  }, []);

  const canControl = role === 'host' || permissions === 'everyone';
  const selectedTrack = tracks.find((track) => track.id === selectedTrackId) ?? tracks[0] ?? null;
  const loadedCount = selectedTrack ? peers.filter((peer) => peer.readyTrackIds.includes(selectedTrack.id)).length : 0;
  const canPlay = Boolean(selectedTrack && loadedTrackIds.includes(selectedTrack.id) && clockReady &&
    loadedCount >= peers.length && peers.length > 0 && canControl);

  useEffect(() => {
    if (selectedTrack) {
      const buffer = buffersRef.current.get(selectedTrack.id);
      if (buffer) setDuration(buffer.duration);
    }
  }, [selectedTrackId, tracks]);

  const connected = socketRef.current?.readyState === WebSocket.OPEN;
  const isPlaying = playback.status === 'playing';
  const readiness = !connected ? 'Disconnected' : !selectedTrack ? 'Waiting for tracks' : !clockReady ? 'Syncing clock' : peers.length === 0 || loadedCount < peers.length ? 'Waiting for devices' : !loadedTrackIds.includes(selectedTrack.id) ? 'Loading track' : isPlaying ? 'Playing' : 'Ready';
  const copyRoomCode = async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setError('');
      setStatus('Room code copied.');
    } catch {
      setError('Could not copy the code. Select and copy it manually.');
    }
  };

  const seek = (value: number) => {
    if (!selectedTrack || !canControl) return;
    if (isPlaying) void playTrack(selectedTrack.id, value);
    else void request('seek-paused', { trackId: selectedTrack.id, trackPositionSeconds: value }).catch((cause) => setError(errorMessage(cause)));
  };

  useEffect(() => {
    const log = chatLogRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [chat, role]);

  const showFeedback = Boolean(error || (role !== 'idle' && status) || (status && status !== 'Create a room or join an existing room.' && status !== 'Disconnected.'));
  const feedback = showFeedback && <div className={'lite-feedback' + (error ? ' has-error' : '')} role={error ? 'alert' : 'status'}>{error || status}</div>;

  return (
    <main id="main-content" className="lite-page">
      {role === 'idle' ? (
        <section className="lite-lobby" aria-label="Create or join a listening room">
          <div className="lite-lobby-heading">
            <div className="lite-lobby-icon"><Headphones size={29} aria-hidden="true" /></div>
            <h1>Listen together</h1>
            <p>Host a room or join one to play music in sync.</p>
          </div>
          <label className="lite-field">Device name
            <input className="lite-input" maxLength={32} value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Your device name" autoComplete="off" />
          </label>
          <div className="lite-lobby-options">
            <section className="lite-panel lite-lobby-option">
              <Radio size={24} aria-hidden="true" />
              <h2>Create a room</h2>
              <p>Start a session, add tracks and invite other devices.</p>
              <button className="lite-button lite-primary" disabled={busy} onClick={() => void createRoom().catch(() => undefined)}><Plus size={18} aria-hidden="true" /> {busy ? 'Connecting…' : 'Create room'}</button>
            </section>
            <form className="lite-panel lite-lobby-option" onSubmit={(event) => { event.preventDefault(); if (!busy) void joinRoom(); }}>
              <Headphones size={24} aria-hidden="true" />
              <h2>Join a room</h2>
              <p>Enter the room code from your host.</p>
              <div className="lite-join">
                <input className="lite-input lite-code-input" aria-label="Room code" maxLength={8} autoCapitalize="characters" autoComplete="off" value={joinCode} onChange={(event) => setJoinCode(event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, ''))} placeholder="8-character code" required />
                <button className="lite-button lite-secondary" disabled={busy || joinCode.length !== 8}>Join</button>
              </div>
            </form>
          </div>
          <div className="lite-discover">
            <button className="lite-button lite-quiet" aria-expanded={showRooms} disabled={busy} onClick={() => void loadActiveRooms()}><Users size={17} aria-hidden="true" /> Discover active rooms <ChevronDown size={16} aria-hidden="true" /></button>
            {showRooms && <div className="bs-active-rooms">
              {activeRooms.length === 0 ? <p>No active rooms found.</p> : activeRooms.map((room) => (
                <button key={String(room.roomCode)} disabled={busy} onClick={() => { setJoinCode(String(room.roomCode)); void joinRoom(String(room.roomCode)); }}>
                  <strong>{String(room.roomCode)}</strong><span>{String(room.listeners)} speakers · {String(room.trackCount)} tracks</span>
                </button>
              ))}
            </div>}
          </div>
          {feedback}
        </section>
      ) : (
        <section className="lite-workspace">
          <header className="lite-room-header">
            <div className="lite-room-identity">
              <div className="lite-room-emblem"><AudioLines size={24} aria-hidden="true" /></div>
              <div>
                <h1>Listening room</h1>
                <div className="lite-room-meta"><span className={'lite-dot' + (connected ? ' is-online' : '')} /> {connected ? 'Connected' : 'Disconnected'} <span aria-hidden="true">·</span> {role === 'host' ? 'You’re the host' : 'Joined as speaker'}</div>
              </div>
            </div>
            <div className="lite-room-actions">
              <div className="lite-room-code"><span>Room code</span><strong>{roomCode}</strong><button className="lite-icon-button" aria-label="Copy room code" title="Copy room code" onClick={() => void copyRoomCode()}><Copy size={17} aria-hidden="true" /></button></div>
              <button className="lite-button lite-leave" onClick={() => closeSession()}><LogOut size={17} aria-hidden="true" /> <span>Leave room</span></button>
            </div>
          </header>
          {feedback}
          <div className="lite-room-grid">
            <div className="lite-main-column">
              <section className="lite-panel lite-player" aria-label="Room player">
                <div className="lite-player-heading">
                  <div className={'lite-track-art' + (isPlaying ? ' is-playing' : '')}><Music2 size={41} strokeWidth={1.55} aria-hidden="true" /></div>
                  <div className="lite-track-info">
                    <span className="lite-player-label">{isPlaying ? 'Now playing' : 'Room player'}</span>
                    <h2 title={selectedTrack?.name}>{selectedTrack?.name ?? 'No track selected'}</h2>
                    <p>{selectedTrack?.artist || (selectedTrack ? formatBytes(selectedTrack.size) : 'Add tracks to start listening.')}</p>
                    <div className="lite-readiness"><span className={'lite-dot' + (connected && clockReady ? ' is-online' : '')} /> {readiness}{selectedTrack && <span> · {loadedCount}/{peers.length} devices ready</span>}</div>
                  </div>
                </div>
                <div className="lite-transport">
                  <div className="bs-progress">
                    <span>{formatTime(currentTime)}</span>
                    <input type="range" aria-label="Playback position" min="0" max={Math.max(1, duration)} step="0.05" value={Math.min(currentTime, duration || 0)} disabled={!selectedTrack || !canControl} onChange={(event) => setCurrentTime(Number(event.target.value))} onPointerUp={(event) => seek(Number(event.currentTarget.value))} onKeyUp={(event) => { if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) seek(Number(event.currentTarget.value)); }} />
                    <span>{formatTime(duration)}</span>
                  </div>
                  <div className="lite-transport-row">
                    <div className="lite-controls">
                      <button className="lite-icon-button lite-toggle" aria-label="Shuffle" title="Shuffle" aria-pressed={shuffle} disabled={!canControl} onClick={() => setShuffle((value) => !value)}><Shuffle size={19} aria-hidden="true" /></button>
                      <button className="lite-icon-button" aria-label="Previous track" title="Previous track" disabled={!canControl || tracks.length < 2} onClick={() => skipTrack(-1)}><SkipBack size={22} fill="currentColor" aria-hidden="true" /></button>
                      <button className="lite-play" aria-label={isPlaying ? 'Pause' : 'Play'} title={isPlaying ? 'Pause' : 'Play'} disabled={!canControl || (!canPlay && !isPlaying)} onClick={() => void togglePlayback()}>{isPlaying ? <Pause size={24} fill="currentColor" aria-hidden="true" /> : <Play size={24} fill="currentColor" aria-hidden="true" />}</button>
                      <button className="lite-icon-button" aria-label="Next track" title="Next track" disabled={!canControl || tracks.length < 2} onClick={() => skipTrack(1)}><SkipForward size={22} fill="currentColor" aria-hidden="true" /></button>
                      <button className="lite-icon-button lite-toggle" aria-label="Repeat queue" title="Repeat queue" aria-pressed={repeat} disabled={!canControl} onClick={() => setRepeat((value) => !value)}><Repeat size={19} aria-hidden="true" /></button>
                    </div>
                    <label className="lite-volume"><Volume2 size={19} aria-hidden="true" /><input type="range" aria-label="My device volume" min="0" max="100" value={Math.round(volume * 100)} onChange={(event) => { const next = Number(event.target.value) / 100; setVolume(next); if (masterGainRef.current && audioContextRef.current) masterGainRef.current.gain.setTargetAtTime(next, audioContextRef.current.currentTime, 0.03); }} /><span>{Math.round(volume * 100)}%</span></label>
                  </div>
                  {!canControl && <p className="lite-note">Playback is controlled by the host.</p>}
                </div>
              </section>

              <section className="lite-panel lite-queue-panel" aria-label="Session playlist">
                <div className="lite-panel-heading">
                  <div><h2>Session playlist <span className="lite-count">{tracks.length}</span></h2><p>Shared with all connected devices.</p></div>
                  {role === 'host' && <label className={'lite-button lite-primary lite-upload' + (busy ? ' is-disabled' : '')}><Plus size={18} aria-hidden="true" /> {busy ? 'Preparing…' : 'Add files'}<input type="file" aria-label="Add audio files" accept="audio/*" disabled={busy} multiple onChange={(event) => { if (event.target.files?.length) void uploadFiles(event.target.files); event.currentTarget.value = ''; }} /></label>}
                </div>
                  {tracks.length === 0 ? <div className="lite-empty"><ListMusic size={25} aria-hidden="true" /><strong>Your queue is empty</strong><p>{role === 'host' ? 'Add audio files to get the room listening.' : 'Waiting for the host to add tracks.'}</p></div> : (
                    <div className="bs-queue">
                      {tracks.map((track, index) => {
                        const ready = peers.filter((peer) => peer.readyTrackIds.includes(track.id)).length;
                        const ownReady = loadedTrackIds.includes(track.id);
                        const loading = loadingTrackIds.includes(track.id);
                        return <div className={selectedTrack?.id === track.id ? 'bs-track is-selected' : 'bs-track'} key={track.id}>
                          <button className="bs-track-select" aria-current={selectedTrack?.id === track.id ? 'true' : undefined} onClick={() => { setSelectedTrackId(track.id); if (canControl) void request('select-track', { trackId: track.id }).catch((cause) => setError(errorMessage(cause))); }}>
                            <span>{selectedTrack?.id === track.id ? <AudioLines size={16} aria-hidden="true" /> : index + 1}</span><strong title={track.name}>{track.name}</strong><small>{formatBytes(track.size)} · {ready}/{peers.length} devices ready</small>
                          </button>
                          <span className={ownReady ? 'bs-track-state is-ready' : 'bs-track-state'}>{ownReady ? 'Ready' : loading ? 'Loading' : 'Waiting'}</span>
                          {role === 'host' && <div className="bs-track-actions">
                            <button className="lite-icon-button" disabled={index === 0} aria-label={`Move ${track.name} up`} onClick={() => {
                              const reordered = [...tracks];
                              [reordered[index - 1], reordered[index]] = [reordered[index], reordered[index - 1]];
                              void request('reorder-tracks', { trackIds: reordered.map((item) => item.id) }).catch((cause) => setError(errorMessage(cause)));
                            }}><ArrowUp size={16} aria-hidden="true" /></button>
                            <button className="lite-icon-button" disabled={index === tracks.length - 1} aria-label={`Move ${track.name} down`} onClick={() => {
                              const reordered = [...tracks];
                              [reordered[index], reordered[index + 1]] = [reordered[index + 1], reordered[index]];
                              void request('reorder-tracks', { trackIds: reordered.map((item) => item.id) }).catch((cause) => setError(errorMessage(cause)));
                            }}><ArrowDown size={16} aria-hidden="true" /></button>
                            <button className="lite-icon-button lite-remove" aria-label={`Remove ${track.name}`} onClick={() => { void request('remove-track', { trackId: track.id }).catch((cause) => setError(errorMessage(cause))); }}><Trash2 size={16} aria-hidden="true" /></button>
                          </div>}
                          {track.provider === 'jamendo' && <small className="bs-track-credit">{track.artist} · <a href={track.sourcePageUrl} target="_blank" rel="noopener noreferrer">Jamendo</a> · <a href={track.licenseUrl} target="_blank" rel="noopener noreferrer">{track.license}</a></small>}
                          {track.provider === 'manual' && <small className="bs-track-credit">{track.artist ? track.artist + ' · ' : ''}User-imported file</small>}
                        </div>;
                      })}
                    </div>
                  )}

                {role === 'host' && <p className="lite-note lite-upload-note">Up to {MAX_QUEUE_FILES} files per selection · 40 MB per track</p>}
                {role === 'host' && <details className="lite-details lite-search-panel">
                  <summary><Search size={18} aria-hidden="true" /><span>Find music</span><ChevronDown size={17} aria-hidden="true" /></summary>
                  <div className="lite-details-body">
                  <p className="lite-note">{searchMode === 'catalog' ? 'Download opens YTMP3 in a new tab with the title and artist. Check the recording, then return and import a file you have permission to share.' : 'Search independent music with artist-approved downloads on Jamendo.'}</p>
                  <div className="bs-search-modes" role="group" aria-label="Music search source">
                    {(['catalog', 'jamendo'] as const).map((mode) => <button key={mode} type="button" aria-pressed={searchMode === mode} disabled={searchBusy || busy} className={'lite-button lite-secondary' + (searchMode === mode ? ' is-active' : '')} onClick={() => { if (mode !== searchMode) { setSearchMode(mode); setSearchResults([]); setSearchUnavailable(''); } }}>{mode === 'catalog' ? 'Song discovery' : 'Jamendo downloads'}</button>)}
                  </div>
                  <div className="bs-search"><input type="search" className="lite-input" aria-label="Search song title or artist" value={searchQuery} maxLength={120} disabled={searchBusy} onChange={(event) => setSearchQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !searchBusy) void searchMusic(); }} placeholder="Search song title or artist" /><button className="lite-button lite-secondary" disabled={searchBusy || !searchQuery.trim()} onClick={() => void searchMusic()}>{searchBusy ? 'Searching…' : 'Search'}</button></div>
                  <input ref={manualFileRef} type="file" hidden accept="audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.mp4,.mkv,.webm,.mov" onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    const selection = manualSelectionRef.current;
                    event.currentTarget.value = '';
                    manualSelectionRef.current = null;
                    if (file && selection) void importManualFile(file, selection);
                  }} />
                  {searchUnavailable && <p className="lite-note">{searchUnavailable}</p>}
                  {searchMode === 'catalog' && searchResults.length > 0 && <p className="lite-note">Metadata only · Select an audio or video file (max 40 MB, 10 minutes). The chosen title and artist label your imported file; the recording is not verified by audio fingerprint.</p>}
                  {searchResults.map((item, index) => <div className="bs-search-result" key={String(item.id ?? index) + ':' + index}>
                    <span><strong>{String(item.title ?? 'Track')}</strong>{searchMode === 'jamendo'
                      ? <small>{String(item.creator ?? '')} · <a href={String(item.source_page_url)} target="_blank" rel="noopener noreferrer">Jamendo</a> · <a href={String(item.license_url)} target="_blank" rel="noopener noreferrer">{String(item.license ?? '')}</a></small>
                      : <small>{String(item.artist ?? '')}{typeof item.duration === 'number' ? ' · ' + formatTime(item.duration / 1000) : ''}</small>}</span>
                    {searchMode === 'jamendo'
                      ? <button className="lite-button lite-quiet" disabled={busy || item.download_allowed !== true} onClick={() => void addMusicResult(item)}>{item.download_allowed !== true ? 'Download unavailable' : busy ? 'Downloading…' : 'Add to queue'}</button>
                      : <div className="bs-search-actions"><a className="lite-button lite-quiet" href={catalogSourceUrl(item)} target="_blank" rel="noopener noreferrer">Find source</a><a className="lite-button lite-secondary" href={downloadSearchUrl(item)} target="_blank" rel="noopener noreferrer" aria-label={'Download via YTMP3 in a new tab for ' + String(item.title)}>Download ↗</a><button className="lite-button lite-secondary" disabled={busy} onClick={() => chooseManualFile(item)}>Import file</button></div>}
                  </div>)}

                  </div>
                </details>}
              </section>
            </div>

            <aside className="lite-side-column" aria-label="Room activity">
              <section className="lite-panel lite-devices-panel">
                <div className="lite-panel-heading"><div><h2><Users size={19} aria-hidden="true" /> Devices <span className="lite-count">{peers.length}</span></h2></div></div>
                <div className="lite-device-list">
                  {peers.length === 0 && <p className="lite-note">Waiting for devices…</p>}
                  {peers.map((peer) => {
                    const isSelf = peer.peerId === peerIdRef.current;
                    const ready = selectedTrack && peer.readyTrackIds.includes(selectedTrack.id);
                    return <div key={peer.peerId} className="lite-device">
                      <div className="lite-device-avatar">{peer.role === 'host' ? <Radio size={19} aria-hidden="true" /> : <Headphones size={19} aria-hidden="true" />}</div>
                      <div className="lite-device-info"><strong title={peer.username}>{peer.username}{isSelf ? ' (you)' : ''}</strong><small>{peer.role === 'host' ? 'Host' : 'Speaker'} · {peer.rttMs ? peer.rttMs.toFixed(0) + ' ms RTT' : 'Syncing'}</small></div>
                      {ready ? <span className="lite-device-ready" title="Track ready" aria-label="Track ready"><Check size={17} aria-hidden="true" /></span> : <span className="lite-dot" title={selectedTrack ? 'Waiting for track' : 'No track selected'} />}
                    </div>;
                  })}
                </div>
                <div className="lite-device-footer"><span>Room clock</span><strong>{clockReady ? 'Stable' : 'Acquiring'}{clockFit && <small> · {clockFit.rttMedianMs.toFixed(0)} ms RTT</small>}</strong></div>
              </section>
              <section className="lite-panel lite-chat-panel">
                <div className="lite-panel-heading"><h2><MessageCircle size={19} aria-hidden="true" /> Room chat</h2></div>
                  <div className="bs-chat-log" ref={chatLogRef} role="log" aria-live="polite" aria-relevant="additions">{chat.length === 0 ? <p className="bs-chat-empty">No messages yet.</p> : chat.map((item) => <p key={item.id}><strong>{item.username}</strong><span>{item.message}</span></p>)}</div>
                  <div className="bs-search"><input type="text" className="lite-input" aria-label="Room chat message" autoComplete="off" value={chatDraft} maxLength={500} onChange={(event) => setChatDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void sendChat(); }} placeholder="Send a room message" /><button className="lite-icon-button lite-send" aria-label="Send message" onClick={() => void sendChat()} disabled={!chatDraft.trim()}><Send size={18} aria-hidden="true" /></button></div>

              </section>
            </aside>

            <details className="lite-panel lite-settings lite-details">
              <summary><Settings2 size={21} aria-hidden="true" /><span>Audio & room settings<small>Timing, spatial audio, metronome and permissions</small></span><ChevronDown size={19} aria-hidden="true" /></summary>
              <div className="lite-settings-grid">
                <div className="lite-settings-group">
                  <div><h3>Timing & output</h3><p>Timing nudge affects only this device.</p></div>
                  <div className="bs-timing-grid">
                    <div><span>Clock readiness</span><b>{clockReady ? 'Stable' : 'Acquiring'}</b></div>
                    <div><span>Clock residual</span><b>{clockFit ? clockFit.residualMs.toFixed(2) + ' ms' : '—'}</b></div>
                    <div><span>Round trip</span><b>{clockFit ? clockFit.rttMedianMs.toFixed(1) + ' ms' : '—'}</b></div>
                    <div><span>Clock skew</span><b>{clockFit ? clockFit.skewPpm.toFixed(1) + ' ppm' : '—'}</b></div>
                  </div>
                  <label className="bs-slider">Timing nudge <b>{nudgeMs > 0 ? '+' : ''}{nudgeMs} ms</b><input type="range" min="-500" max="500" step="1" value={nudgeMs} onChange={(event) => applyNudge(Number(event.target.value))} /></label>
                  <label className="bs-slider">Low-pass cutoff <b>{lowPassFrequency >= 20_000 ? 'Off' : lowPassFrequency.toLocaleString() + ' Hz'}</b><input type="range" min="500" max={20_000} step="100" value={lowPassFrequency} disabled={!canControl} onChange={(event) => { const next = Number(event.target.value); setLowPassFrequency(next); try { send('set-low-pass', { frequency: next }); } catch { /* disconnected */ } }} /></label>
                </div>

                <div className="lite-settings-group">
                  <div><h3>Spatial audio</h3><p>Position devices to adjust their relative gain and stereo pan.</p></div>
                  <div className="bs-spatial-layout">
                    <div className="bs-spatial-stage" onPointerDown={movePosition} onPointerMove={movePosition}>
                      {peers.map((peer, index) => <span key={peer.peerId} className={peer.peerId === peerIdRef.current ? 'bs-spatial-peer is-self' : 'bs-spatial-peer'} style={{ left: peer.position.x + '%', top: peer.position.y + '%' }}>{index + 1}</span>)}
                      <span className="bs-spatial-listener" style={{ left: listenerPosition.x + '%', top: listenerPosition.y + '%' }}>LISTEN</span>
                    </div>
                    <div className="bs-spatial-controls">
                      <label><input type="checkbox" checked={spatialEnabled} disabled={!canControl} onChange={(event) => { setSpatialEnabled(event.target.checked); try { send('set-spatial-enabled', { enabled: event.target.checked }); } catch { /* disconnected */ } }} /> Enable spatial audio</label>
                      <small>Tap or drag in the map to move your device. Use the sliders to position the listener.</small>
                      <label>Listener X <input type="range" min="0" max="100" value={listenerPosition.x} disabled={!canControl} onChange={(event) => { const x = Number(event.target.value); setListenerPosition((old) => ({ ...old, x })); try { send('set-listener-position', { x, y: listenerPosition.y }); } catch { /* disconnected */ } }} /></label>
                      <label>Listener Y <input type="range" min="0" max="100" value={listenerPosition.y} disabled={!canControl} onChange={(event) => { const y = Number(event.target.value); setListenerPosition((old) => ({ ...old, y })); try { send('set-listener-position', { x: listenerPosition.x, y }); } catch { /* disconnected */ } }} /></label>
                    </div>
                  </div>
                </div>

                <div className="lite-settings-group">
                  <h3>Metronome</h3>
                  <div className="bs-metronome">
                    <label><input type="checkbox" checked={metronomeEnabled} disabled={!canControl} onChange={(event) => { const enabled = event.target.checked; setMetronomeEnabled(enabled); try { send('set-metronome', { enabled, bpm: metronomeBpm }); } catch { /* disconnected */ } }} /> Enable click</label>
                    <label>BPM <input type="range" min="30" max="240" value={metronomeBpm} disabled={!canControl} onChange={(event) => { const bpm = Number(event.target.value); setMetronomeBpm(bpm); try { send('set-metronome', { enabled: metronomeEnabled, bpm }); } catch { /* disconnected */ } }} /></label>
                    <strong>{metronomeBpm} BPM</strong>
                  </div>
                </div>

                {role === 'host' && (
                  <div className="lite-settings-group">
                    <h3>Room permissions</h3>
                    <label className="bs-permissions">Allow all devices to control playback <input type="checkbox" checked={permissions === 'everyone'} onChange={(event) => { const next = event.target.checked ? 'everyone' : 'host'; setPermissions(next); void request('set-permissions', { permissions: next }).catch((cause) => setError(errorMessage(cause))); }} /></label>
                    <label className="bs-slider">Room volume <b>{Math.round(globalVolume * 100)}%</b><input type="range" min="0" max="100" value={Math.round(globalVolume * 100)} onChange={(event) => { const next = Number(event.target.value) / 100; setGlobalVolume(next); try { send('set-global-volume', { volume: next }); } catch { /* disconnected */ } }} /></label>
                  </div>
                )}


              </div>
            </details>
          </div>
        </section>
      )}
    </main>
  );
}
