import React, { useState, useRef, useEffect } from 'react';
import { io } from 'socket.io-client';
import { ArrowLeft, RotateCcw, Trophy, Play, Sparkles, Users, Copy, Check, Send } from 'lucide-react';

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
  const [error, setError] = useState('');
  const [room, setRoom] = useState(null);
  const [copied, setCopied] = useState(false);
  const [pickValue, setPickValue] = useState(50);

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
        });
      });
    }

    return () => {
      s.disconnect();
    };
  }, []);

  const handleCreate = () => {
    if (!myName.trim()) return setError('Lütfen kendi ismini yaz!');
    setError('');
    socketRef.current?.emit('na:create', {
      name: myName.trim(),
      roomName: initialRoomName.trim(),
      maxPlayers: initialMaxPlayers,
      isPublic: initialIsPublic,
      bet: bet.trim(),
    });
  };

  const handleJoin = () => {
    if (!myName.trim()) return setError('Lütfen kendi ismini yaz!');
    if (!joinCode.trim()) return setError('Lütfen oda kodunu yaz!');
    setError('');
    socketRef.current?.emit('na:join', { roomId: joinCode.trim().toUpperCase(), name: myName.trim() });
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
              <h1 className="text-xl font-black tracking-tight">Sayı Tahmin (0-100)</h1>
              <p className="text-xs text-slate-400">Ortalamanın 2/3&apos;üne en yakın sayıyı seç!</p>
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
                {room.roomName || 'Sayı Tahmin Odası'}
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

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {room.players.length} / {room.maxPlayers} Bekleniyor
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

  // ---------------- 3. PICKING SCREEN ----------------
  if (room.status === 'picking') {
    const pickedCount = room.players.filter((p) => p.picked).length;

    return (
      <div className="min-h-screen bg-slate-950 text-white p-5 flex flex-col items-center justify-center">
        <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5 text-center">
          {room.bet && (
            <div className="px-3 py-1.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-bold inline-block">
              İddia: {room.bet}
            </div>
          )}

          <div>
            <h2 className="text-xl font-black">0 – 100 Arası Sayı Seç</h2>
            <p className="text-xs text-slate-400 mt-1">
              Tüm sayıların ortalamasının <strong>2/3&apos;üne</strong> en yakın olan kazanır!
            </p>
          </div>

          {me?.picked ? (
            <div className="p-6 rounded-2xl bg-slate-950 border border-indigo-500/40 space-y-2">
              <div className="text-xs text-slate-400 font-bold uppercase">Seçimin Kilitlendi</div>
              <div className="text-4xl font-black text-indigo-400">{me.number}</div>
              <div className="text-xs text-slate-400">
                Diğer oyuncular bekleniyor ({pickedCount} / {room.players.length})
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="text-5xl font-black text-cyan-400 font-mono">{pickValue}</div>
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
                className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-indigo-500 to-cyan-400 hover:brightness-110 text-slate-950 font-black text-base flex items-center justify-center gap-2 transition"
              >
                <Send className="w-4 h-4" /> Sayıyı Gönder
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ---------------- 4. FINISHED SCREEN ----------------
  return (
    <div className="min-h-screen bg-slate-950 text-white p-5 flex flex-col items-center justify-center">
      <div className="w-full max-w-md bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-2xl space-y-5 text-center">
        <Trophy className="w-12 h-12 text-yellow-400 mx-auto animate-bounce" />
        <div>
          <div className="text-xs uppercase font-bold text-slate-400">Ödülün Sahibi</div>
          <div className="text-2xl font-black text-yellow-300 mt-1">
            {room.winnerNames?.join(', ')}
          </div>
          {room.bet && (
            <div className="text-xs text-amber-300 font-bold mt-1">İddia: {room.bet}</div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800">
            <div className="text-[11px] text-slate-400 font-bold">Ortalama</div>
            <div className="text-xl font-black text-white font-mono">
              {room.average?.toFixed(2)}
            </div>
          </div>
          <div className="p-3 rounded-2xl bg-slate-950 border border-indigo-500/40">
            <div className="text-[11px] text-indigo-300 font-bold">Hedef (2/3)</div>
            <div className="text-xl font-black text-indigo-400 font-mono">
              {room.target?.toFixed(2)}
            </div>
          </div>
        </div>

        <div className="space-y-1.5 text-left">
          {room.players.map((p) => {
            const isWin = room.winnerNames?.includes(p.name);
            return (
              <div
                key={p.socketId}
                className={`flex items-center justify-between px-4 py-2.5 rounded-xl border ${
                  isWin
                    ? 'bg-yellow-500/15 border-yellow-400/50 text-yellow-200'
                    : 'bg-slate-950 border-slate-800 text-slate-300'
                }`}
              >
                <span className="font-bold text-sm">{p.name}</span>
                <span className="font-mono font-black">{p.number}</span>
              </div>
            );
          })}
        </div>

        <div className="flex gap-2">
          {isHost && (
            <button
              onClick={handleReset}
              className="flex-1 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-sm flex items-center justify-center gap-1.5 transition"
            >
              <RotateCcw className="w-4 h-4" /> Tekrar Oyna
            </button>
          )}
          <button
            onClick={onBack}
            className="flex-1 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-sm transition"
          >
            Menüye Dön
          </button>
        </div>
      </div>
    </div>
  );
}
