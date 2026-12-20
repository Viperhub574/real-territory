import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ArrowLeft, RotateCcw, Trophy, AlertTriangle, Hand } from 'lucide-react';

const QUADRANTS = [
  { id: 0, name: 'Oyuncu 1', bg: 'from-rose-600/30 to-rose-900/40', border: 'border-rose-500/50', activeBg: 'bg-rose-500/40', text: 'text-rose-300', badge: 'bg-rose-500' },
  { id: 1, name: 'Oyuncu 2', bg: 'from-cyan-600/30 to-cyan-900/40', border: 'border-cyan-500/50', activeBg: 'bg-cyan-500/40', text: 'text-cyan-300', badge: 'bg-cyan-500' },
  { id: 2, name: 'Oyuncu 3', bg: 'from-emerald-600/30 to-emerald-900/40', border: 'border-emerald-500/50', activeBg: 'bg-emerald-500/40', text: 'text-emerald-300', badge: 'bg-emerald-500' },
  { id: 3, name: 'Oyuncu 4', bg: 'from-amber-500/30 to-amber-900/40', border: 'border-amber-500/50', activeBg: 'bg-amber-500/40', text: 'text-amber-300', badge: 'bg-amber-500' },
];

export default function LastFingerMode({ onBack }) {
  // phase: 'waiting' | 'countdown' | 'active' | 'finished'
  const [phase, setPhase] = useState('waiting');
  const [countdown, setCountdown] = useState(3);
  const [winner, setWinner] = useState(null);

  // Per-quadrant state: { holding: bool, eliminated: bool, reason: string, touchId: number | null }
  const [quads, setQuads] = useState(() =>
    QUADRANTS.map(() => ({ holding: false, eliminated: false, reason: '', touchId: null }))
  );

  const quadsRef = useRef(quads);
  quadsRef.current = quads;

  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const resetGame = useCallback(() => {
    setPhase('waiting');
    setCountdown(3);
    setWinner(null);
    setQuads(QUADRANTS.map(() => ({ holding: false, eliminated: false, reason: '', touchId: null })));
  }, []);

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
      setWinner(alive[0].idx);
      setPhase('finished');
    } else if (alive.length === 0) {
      setWinner(null);
      setPhase('finished');
    }
  }, [quads, phase]);

  const eliminateQuad = useCallback((idx, reason) => {
    setQuads((prev) =>
      prev.map((q, i) =>
        i === idx ? { ...q, holding: false, eliminated: true, reason, touchId: null } : q
      )
    );
  }, []);

  const isObjectCheat = (touch) => {
    // Large contact area (spoon, foil, palm, cup, etc.)
    const rx = touch.radiusX || 0;
    const ry = touch.radiusY || 0;
    if (rx > 42 || ry > 42) return true;
    return false;
  };

  const handleTouchStart = (idx, e) => {
    e.preventDefault();
    const curPhase = phaseRef.current;
    const q = quadsRef.current[idx];

    if (curPhase === 'finished') return;
    if (q.eliminated) return;

    // Check if multiple touches in the same quadrant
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

    // In active phase, you cannot put a new finger down if you weren't holding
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

    // If no touches remain on this quadrant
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

  // Mouse fallback for desktop testing
  const handleMouseDown = (idx) => {
    const curPhase = phaseRef.current;
    if (curPhase === 'finished' || quadsRef.current[idx].eliminated) return;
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

  return (
    <div className="fixed inset-0 bg-slate-950 select-none touch-none overflow-hidden grid grid-cols-2 grid-rows-2">
      {QUADRANTS.map((meta, idx) => {
        const q = quads[idx];
        const isWinner = phase === 'finished' && winner === idx;

        return (
          <div
            key={meta.id}
            onTouchStart={(e) => handleTouchStart(idx, e)}
            onTouchMove={(e) => handleTouchMove(idx, e)}
            onTouchEnd={(e) => handleTouchEnd(idx, e)}
            onTouchCancel={(e) => handleTouchEnd(idx, e)}
            onMouseDown={() => handleMouseDown(idx)}
            onMouseUp={() => handleMouseUp(idx)}
            className={`relative flex flex-col items-center justify-center p-4 border ${meta.border} transition-colors duration-150 ${
              q.eliminated
                ? 'bg-slate-900/90 opacity-50'
                : q.holding
                ? meta.activeBg
                : `bg-gradient-to-br ${meta.bg}`
            } ${isWinner ? 'ring-4 ring-yellow-400 bg-yellow-500/20' : ''}`}
          >
            <span
              className={`px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider text-slate-950 mb-3 ${meta.badge}`}
            >
              {meta.name}
            </span>

            {q.eliminated ? (
              <div className="flex flex-col items-center text-center">
                <AlertTriangle className="w-10 h-10 text-red-400 mb-2" />
                <span className="text-red-400 font-black text-lg">ELENDİ</span>
                <span className="text-slate-400 text-xs mt-1">{q.reason}</span>
              </div>
            ) : isWinner ? (
              <div className="flex flex-col items-center text-center">
                <Trophy className="w-12 h-12 text-yellow-400 mb-2 animate-bounce" />
                <span className="text-yellow-300 font-black text-xl">KAZANDI!</span>
              </div>
            ) : q.holding ? (
              <div className="flex flex-col items-center text-center">
                <div className="w-16 h-16 rounded-full border-4 border-white/80 bg-white/20 flex items-center justify-center animate-pulse">
                  <Hand className="w-8 h-8 text-white" />
                </div>
                <span className="text-white font-bold text-sm mt-2">
                  {phase === 'active' ? 'TUTUYOR' : 'HAZIR'}
                </span>
              </div>
            ) : (
              <div className="flex flex-col items-center text-center">
                <Hand className={`w-10 h-10 ${meta.text} opacity-60 mb-2`} />
                <span className={`${meta.text} font-bold text-sm text-center`}>
                  {phase === 'active' ? 'KATILMADI' : 'Parmağını Koy'}
                </span>
              </div>
            )}
          </div>
        );
      })}

      {/* Center floating HUD */}
      <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-20">
        <div className="pointer-events-auto flex flex-col items-center gap-2 bg-slate-950/90 border border-slate-700/80 px-5 py-3 rounded-2xl shadow-2xl backdrop-blur-md">
          {phase === 'waiting' && (
            <span className="text-slate-200 font-bold text-xs text-center">
              En az 2 kişi parmağını koysun
            </span>
          )}
          {phase === 'countdown' && (
            <span className="text-amber-400 font-black text-2xl animate-ping">
              {countdown}
            </span>
          )}
          {phase === 'active' && (
            <span className="text-emerald-400 font-black text-sm tracking-wide">
              PARMAĞINI ÇEKEN ELENİR!
            </span>
          )}
          {phase === 'finished' && (
            <button
              onClick={resetGame}
              className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-1.5 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Tekrar Oyna
            </button>
          )}
          <button
            onClick={onBack}
            className="text-slate-400 hover:text-white text-xs font-semibold flex items-center gap-1 mt-0.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Menüye Dön
          </button>
        </div>
      </div>
    </div>
  );
}
