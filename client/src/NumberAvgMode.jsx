import React, { useState, useRef, useEffect } from 'react';
import { io } from 'socket.io-client';
import TableScene3D from './TableScene3D';
import {
  ArrowLeft,
  RotateCcw,
  Trophy,
  Play,
  Sparkles,
  Users,
  Copy,
  Check,
  Send,
  Bot,
  Tablet,
  ChevronRight,
} from 'lucide-react';

export default function NumberAvgMode({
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
  const [useBots, setUseBots] = useState(true);
  const [error, setError] = useState('');
  const [room, setRoom] = useState(null);
  const [copied, setCopied] = useState(false);
  const [pickValue, setPickValue] = useState(35);
  const [knifePhase, setKnifePhase] = useState('idle'); // idle | flying | vanished

  const socketRef = useRef(null);

  useEffect(() => {
    const serverUrl =
      window.location.hostname === 'localhost'
        ? 'http://localhost:3001'
        : window.location.origin;
    const s = io(serverUrl, { transports: ['websocket', 'polling'] });
    socketRef.current = s;

    s.on('na:state', (nextRoom) => {
      setRoom(nextRoom);
      setError('');
    });

    s.on('na:error', (msg) => {
      setError(msg);
    });

    s.on('na:kicked', (msg) => {
      setRoom(null);
      setError(msg || 'Odadan atıldınız.');
    });

    if (autoCreate && username.trim()) {
      s.on('connect', () => {
        s.emit('na:create', {
          name: username.trim(),
          roomName: initialRoomName.trim(),
          maxPlayers: initialMaxPlayers,
          isPublic: initialIsPublic,
          bet: initialBet.trim(),
          useBots: true,
        });
      });
    }

    return () => {
      s.disconnect();
    };
  }, []);

  // Trigger dramatic knife throw + vanish sequence when round_result or finished arrives with lastEliminated
  useEffect(() => {
    if ((room?.status === 'round_result' || room?.status === 'finished') && room?.lastEliminated) {
      setKnifePhase('flying');
      const t = setTimeout(() => {
        setKnifePhase('vanished');
      }, 950);
      return () => clearTimeout(t);
    } else {
      setKnifePhase('idle');
    }
  }, [room?.status, room?.round, room?.lastEliminated?.socketId]);

  const handleCreate = () => {
    if (!myName.trim()) return setError('Lütfen kendi ismini yaz!');
    setError('');
    socketRef.current?.emit('na:create', {
      name: myName.trim(),
      roomName: initialRoomName.trim(),
      maxPlayers: initialMaxPlayers,
      isPublic: initialIsPublic,
      bet: bet.trim(),
      useBots,
    });
  };

  const handleJoin = () => {
    if (!myName.trim()) return setError('Lütfen kendi ismini yaz!');
    if (!joinCode.trim()) return setError('Lütfen oda kodunu yaz!');
    setError('');
    socketRef.current?.emit('na:join', { roomId: joinCode.trim().toUpperCase(), name: myName.trim() });
  };

  const handleToggleBots = (val) => {
    setUseBots(val);
    if (room) {
      socketRef.current?.emit('na:toggleBots', { roomId: room.id, useBots: val });
    }
  };

  const handleKick = (targetSocketId) => {
    if (!room) return;
    socketRef.current?.emit('na:kick', { roomId: room.id, targetSocketId });
  };

  const handleStart = () => {
    if (!room) return;
    socketRef.current?.emit('na:start', { roomId: room.id });
  };

  const handlePick = () => {
    if (!room) return;
    socketRef.current?.emit('na:pick', { roomId: room.id, number: pickValue });
  };

  const handleNextRound = () => {
    if (!room) return;
    socketRef.current?.emit('na:nextRound', { roomId: room.id });
  };

  const handleReset = () => {
    if (!room) return;
    socketRef.current?.emit('na:reset', { roomId: room.id });
  };

  const copyCode = () => {
    if (!room?.id) return;
    navigator.clipboard?.writeText(room.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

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
              <h1 className="text-xl font-black tracking-tight">Sayı Tahmin (3 Turlu Masa)</h1>
              <p className="text-xs text-slate-400">Ortalamanın 2/3&apos;üne yakın kal, en uzak olan elenir!</p>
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
              <Sparkles className="w-3.5 h-3.5" /> Oda Kur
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
              onClick={() => handleToggleBots(!useBots)}
              className={`w-full py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-between transition ${
                useBots
                  ? 'bg-indigo-500/20 border-indigo-400 text-indigo-200'
                  : 'bg-slate-900 border-slate-700 text-slate-400'
              }`}
            >
              <span className="flex items-center gap-2">
                <Bot className="w-4 h-4" /> Botlarla Oyna
              </span>
              <span>{useBots ? 'AÇIK' : 'KAPALI'}</span>
            </button>
            <button
              type="button"
              onClick={handleCreate}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-400 hover:brightness-110 text-slate-950 font-black text-sm flex items-center justify-center gap-2 transition"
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
  const me = room.players.find((p) => p.socketId === socketRef.current?.id);

  // ---------------- 2. LOBBY SCREEN ----------------
  if (room.status === 'lobby') {
    return (
      <div className="min-h-screen bg-slate-950 text-white p-5 flex flex-col items-center justify-center">
        <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-xs font-bold text-indigo-400 uppercase tracking-wider">
                {room.roomName || 'Sayı Tahmin Masası'}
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

          {isHost ? (
            <button
              type="button"
              onClick={() => handleToggleBots(!room.useBots)}
              className={`w-full py-3 px-4 rounded-2xl border text-xs font-black flex items-center justify-between transition ${
                room.useBots
                  ? 'bg-indigo-500/20 border-indigo-400 text-indigo-200'
                  : 'bg-slate-950 border-slate-800 text-slate-400'
              }`}
            >
              <span className="flex items-center gap-2">
                <Bot className="w-4 h-4" /> Botlarla Oyna (Boş Koltukları Doldur)
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-slate-900">
                {room.useBots ? 'AÇIK' : 'KAPALI'}
              </span>
            </button>
          ) : (
            <div className="py-2.5 px-4 rounded-xl bg-slate-950 border border-slate-800 text-xs font-bold text-slate-400 flex items-center justify-between">
              <span className="flex items-center gap-2">
                <Bot className="w-4 h-4" /> Botlarla Oyna
              </span>
              <span>{room.useBots ? 'AÇIK' : 'KAPALI'}</span>
            </div>
          )}

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {room.players.length} / {room.maxPlayers} Bekleniyor • 3 Tur
            </div>
            <div className="space-y-2">
              {room.players.map((p) => (
                <div
                  key={p.socketId}
                  className="flex items-center justify-between px-4 py-3 rounded-xl bg-slate-950 border border-slate-800"
                >
                  <span className="font-bold text-sm">{p.name}</span>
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
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-indigo-500 to-cyan-400 hover:brightness-110 text-slate-950 font-black text-base flex items-center justify-center gap-2 transition"
            >
              <Play className="w-5 h-5 fill-slate-950" /> Masayı Başlat (3 Tur)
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

  // ---------------- 3. 3D TABLETOP SCENE (PICKING / ROUND_RESULT / FINISHED) ----------------
  const isReveal = room.status === 'round_result' || room.status === 'finished';

  return (
    <div className="fixed inset-0 bg-[#05030a] text-white overflow-hidden select-none">
      {/* Fullscreen 3D WebGL Table */}
      <div className="absolute inset-0 z-0">
        <TableScene3D room={room} mySocketId={socketRef.current?.id} />
      </div>

      {/* Top HUD */}
      <div className="pointer-events-none fixed top-0 inset-x-0 p-3 sm:p-4 flex items-center justify-between gap-2 z-20">
        <div className="pointer-events-auto flex items-center gap-2 flex-wrap">
          <span className="px-3 py-1.5 rounded-full bg-slate-950/85 border border-slate-700 text-xs font-black text-indigo-300 backdrop-blur">
            Tur {room.round} / {room.maxRounds}
          </span>
          {room.bet && (
            <span className="px-3 py-1.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-xs font-bold text-amber-300 backdrop-blur">
              İddia: {room.bet}
            </span>
          )}
          <span className="px-2.5 py-1 rounded-full bg-slate-950/70 border border-slate-800 text-[10px] font-semibold text-slate-400">
            ↔ Masayı döndürmek için kaydır
          </span>
        </div>
        <button
          onClick={onBack}
          className="pointer-events-auto px-3 py-1.5 rounded-full bg-slate-950/85 border border-slate-800 text-xs font-bold text-slate-300 hover:text-white backdrop-blur"
        >
          Çıkış
        </button>
      </div>

      {/* Reveal Summary Pill (Top Center) */}
      {isReveal && (
        <div className="pointer-events-none fixed top-14 inset-x-0 flex justify-center z-20 px-3">
          <div className="bg-slate-950/85 border border-white/25 rounded-2xl px-4 py-2 backdrop-blur-md flex flex-wrap items-center justify-center gap-3 text-xs font-black shadow-2xl">
            <span className="text-emerald-300">✓ En Yakın: {room.closestName}</span>
            <span className="text-slate-600">•</span>
            <span className="text-red-400">☠ En Uzak: {room.farthestName}</span>
          </div>
        </div>
      )}

      {/* Bottom: Player's Personal Tablet / Round Controls / Final Result */}
      <div className="pointer-events-none fixed bottom-0 inset-x-0 p-3 sm:p-4 flex justify-center z-20">
        <div className="pointer-events-auto w-full max-w-md">
          {room.status === 'picking' && me && !me.eliminated && (
            <div className="bg-slate-950/90 border-2 border-slate-700 rounded-3xl p-4 shadow-2xl space-y-2.5 backdrop-blur-md">
              <div className="flex items-center justify-between text-xs font-bold text-slate-400">
                <span className="flex items-center gap-1.5 text-cyan-300">
                  <Tablet className="w-4 h-4" /> Senin Tabletin
                </span>
                <span>0 – 100</span>
              </div>

              {me.picked ? (
                <div className="py-2 text-center">
                  <div className="text-xs text-slate-400 font-bold">Gönderilen Sayı</div>
                  <div className="text-3xl font-black font-mono text-emerald-400">{me.number}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">Diğerleri bekleniyor...</div>
                </div>
              ) : (
                <>
                  <div className="text-center text-3xl font-black font-mono text-cyan-300">
                    {pickValue}
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={pickValue}
                    onChange={(e) => setPickValue(Number(e.target.value))}
                    className="w-full accent-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={handlePick}
                    className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-indigo-500 to-cyan-400 hover:brightness-110 text-slate-950 font-black text-sm flex items-center justify-center gap-2 transition"
                  >
                    <Send className="w-4 h-4" /> Tabletten Gönder
                  </button>
                </>
              )}
            </div>
          )}

          {room.status === 'picking' && me?.eliminated && (
            <div className="p-3 rounded-2xl bg-red-950/80 border border-red-800 text-center text-xs font-bold text-red-300 backdrop-blur">
              Elendin — 3D masadaki diğer turları izliyorsun.
            </div>
          )}

          {room.status === 'round_result' && (
            <div className="flex flex-col items-center gap-2">
              {isHost ? (
                <button
                  onClick={handleNextRound}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-110 text-slate-950 font-black text-base flex items-center justify-center gap-2 shadow-xl transition"
                >
                  Sonraki Tura Geç ({room.round + 1} / {room.maxRounds}) <ChevronRight className="w-5 h-5" />
                </button>
              ) : (
                <div className="px-4 py-2 rounded-full bg-slate-950/80 border border-slate-800 text-xs font-bold text-slate-300 backdrop-blur">
                  Kurucunun sonraki turu başlatması bekleniyor...
                </div>
              )}
            </div>
          )}

          {room.status === 'finished' && (
            <div className="bg-slate-950/95 border border-yellow-500/40 rounded-3xl p-4 text-center space-y-2.5 shadow-2xl backdrop-blur-md">
              <Trophy className="w-9 h-9 text-yellow-400 mx-auto animate-bounce" />
              <div>
                <div className="text-[11px] font-bold uppercase text-slate-400">3 Tur Sonunda Ödülün Sahibi</div>
                <div className="text-xl font-black text-yellow-300 mt-0.5">
                  {room.winnerNames?.join(', ')}
                </div>
                {room.bet && (
                  <div className="text-xs text-amber-300 font-bold mt-0.5">İddia: {room.bet}</div>
                )}
              </div>
              <div className="flex gap-2">
                {isHost && (
                  <button
                    onClick={handleReset}
                    className="flex-1 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm flex items-center justify-center gap-1.5 transition"
                  >
                    <RotateCcw className="w-4 h-4" /> Tekrar Oyna
                  </button>
                )}
                <button
                  onClick={onBack}
                  className="flex-1 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm transition"
                >
                  Menüye Dön
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
