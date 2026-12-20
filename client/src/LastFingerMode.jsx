import React, { useState, useRef, useEffect } from 'react';
import { io } from 'socket.io-client';
import { ArrowLeft, RotateCcw, Trophy, AlertTriangle, Hand, Play, Sparkles, Users, Copy, Check } from 'lucide-react';

const QUADRANTS = [
  { id: 0, bg: 'from-rose-600/30 to-rose-900/40', border: 'border-rose-500/50', text: 'text-rose-300', badge: 'bg-rose-500' },
  { id: 1, bg: 'from-cyan-600/30 to-cyan-900/40', border: 'border-cyan-500/50', text: 'text-cyan-300', badge: 'bg-cyan-500' },
  { id: 2, bg: 'from-emerald-600/30 to-emerald-900/40', border: 'border-emerald-500/50', text: 'text-emerald-300', badge: 'bg-emerald-500' },
  { id: 3, bg: 'from-amber-500/30 to-amber-900/40', border: 'border-amber-500/50', text: 'text-amber-300', badge: 'bg-amber-500' },
];

export default function LastFingerMode({
  username = '',
  initialBet = '',
  initialRoomName = '',
  initialMaxPlayers = 4,
  initialIsPublic = true,
  autoCreate = false,
  onBack,
}) {
  const [myName, setMyName] = useState(username);
  const [bet, setBet] = useState(initialBet);
  const [joinCode, setJoinCode] = useState('');
  const [error, setError] = useState('');
  const [room, setRoom] = useState(null);
  const [localHolding, setLocalHolding] = useState(false);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(Date.now());

  const socketRef = useRef(null);
  const localHoldingRef = useRef(false);
  localHoldingRef.current = localHolding;

  useEffect(() => {
    const serverUrl =
      window.location.hostname === 'localhost'
        ? 'http://localhost:3001'
        : window.location.origin;
    const s = io(serverUrl, { transports: ['websocket', 'polling'] });
    socketRef.current = s;

    s.on('lf:state', (nextRoom) => {
      setRoom(nextRoom);
      setError('');
      if (nextRoom.status !== 'active') {
        setLocalHolding(false);
      }
    });

    s.on('lf:error', (msg) => {
      setError(msg);
    });

    s.on('lf:kicked', (msg) => {
      setRoom(null);
      setError(msg || 'Odadan atıldınız.');
    });

    if (autoCreate && username.trim()) {
      s.on('connect', () => {
        s.emit('lf:create', {
          name: username.trim(),
          roomName: initialRoomName.trim(),
          maxPlayers: initialMaxPlayers,
          isPublic: initialIsPublic,
          bet: initialBet.trim(),
        });
      });
    }

    return () => {
      s.disconnect();
    };
  }, []);

  useEffect(() => {
    if (room?.status !== 'active') return;
    const interval = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(interval);
  }, [room?.status]);

  const handleCreate = () => {
    if (!myName.trim()) return setError('Lütfen kendi ismini yaz!');
    setError('');
    socketRef.current?.emit('lf:create', {
      name: myName.trim(),
      roomName: initialRoomName.trim(),
      maxPlayers: initialMaxPlayers,
      isPublic: initialIsPublic,
      bet: bet.trim(),
    });
  };

  const handleKick = (targetSocketId) => {
    if (!room) return;
    socketRef.current?.emit('lf:kick', { roomId: room.id, targetSocketId });
  };

  const handleJoin = () => {
    if (!myName.trim()) return setError('Lütfen kendi ismini yaz!');
    if (!joinCode.trim()) return setError('Lütfen oda kodunu yaz!');
    setError('');
    socketRef.current?.emit('lf:join', { roomId: joinCode.trim().toUpperCase(), name: myName.trim() });
  };

  const handleStart = () => {
    if (!room) return;
    socketRef.current?.emit('lf:start', { roomId: room.id });
  };

  const handleReset = () => {
    if (!room) return;
    socketRef.current?.emit('lf:reset', { roomId: room.id });
  };

  const copyCode = () => {
    if (!room?.id) return;
    navigator.clipboard?.writeText(room.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const isObjectCheat = (touch) => {
    const rx = touch.radiusX || 0;
    const ry = touch.radiusY || 0;
    return rx > 42 || ry > 42;
  };

  const handleTouchStart = (isMine, player, e) => {
    if (!isMine || !player || player.eliminated || room?.status !== 'active') return;
    e.preventDefault();

    if (e.targetTouches.length > 1) {
      setLocalHolding(false);
      socketRef.current?.emit('lf:eliminate', {
        roomId: room.id,
        reason: 'Birden fazla temas / cisim algılandı!',
      });
      return;
    }

    const touch = e.targetTouches[0];
    if (touch && isObjectCheat(touch)) {
      setLocalHolding(false);
      socketRef.current?.emit('lf:eliminate', {
        roomId: room.id,
        reason: 'Eşya / geniş cisim algılandı!',
      });
      return;
    }

    setLocalHolding(true);
    socketRef.current?.emit('lf:hold', { roomId: room.id, holding: true });
  };

  const handleTouchMove = (isMine, player, e) => {
    if (!isMine || !player || player.eliminated || room?.status !== 'active') return;
    e.preventDefault();
    if (!localHoldingRef.current) return;

    if (e.targetTouches.length > 1) {
      setLocalHolding(false);
      socketRef.current?.emit('lf:eliminate', {
        roomId: room.id,
        reason: 'Birden fazla temas / cisim algılandı!',
      });
      return;
    }

    const touch = e.targetTouches[0];
    if (touch && isObjectCheat(touch)) {
      setLocalHolding(false);
      socketRef.current?.emit('lf:eliminate', {
        roomId: room.id,
        reason: 'Eşya / geniş cisim algılandı!',
      });
    }
  };

  const handleTouchEnd = (isMine, player, e) => {
    if (!isMine || !player || player.eliminated || room?.status !== 'active') return;
    e.preventDefault();
    if (e.targetTouches.length === 0 && localHoldingRef.current) {
      setLocalHolding(false);
      socketRef.current?.emit('lf:eliminate', {
        roomId: room.id,
        reason: 'Parmağını çekti!',
      });
    }
  };

  const handleMouseDown = (isMine, player) => {
    if (!isMine || !player || player.eliminated || room?.status !== 'active') return;
    setLocalHolding(true);
    socketRef.current?.emit('lf:hold', { roomId: room.id, holding: true });
  };

  const handleMouseUp = (isMine, player) => {
    if (!isMine || !player || player.eliminated || room?.status !== 'active') return;
    if (localHoldingRef.current) {
      setLocalHolding(false);
      socketRef.current?.emit('lf:eliminate', {
        roomId: room.id,
        reason: 'Parmağını çekti!',
      });
    }
  };

  const formatDuration = (ms) => `${(ms / 1000).toFixed(1)} sn`;

  // ---------------- 1. SETUP / JOIN SCREEN ----------------
  if (!room) {
    return (
      <div className="min-h-screen bg-slate-950 text-white p-5 flex flex-col items-center justify-center">
        <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 transition"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-xl font-black tracking-tight">En Son Çeken</h1>
              <p className="text-xs text-slate-400">Oda kur veya arkadaşının odasına katıl</p>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-500/20 border border-red-500/40 text-red-300 text-xs font-bold">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Senin İsmin
            </label>
            <input
              type="text"
              value={myName}
              onChange={(e) => setMyName(e.target.value)}
              placeholder="Adını yaz..."
              className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 focus:border-white/60 outline-none text-sm font-semibold"
            />
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
            <label className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> Oda Kur (İddia Belirle)
            </label>
            <input
              type="text"
              value={bet}
              onChange={(e) => setBet(e.target.value)}
              placeholder="İddia / Ödül (Örn: Kahve ısmarlar)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-amber-400 outline-none text-sm font-semibold"
            />
            <button
              type="button"
              onClick={handleCreate}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 hover:brightness-110 text-slate-950 font-black text-sm flex items-center justify-center gap-2 transition"
            >
              <Play className="w-4 h-4 fill-slate-950" /> Oda Kur
            </button>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 space-y-3">
            <label className="text-xs font-bold uppercase tracking-wider text-cyan-400 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5" /> Odaya Katıl
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Oda Kodu (Örn: A1B2)"
                maxLength={6}
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 focus:border-cyan-400 outline-none text-sm font-mono font-bold uppercase"
              />
              <button
                type="button"
                onClick={handleJoin}
                className="px-5 py-2.5 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-black text-sm transition"
              >
                Katıl
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isHost = room.hostSocketId === socketRef.current?.id;

  // ---------------- 2. LOBBY SCREEN ----------------
  if (room.status === 'lobby') {
    return (
      <div className="min-h-screen bg-slate-950 text-white p-5 flex flex-col items-center justify-center">
        <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-emerald-400 uppercase tracking-wider">
                {room.roomName || 'Oda Kuruldu!'}
              </span>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-3xl font-mono font-black tracking-widest text-white">
                  {room.id}
                </span>
                <button
                  onClick={copyCode}
                  className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition"
                  title="Kodu Kopyala"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button
              onClick={onBack}
              className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold"
            >
              Çıkış
            </button>
          </div>

          {room.bet && (
            <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-300 text-sm font-bold text-center">
              İddia: {room.bet}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-500/20 border border-red-500/40 text-red-300 text-xs font-bold">
              {error}
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {room.players.length} / {room.maxPlayers || 4} Bekleniyor
            </div>
            <div className="space-y-2">
              {room.players.map((p, idx) => (
                <div
                  key={p.socketId}
                  className="flex items-center justify-between px-4 py-3 rounded-xl bg-slate-950 border border-slate-800"
                >
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3 h-3 rounded-full ${QUADRANTS[idx]?.badge || 'bg-slate-500'}`} />
                    <span className="font-bold text-sm">{p.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {p.socketId === room.hostSocketId ? (
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300">
                        Kurucu
                      </span>
                    ) : isHost ? (
                      <button
                        type="button"
                        onClick={() => handleKick(p.socketId)}
                        className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 transition"
                      >
                        Odadan At
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {isHost ? (
            <button
              type="button"
              onClick={handleStart}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-110 text-slate-950 font-black text-base flex items-center justify-center gap-2 transition"
            >
              <Play className="w-5 h-5 fill-slate-950" /> Başlat
            </button>
          ) : (
            <button
              type="button"
              disabled
              className="w-full py-3.5 rounded-2xl bg-slate-800 text-slate-500 font-black text-base flex items-center justify-center gap-2 cursor-not-allowed"
            >
              <Play className="w-5 h-5 fill-slate-500" /> Başlat (Sadece Kurucu)
            </button>
          )}
        </div>
      </div>
    );
  }

  // ---------------- 3. ACTIVE / FINISHED 4-QUADRANT SCREEN ----------------
  const winnerPlayer =
    room.winnerIndex !== null && room.winnerIndex !== undefined
      ? room.players[room.winnerIndex]
      : null;

  return (
    <div className="fixed inset-0 bg-slate-950 select-none touch-none overflow-hidden grid grid-cols-2 grid-rows-2">
      {QUADRANTS.map((meta, idx) => {
        const player = room.players[idx] || null;
        const isMine = !!(player && player.socketId === socketRef.current?.id);
        const isWinner = room.status === 'finished' && room.winnerIndex === idx;

        // White light ONLY on the player's own screen when they are holding their own square
        const showWhiteGlow = isMine && localHolding && !player?.eliminated;

        const currentHoldMs = player
          ? player.eliminated || room.status === 'finished'
            ? player.holdMs
            : room.startedAt
            ? Math.max(0, now - room.startedAt)
            : 0
          : 0;

        return (
          <div
            key={meta.id}
            onTouchStart={(e) => handleTouchStart(isMine, player, e)}
            onTouchMove={(e) => handleTouchMove(isMine, player, e)}
            onTouchEnd={(e) => handleTouchEnd(isMine, player, e)}
            onTouchCancel={(e) => handleTouchEnd(isMine, player, e)}
            onMouseDown={() => handleMouseDown(isMine, player)}
            onMouseUp={() => handleMouseUp(isMine, player)}
            className={`relative flex flex-col items-center justify-center p-4 border transition-all duration-150 ${
              !isMine ? 'pointer-events-none' : ''
            } ${
              !player
                ? 'bg-slate-950 border-slate-900 opacity-30'
                : player.eliminated
                ? 'bg-slate-900/90 border-slate-800 opacity-50'
                : showWhiteGlow
                ? 'bg-white/25 border-white shadow-[inset_0_0_60px_rgba(255,255,255,0.9)]'
                : `bg-gradient-to-br ${meta.bg} ${meta.border}`
            } ${isWinner ? 'ring-4 ring-yellow-400 bg-yellow-500/20' : ''}`}
          >
            {player ? (
              <>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-black tracking-wide text-slate-950 mb-1.5 ${meta.badge}`}
                >
                  {player.name} {isMine ? '(Sen)' : ''}
                </span>

                <span className="text-xs font-mono font-bold text-white/90 bg-slate-950/60 px-2.5 py-0.5 rounded-full mb-2">
                  {formatDuration(currentHoldMs)}
                </span>

                {player.eliminated ? (
                  <div className="flex flex-col items-center text-center">
                    <AlertTriangle className="w-9 h-9 text-red-400 mb-1" />
                    <span className="text-red-400 font-black text-base">ELENDİ</span>
                    <span className="text-slate-300 text-[11px] mt-0.5">{player.reason}</span>
                  </div>
                ) : isWinner ? (
                  <div className="flex flex-col items-center text-center">
                    <Trophy className="w-11 h-11 text-yellow-400 mb-1 animate-bounce" />
                    <span className="text-yellow-300 font-black text-lg">KAZANDI!</span>
                  </div>
                ) : showWhiteGlow ? (
                  <div className="flex flex-col items-center text-center">
                    <div className="w-14 h-14 rounded-full border-4 border-white bg-white/30 flex items-center justify-center shadow-[0_0_25px_rgba(255,255,255,0.9)]">
                      <Hand className="w-7 h-7 text-white" />
                    </div>
                    <span className="text-white font-black text-xs mt-2 drop-shadow">
                      TUTUYOR
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center text-center">
                    <Hand className={`w-9 h-9 ${meta.text} opacity-60 mb-1`} />
                    <span className={`${meta.text} font-bold text-xs text-center`}>
                      {isMine ? 'Kendi Karene Bas!' : player.holding ? 'Tutuyor' : 'Bekleniyor'}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <span className="text-slate-600 text-xs font-bold">Boş</span>
            )}
          </div>
        );
      })}

      {/* Center floating HUD */}
      <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-20 p-4">
        <div className="pointer-events-auto flex flex-col items-center gap-2 bg-slate-950/90 border border-slate-700/80 px-5 py-3.5 rounded-2xl shadow-2xl backdrop-blur-md max-w-xs text-center">
          {room.bet && (
            <div className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-bold">
              İddia: {room.bet}
            </div>
          )}

          {room.status === 'active' && (
            <span className="text-emerald-400 font-black text-xs tracking-wide">
              PARMAĞINI ÇEKEN ELENİR!
            </span>
          )}

          {room.status === 'finished' && (
            <div className="flex flex-col items-center gap-2">
              {winnerPlayer && (
                <div className="text-yellow-300 font-black text-sm">
                  Ödülün Sahibi: {winnerPlayer.name}
                </div>
              )}
              {isHost && (
                <button
                  onClick={handleReset}
                  className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Tekrar Oyna
                </button>
              )}
            </div>
          )}

          <button
            onClick={onBack}
            className="text-slate-400 hover:text-white text-[11px] font-semibold flex items-center gap-1 mt-0.5"
          >
            <ArrowLeft className="w-3 h-3" /> Menüye Dön
          </button>
        </div>
      </div>
    </div>
  );
}
