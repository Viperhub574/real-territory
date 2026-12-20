import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ArrowLeft, RotateCcw, Trophy, AlertTriangle, Hand, Play, Sparkles } from 'lucide-react';

const QUADRANTS = [
  { id: 0, defaultName: 'Oyuncu 1', bg: 'from-rose-600/30 to-rose-900/40', border: 'border-rose-500/50', text: 'text-rose-300', badge: 'bg-rose-500' },
  { id: 1, defaultName: 'Oyuncu 2', bg: 'from-cyan-600/30 to-cyan-900/40', border: 'border-cyan-500/50', text: 'text-cyan-300', badge: 'bg-cyan-500' },
  { id: 2, defaultName: 'Oyuncu 3', bg: 'from-emerald-600/30 to-emerald-900/40', border: 'border-emerald-500/50', text: 'text-emerald-300', badge: 'bg-emerald-500' },
  { id: 3, defaultName: 'Oyuncu 4', bg: 'from-amber-500/30 to-amber-900/40', border: 'border-amber-500/50', text: 'text-amber-300', badge: 'bg-amber-500' },
];

export default function LastFingerMode({ onBack }) {
  // phase: 'setup' | 'waiting' | 'countdown' | 'active' | 'finished'
  const [phase, setPhase] = useState('setup');
  const [bet, setBet] = useState('');
  const [names, setNames] = useState(['Oyuncu 1', 'Oyuncu 2', 'Oyuncu 3', 'Oyuncu 4']);

  const [countdown, setCountdown] = useState(3);
  const [winnerIdx, setWinnerIdx] = useState(null);
  const [activeStartTime, setActiveStartTime] = useState(null);
  const [now, setNow] = useState(Date.now());

  // Per-quadrant state: { holding: bool, eliminated: bool, reason: string, touchId: number | null, holdMs: number }
  const [quads, setQuads] = useState(() =>
    QUADRANTS.map(() => ({ holding: false, eliminated: false, reason: '', touchId: null, holdMs: 0 }))
  );

  const quadsRef = useRef(quads);
  quadsRef.current = quads;

  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const activeStartRef = useRef(activeStartTime);
  activeStartRef.current = activeStartTime;

  const resetRound = useCallback(() => {
    setPhase('waiting');
    setCountdown(3);
    setWinnerIdx(null);
    setActiveStartTime(null);
    setQuads(QUADRANTS.map(() => ({ holding: false, eliminated: false, reason: '', touchId: null, holdMs: 0 })));
  }, []);

  // Live timer tick during active phase
  useEffect(() => {
    if (phase !== 'active') return;
    const interval = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(interval);
  }, [phase]);

  // Countdown effect when >= 2 players are holding in waiting/countdown
  useEffect(() => {
    if (phase !== 'waiting' && phase !== 'countdown') return;
    const holdingCount = quads.filter((q) => q.holding).length;

    if (holdingCount >= 2 && phase === 'waiting') {
      setPhase('countdown');
      setCountdown(3);
    } else if (holdingCount < 2 && phase === 'countdown') {
      setPhase('waiting');
      setCountdown(3);
    }
  }, [quads, phase]);

  useEffect(() => {
    if (phase !== 'countdown') return;
    if (countdown <= 0) {
      const start = Date.now();
      setActiveStartTime(start);
      setNow(start);
      setPhase('active');
      return;
    }
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, countdown]);

  // Check winner during active phase
  useEffect(() => {
    if (phase !== 'active') return;
    const alive = quads
      .map((q, idx) => ({ ...q, idx }))
      .filter((q) => q.holding && !q.eliminated);

    if (alive.length === 1) {
      const finalMs = activeStartRef.current ? Date.now() - activeStartRef.current : 0;
      setQuads((prev) =>
        prev.map((q, i) => (i === alive[0].idx ? { ...q, holdMs: finalMs } : q))
      );
      setWinnerIdx(alive[0].idx);
      setPhase('finished');
    } else if (alive.length === 0) {
      // Everyone lifted — pick whoever held the longest
      let bestIdx = null;
      let bestMs = -1;
      quads.forEach((q, idx) => {
        if (q.holdMs > bestMs) {
          bestMs = q.holdMs;
          bestIdx = idx;
        }
      });
      setWinnerIdx(bestIdx);
      setPhase('finished');
    }
  }, [quads, phase]);

  const eliminateQuad = useCallback((idx, reason) => {
    const heldMs = activeStartRef.current ? Date.now() - activeStartRef.current : 0;
    setQuads((prev) =>
      prev.map((q, i) =>
        i === idx
          ? { ...q, holding: false, eliminated: true, reason, touchId: null, holdMs: heldMs }
          : q
      )
    );
  }, []);

  const isObjectCheat = (touch) => {
    const rx = touch.radiusX || 0;
    const ry = touch.radiusY || 0;
    return rx > 42 || ry > 42;
  };

  const handleTouchStart = (idx, e) => {
    e.preventDefault();
    const curPhase = phaseRef.current;
    const q = quadsRef.current[idx];

    if (curPhase === 'finished' || curPhase === 'setup') return;
    if (q.eliminated) return;

    if (e.targetTouches.length > 1) {
      if (curPhase === 'active') {
        eliminateQuad(idx, 'Birden fazla temas / cisim algılandı!');
      }
      return;
    }

    const touch = e.targetTouches[0];
    if (!touch) return;

    if (isObjectCheat(touch)) {
      if (curPhase === 'active' || curPhase === 'countdown') {
        eliminateQuad(idx, 'Eşya / geniş cisim algılandı!');
      }
      return;
    }

    if (curPhase === 'active' && !q.holding) return;

    setQuads((prev) =>
      prev.map((item, i) =>
        i === idx ? { ...item, holding: true, touchId: touch.identifier } : item
      )
    );
  };

  const handleTouchMove = (idx, e) => {
    e.preventDefault();
    const curPhase = phaseRef.current;
    if (curPhase !== 'active' && curPhase !== 'countdown') return;
    const q = quadsRef.current[idx];
    if (!q.holding || q.eliminated) return;

    if (e.targetTouches.length > 1) {
      eliminateQuad(idx, 'Birden fazla temas / cisim algılandı!');
      return;
    }

    const touch = e.targetTouches[0];
    if (touch && isObjectCheat(touch)) {
      eliminateQuad(idx, 'Eşya / geniş cisim algılandı!');
    }
  };

  const handleTouchEnd = (idx, e) => {
    e.preventDefault();
    const curPhase = phaseRef.current;
    const q = quadsRef.current[idx];
    if (!q.holding || q.eliminated) return;

    if (e.targetTouches.length === 0) {
      if (curPhase === 'active') {
        eliminateQuad(idx, 'Parmağını çekti!');
      } else {
        setQuads((prev) =>
          prev.map((item, i) =>
            i === idx ? { ...item, holding: false, touchId: null } : item
          )
        );
      }
    }
  };

  const handleMouseDown = (idx) => {
    const curPhase = phaseRef.current;
    if (curPhase === 'finished' || curPhase === 'setup' || quadsRef.current[idx].eliminated) return;
    if (curPhase === 'active' && !quadsRef.current[idx].holding) return;
    setQuads((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, holding: true } : item))
    );
  };

  const handleMouseUp = (idx) => {
    const curPhase = phaseRef.current;
    const q = quadsRef.current[idx];
    if (!q.holding || q.eliminated) return;
    if (curPhase === 'active') {
      eliminateQuad(idx, 'Parmağını çekti!');
    } else {
      setQuads((prev) =>
        prev.map((item, i) => (i === idx ? { ...item, holding: false } : item))
      );
    }
  };

  const formatDuration = (ms) => `${(ms / 1000).toFixed(1)} sn`;

  // ---------------- SETUP SCREEN ----------------
  if (phase === 'setup') {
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
              <h1 className="text-xl font-black tracking-tight">En Son Çeken Odası</h1>
              <p className="text-xs text-slate-400">İsimleri ve iddiayı belirle, parmakları koyun!</p>
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-amber-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> İddia / Ödül
            </label>
            <input
              type="text"
              value={bet}
              onChange={(e) => setBet(e.target.value)}
              placeholder="Örn: Kahve ısmarlar, 100 TL, Bulaşıklar..."
              className="w-full px-4 py-3 rounded-xl bg-slate-950 border border-slate-700 focus:border-amber-400 outline-none text-sm font-semibold"
            />
          </div>

          <div className="space-y-2.5">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Oyuncu İsimleri (4 Kare)
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              {QUADRANTS.map((meta, idx) => (
                <input
                  key={meta.id}
                  type="text"
                  value={names[idx]}
                  onChange={(e) =>
                    setNames((prev) => prev.map((n, i) => (i === idx ? e.target.value : n)))
                  }
                  placeholder={meta.defaultName}
                  className="px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 focus:border-white/50 outline-none text-sm font-semibold"
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={resetRound}
            className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-rose-500 to-amber-500 hover:brightness-110 text-slate-950 font-black text-base flex items-center justify-center gap-2 shadow-lg transition"
          >
            <Play className="w-5 h-5 fill-slate-950" /> Odayı Başlat
          </button>
        </div>
      </div>
    );
  }

  // ---------------- GAMEPLAY (4 QUADRANTS) ----------------
  const winnerName =
    winnerIdx !== null
      ? names[winnerIdx]?.trim() || QUADRANTS[winnerIdx].defaultName
      : null;

  return (
    <div className="fixed inset-0 bg-slate-950 select-none touch-none overflow-hidden grid grid-cols-2 grid-rows-2">
      {QUADRANTS.map((meta, idx) => {
        const q = quads[idx];
        const playerName = names[idx]?.trim() || meta.defaultName;
        const isWinner = phase === 'finished' && winnerIdx === idx;

        const currentHoldMs =
          phase === 'active' && q.holding && activeStartTime
            ? Math.max(0, now - activeStartTime)
            : q.holdMs;

        return (
          <div
            key={meta.id}
            onTouchStart={(e) => handleTouchStart(idx, e)}
            onTouchMove={(e) => handleTouchMove(idx, e)}
            onTouchEnd={(e) => handleTouchEnd(idx, e)}
            onTouchCancel={(e) => handleTouchEnd(idx, e)}
            onMouseDown={() => handleMouseDown(idx)}
            onMouseUp={() => handleMouseUp(idx)}
            className={`relative flex flex-col items-center justify-center p-4 border transition-all duration-150 ${
              q.eliminated
                ? 'bg-slate-900/90 border-slate-800 opacity-50'
                : q.holding
                ? 'bg-white/25 border-white shadow-[inset_0_0_60px_rgba(255,255,255,0.85)]'
                : `bg-gradient-to-br ${meta.bg} ${meta.border}`
            } ${isWinner ? 'ring-4 ring-yellow-400 bg-yellow-500/20' : ''}`}
          >
            <span
              className={`px-3 py-1 rounded-full text-xs font-black tracking-wide text-slate-950 mb-1.5 ${meta.badge}`}
            >
              {playerName}
            </span>

            {(phase === 'active' || phase === 'finished') && (
              <span className="text-xs font-mono font-bold text-white/90 bg-slate-950/60 px-2.5 py-0.5 rounded-full mb-2">
                {formatDuration(currentHoldMs)}
              </span>
            )}

            {q.eliminated ? (
              <div className="flex flex-col items-center text-center">
                <AlertTriangle className="w-9 h-9 text-red-400 mb-1" />
                <span className="text-red-400 font-black text-base">ELENDİ</span>
                <span className="text-slate-300 text-[11px] mt-0.5">{q.reason}</span>
              </div>
            ) : isWinner ? (
              <div className="flex flex-col items-center text-center">
                <Trophy className="w-11 h-11 text-yellow-400 mb-1 animate-bounce" />
                <span className="text-yellow-300 font-black text-lg">KAZANDI!</span>
              </div>
            ) : q.holding ? (
              <div className="flex flex-col items-center text-center">
                <div className="w-14 h-14 rounded-full border-4 border-white bg-white/30 flex items-center justify-center shadow-[0_0_25px_rgba(255,255,255,0.9)]">
                  <Hand className="w-7 h-7 text-white" />
                </div>
                <span className="text-white font-black text-xs mt-2 drop-shadow">
                  {phase === 'active' ? 'TUTUYOR' : 'HAZIR'}
                </span>
              </div>
            ) : (
              <div className="flex flex-col items-center text-center">
                <Hand className={`w-9 h-9 ${meta.text} opacity-60 mb-1`} />
                <span className={`${meta.text} font-bold text-xs text-center`}>
                  {phase === 'active' ? 'KATILMADI' : 'Parmağını Koy'}
                </span>
              </div>
            )}
          </div>
        );
      })}

      {/* Center floating HUD */}
      <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-20 p-4">
        <div className="pointer-events-auto flex flex-col items-center gap-2 bg-slate-950/90 border border-slate-700/80 px-5 py-3.5 rounded-2xl shadow-2xl backdrop-blur-md max-w-xs text-center">
          {bet.trim() && (
            <div className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-xs font-bold">
              İddia: {bet.trim()}
            </div>
          )}

          {phase === 'waiting' && (
            <span className="text-slate-200 font-bold text-xs">
              En az 2 kişi parmağını koysun
            </span>
          )}
          {phase === 'countdown' && (
            <span className="text-amber-400 font-black text-3xl animate-ping">
              {countdown}
            </span>
          )}
          {phase === 'active' && (
            <span className="text-emerald-400 font-black text-xs tracking-wide">
              PARMAĞINI ÇEKEN ELENİR!
            </span>
          )}
          {phase === 'finished' && (
            <div className="flex flex-col items-center gap-2">
              {winnerName && (
                <div className="text-yellow-300 font-black text-sm">
                  Ödülün Sahibi: {winnerName}
                </div>
              )}
              <button
                onClick={resetRound}
                className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Tekrar Oyna
              </button>
            </div>
          )}

          <div className="flex items-center gap-3 mt-0.5">
            <button
              onClick={() => setPhase('setup')}
              className="text-slate-400 hover:text-white text-[11px] font-semibold"
            >
              Oda Ayarları
            </button>
            <span className="text-slate-700">•</span>
            <button
              onClick={onBack}
              className="text-slate-400 hover:text-white text-[11px] font-semibold flex items-center gap-1"
            >
              <ArrowLeft className="w-3 h-3" /> Menü
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
