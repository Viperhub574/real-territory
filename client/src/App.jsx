import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import L from 'leaflet';
import LastFingerMode from './LastFingerMode';
import NumberAvgMode from './NumberAvgMode';
import WordChainMode from './WordChainMode';
import ChaosWorldMode from './ChaosWorldMode';
import {
  MapPin,
  ShieldAlert,
  Trophy,
  Users,
  PlusCircle,
  LogIn,
  Play,
  Crosshair,
  Volume2,
  Settings,
  User,
  ArrowLeft,
  CheckCircle2,
  Eye,
  LogOut,
  Footprints,
  Swords,
  Sparkles,
} from 'lucide-react';
import {
  createMotionTracker,
  playAlarmSiren,
  requestAllPermissions,
  requestNotificationPermission,
  sendOSNotification,
} from './utils/sensors';

const SERVER_URL = import.meta.env.VITE_SERVER_URL || window.location.origin;
const CELL_SIZE_DEG = 0.00015;

const COLORS = [
  { name: 'Turkuaz', hex: '#00F5D4' },
  { name: 'Kızıl', hex: '#FF3366' },
  { name: 'Altın', hex: '#FFD166' },
  { name: 'Mor', hex: '#9B5DE5' },
  { name: 'Mavi', hex: '#3A86FF' },
  { name: 'Turuncu', hex: '#FB5607' },
  { name: 'Yeşil', hex: '#06D6A0' },
  { name: 'Pembe', hex: '#F15BB5' },
];

export default function App() {
  const [screen, setScreen] = useState('menu'); // menu | create | join | game | profile | settings
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('rt_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [lastRoomId, setLastRoomId] = useState(() => localStorage.getItem('rt_last_room') || '');
  const [usernameInput, setUsernameInput] = useState(user?.username || '');
  const [selectedColor, setSelectedColor] = useState(user?.color || COLORS[0].hex);

  // Room state
  const [publicRooms, setPublicRooms] = useState([]);
  const [joinId, setJoinId] = useState('');
  const [createForm, setCreateForm] = useState({
    name: '',
    customId: '',
    title: '',
    wagerTitle: 'En çok toprağı kazanan 500 TL kazanır',
    mode: 'vs',
    maxPlayers: 5,
    isPublic: true,
  });

  // Active game state
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [territories, setTerritories] = useState({});
  const [polygons, setPolygons] = useState([]);
  const [trails, setTrails] = useState({});
  const [isSpectator, setIsSpectator] = useState(false);
  const [alarm, setAlarm] = useState(null);
  const [captureToast, setCaptureToast] = useState(null);
  const [gpsStatus, setGpsStatus] = useState({ text: 'GPS Bekleniyor...', ok: true });
  const [sensorSupported, setSensorSupported] = useState(true);
  const [stepFlash, setStepFlash] = useState(false);
  const [localSteps, setLocalSteps] = useState(0);
  const [vsElapsedSec, setVsElapsedSec] = useState(0);
  const [captureFlash, setCaptureFlash] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [installPrompt, setInstallPrompt] = useState(null);
  const [duel, setDuel] = useState(null);
  const [phoneMotion, setPhoneMotion] = useState({
    tiltX: 0,
    tiltY: 0,
    bounceY: 0,
    intensity: 0,
    gyro: 0,
    state: 'IDLE',
  });

  useEffect(() => {
    const handler = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const socketRef = useRef(null);
  const mapRef = useRef(null);
  const mapContainerRef = useRef(null);
  const cellLayersRef = useRef(new Map());
  const polyLayersRef = useRef(new Map());
  const trailLayersRef = useRef(new Map());
  const playerMarkersRef = useRef(new Map());
  const accuracyCircleRef = useRef(null);
  const myPosRef = useRef(null);
  const localStepsRef = useRef(0);
  const serverStepsRef = useRef(0);

  // Initialize Socket.IO
  useEffect(() => {
    const s = io(SERVER_URL, { autoConnect: true });
    socketRef.current = s;

    s.on('room:state', ({ room: r, players: p, territories: t, polygons: polys, trails: trs, isSpectator: spec }) => {
      setRoom(r);
      setPlayers(p);
      setIsSpectator(Boolean(spec));
      localStorage.setItem('rt_last_room', r.id);
      setLastRoomId(r.id);

      const me = p.find((pl) => pl.id === user?.id);
      serverStepsRef.current = me?.steps || 0;
      localStepsRef.current = me?.steps || 0;
      setLocalSteps(localStepsRef.current);

      const mapObj = {};
      (t || []).forEach((cell) => {
        mapObj[cell.cell_id] = cell;
      });
      setTerritories(mapObj);
      setPolygons(polys || []);

      const trailObj = {};
      (trs || []).forEach((tr) => {
        trailObj[tr.user_id] = tr;
      });
      setTrails(trailObj);
      setScreen('game');
    });

    s.on('leaderboard:update', ({ players: p }) => {
      setPlayers(p);
      const me = p.find((pl) => pl.id === user?.id);
      if (me) {
        serverStepsRef.current = me.steps || 0;
        if (me.steps >= localStepsRef.current) {
          localStepsRef.current = me.steps;
          setLocalSteps(me.steps);
        }
      }
    });

    s.on('game:started', () => {
      setRoom((prev) => (prev ? { ...prev, status: 'active' } : prev));
      setVsElapsedSec(0);
    });

    s.on('duel:started', (data) => {
      setDuel({
        duelId: data.duelId,
        status: 'countdown',
        countdown: data.countdown || 3,
        remainingSec: 10,
        attacker: data.attacker,
        defender: data.defender,
        leader: 'tie',
        result: null,
      });
      if (soundEnabled) playAlarmSiren();
    });

    s.on('duel:countdown', ({ duelId, countdown }) => {
      setDuel((prev) => {
        if (!prev || prev.duelId !== duelId) return prev;
        if (countdown === 'SAVAŞ BAŞLADI!') {
          return { ...prev, status: 'racing', countdown, remainingSec: 10 };
        }
        return { ...prev, countdown };
      });
    });

    s.on('duel:tick', ({ duelId, remainingSec, attackerMeters, defenderMeters, leader }) => {
      setDuel((prev) => {
        if (!prev || prev.duelId !== duelId) return prev;
        return {
          ...prev,
          status: 'racing',
          remainingSec,
          leader,
          attacker: { ...prev.attacker, meters: attackerMeters },
          defender: { ...prev.defender, meters: defenderMeters },
        };
      });
    });

    s.on('duel:finished', (res) => {
      setDuel((prev) => {
        if (!prev || prev.duelId !== res.duelId) return prev;
        return {
          ...prev,
          status: 'finished',
          attacker: res.attacker,
          defender: res.defender,
          result: res,
        };
      });
      setTimeout(() => {
        setDuel((prev) => (prev?.duelId === res.duelId ? null : prev));
      }, 4200);
    });

    s.on('polygon:captured', (poly) => {
      setPolygons((prev) => [...prev, poly]);
      if (poly.owner_id === user?.id) {
        setCaptureFlash(true);
        setCaptureToast(`🎉 Alan Kapatıldı! +${poly.area_m2} m² renginle doldu!`);
        setTimeout(() => setCaptureFlash(false), 750);
        setTimeout(() => setCaptureToast(null), 3200);
      }
    });

    s.on('trail:update', (tr) => {
      setTrails((prev) => ({ ...prev, [tr.user_id]: tr }));
    });

    s.on('territory:captured', (cell) => {
      setTerritories((prev) => ({ ...prev, [cell.cell_id]: cell }));
      if (cell.owner_id === user?.id) {
        setCaptureFlash(true);
        setCaptureToast(
          cell.stolen_from && cell.stolen_from !== user?.id
            ? '⚔️ Rakip bölgesi fethedildi! (+215 m²)'
            : '🏴 Yeni toprak alındı! (+215 m²)'
        );
        setTimeout(() => setCaptureFlash(false), 650);
        setTimeout(() => setCaptureToast(null), 2600);
      }
    });

    s.on('player:position', ({ userId, username, color, lat, lng }) => {
      if (!mapRef.current) return;
      let marker = playerMarkersRef.current.get(userId);
      if (!marker) {
        marker = L.circleMarker([lat, lng], {
          radius: userId === user?.id ? 10 : 8,
          color: '#ffffff',
          weight: userId === user?.id ? 3 : 2,
          fillColor: color,
          fillOpacity: 1,
        })
          .bindTooltip(username, { permanent: true, direction: 'top', offset: [0, -10], className: 'rt-tooltip' })
          .addTo(mapRef.current);
        playerMarkersRef.current.set(userId, marker);
      } else {
        marker.setLatLng([lat, lng]);
      }
    });

    s.on('territory:under_attack', (data) => {
      setAlarm(data);
      if (soundEnabled) playAlarmSiren();
      sendOSNotification('REAL TERRITORY — SALDIRI ALARMI!', data.message);
      setTimeout(() => setAlarm(null), 8000);
    });

    s.on('movement:rejected', ({ detail, serverSteps }) => {
      setGpsStatus({ text: detail || 'Hareket doğrulanamadı', ok: false });
      if (typeof serverSteps === 'number') {
        localStepsRef.current = serverSteps;
        setLocalSteps(serverSteps);
      }
    });

    s.on('error:msg', ({ message }) => {
      alert(message);
    });

    s.on('rooms:updated', () => {
      fetch(`${SERVER_URL}/api/rooms`)
        .then((r) => r.json())
        .then((d) => setPublicRooms(d.rooms || []))
        .catch(() => {});
    });

    return () => s.disconnect();
  }, [soundEnabled, user?.id]);

  useEffect(() => {
    if (user && socketRef.current) {
      socketRef.current.emit('user:register', { userId: user.id });
    }
  }, [user]);

  useEffect(() => {
    if (screen === 'join') {
      fetch(`${SERVER_URL}/api/rooms`)
        .then((r) => r.json())
        .then((d) => setPublicRooms(d.rooms || []))
        .catch(() => {});
    }
  }, [screen]);

  // Initialize Leaflet Map on game screen
  useEffect(() => {
    if (screen !== 'game' || !mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      zoomControl: false,
      attributionControl: false,
    }).setView([41.0082, 28.9784], 18);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      cellLayersRef.current.clear();
      polyLayersRef.current.clear();
      trailLayersRef.current.clear();
      playerMarkersRef.current.clear();
      accuracyCircleRef.current = null;
    };
  }, [screen]);

  // Sync filled polygons & player lines onto Leaflet map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    polygons.forEach((poly) => {
      if (!polyLayersRef.current.has(poly.id) && poly.coords?.length >= 3) {
        const layer = L.polygon(poly.coords, {
          color: poly.owner_color,
          weight: 3,
          opacity: 0.95,
          fillColor: poly.owner_color,
          fillOpacity: 0.48,
        })
          .bindTooltip(`${poly.owner_name} • ${poly.area_m2} m² Alan`, { className: 'rt-tooltip' })
          .addTo(map);
        polyLayersRef.current.set(poly.id, layer);
      }
    });
  }, [polygons]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    Object.values(trails).forEach((tr) => {
      if (!tr.coords || tr.coords.length === 0) return;
      const existing = trailLayersRef.current.get(tr.user_id);
      if (existing) {
        existing.setLatLngs(tr.coords);
      } else {
        const line = L.polyline(tr.coords, {
          color: tr.color,
          weight: 6,
          opacity: 0.9,
          lineCap: 'round',
          lineJoin: 'round',
        })
          .bindTooltip(`${tr.username} Çizgisi`, { className: 'rt-tooltip' })
          .addTo(map);
        trailLayersRef.current.set(tr.user_id, line);
      }
    });
  }, [trails]);

  // Sync territory cells onto Leaflet map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    Object.values(territories).forEach((cell) => {
      const existing = cellLayersRef.current.get(cell.cell_id);
      if (existing) {
        existing.setStyle({ color: cell.owner_color, fillColor: cell.owner_color });
        existing.setTooltipContent(`${cell.owner_name} • 215 m²`);
      } else {
        const south = cell.lat_idx * CELL_SIZE_DEG;
        const west = cell.lng_idx * CELL_SIZE_DEG;
        const rect = L.rectangle(
          [
            [south, west],
            [south + CELL_SIZE_DEG, west + CELL_SIZE_DEG],
          ],
          {
            color: cell.owner_color,
            weight: 1.5,
            opacity: 0.9,
            fillColor: cell.owner_color,
            fillOpacity: 0.45,
          }
        )
          .bindTooltip(`${cell.owner_name} • 215 m²`, { className: 'rt-tooltip' })
          .addTo(map);
        cellLayersRef.current.set(cell.cell_id, rect);
      }
    });
  }, [territories]);

  // VS Match Elapsed Timer
  useEffect(() => {
    if (screen !== 'game' || room?.mode !== 'vs' || room?.status !== 'active') return;
    const t = setInterval(() => setVsElapsedSec((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [screen, room?.mode, room?.status]);

  // Real GPS + Accelerometer/Gyroscope tracking during active game
  useEffect(() => {
    if (screen !== 'game' || !room || !user) return;
    requestNotificationPermission();

    let flashTimer = null;
    let lastEmitAt = 0;
    const triggerStepFlash = () => {
      setStepFlash(true);
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => setStepFlash(false), 320);
    };

    const motionTracker = createMotionTracker(
      () => {
        if (room.status === 'active' && !isSpectator) {
          // Cap optimistic step lead at +2 ahead of server confirmation
          const confirmed = serverStepsRef.current;
          if (localStepsRef.current - confirmed < 2) {
            localStepsRef.current += 1;
            setLocalSteps(localStepsRef.current);
            triggerStepFlash();
          }

          const now = Date.now();
          if (myPosRef.current && now - lastEmitAt >= 280) {
            lastEmitAt = now;
            socketRef.current?.emit('player:move', {
              roomId: room.id,
              userId: user.id,
              lat: myPosRef.current[0],
              lng: myPosRef.current[1],
              accuracy: 20,
              motion: motionTracker.getStats(),
            });
          }
        }
      },
      (live) => setPhoneMotion(live)
    );

    let wakeLock = null;
    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen').then((wl) => {
        wakeLock = wl;
      }).catch(() => {});
    }

    if (!('geolocation' in navigator)) {
      setGpsStatus({ text: 'Cihazda GPS desteklenmiyor', ok: false });
      return () => motionTracker.destroy();
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        myPosRef.current = [latitude, longitude];
        if (mapRef.current) {
          if (!mapRef.current._rtCentered) {
            mapRef.current.setView([latitude, longitude], 18);
            mapRef.current._rtCentered = true;
          }
          if (!accuracyCircleRef.current) {
            accuracyCircleRef.current = L.circle([latitude, longitude], {
              radius: Math.min(accuracy, 45),
              color: user.color,
              weight: 1,
              fillColor: user.color,
              fillOpacity: 0.08,
            }).addTo(mapRef.current);
          } else {
            accuracyCircleRef.current.setLatLng([latitude, longitude]);
            accuracyCircleRef.current.setRadius(Math.min(accuracy, 45));
          }
        }
        setGpsStatus({ text: `GPS Aktif (±${Math.round(accuracy)}m)`, ok: accuracy <= 65 });

        if (room.status === 'active' && !isSpectator) {
          socketRef.current?.emit('player:move', {
            roomId: room.id,
            userId: user.id,
            lat: latitude,
            lng: longitude,
            accuracy,
            motion: motionTracker.getStats(),
          });
        }
      },
      (err) => {
        setGpsStatus({ text: `GPS Hatası: ${err.message}`, ok: false });
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
    );

    const sensorCheckTimer = setTimeout(() => {
      setSensorSupported(motionTracker.isSupported());
    }, 2500);

    const stepTimer = setInterval(() => {
      if (room.status !== 'active' || isSpectator || !myPosRef.current) return;
      const stats = motionTracker.getStats();
      if (stats.sensorAvailable) setSensorSupported(true);
      if (stats.detectedSteps > 0 || stats.isShaking || stats.isImpact || stats.isJumping) {
        socketRef.current?.emit('player:move', {
          roomId: room.id,
          userId: user.id,
          lat: myPosRef.current[0],
          lng: myPosRef.current[1],
          accuracy: 20,
          motion: stats,
        });
      }
    }, 1000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(stepTimer);
      clearTimeout(sensorCheckTimer);
      if (flashTimer) clearTimeout(flashTimer);
      if (wakeLock) wakeLock.release().catch(() => {});
      motionTracker.destroy();
    };
  }, [screen, room?.id, room?.status, user?.id, isSpectator]);

  async function ensureUser() {
    if (!usernameInput.trim()) {
      alert('Lütfen oyuncu adını gir');
      return null;
    }
    requestAllPermissions();
    const res = await fetch(`${SERVER_URL}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: usernameInput.trim(), color: selectedColor }),
    });
    const data = await res.json();
    if (data.user) {
      setUser(data.user);
      localStorage.setItem('rt_user', JSON.stringify(data.user));
      return data.user;
    }
    return null;
  }

  async function handleAuth(nextScreen) {
    const authed = await ensureUser();
    if (authed && nextScreen) setScreen(nextScreen);
  }

  async function handleCreateRoom(e) {
    e.preventDefault();
    try {
      const activeUser = user || (await ensureUser());
      if (!activeUser) return;
      const res = await fetch(`${SERVER_URL}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...createForm, hostId: activeUser.id }),
      });
      const data = await res.json();
      if (data.error) return alert(data.error);
      if (!data.room?.id) return alert('Oda oluşturulamadı.');
      socketRef.current?.emit('room:join', { roomId: data.room.id, userId: activeUser.id, asSpectator: false });
    } catch (err) {
      alert('Sunucuya bağlanılamadı.');
    }
  }

  async function handleJoinRoom(id, asSpectator = false) {
    const activeUser = user || (await ensureUser());
    if (!activeUser) return;
    if (!id.trim()) return alert('Oda ID girin');
    socketRef.current.emit('room:join', {
      roomId: id.trim().toUpperCase(),
      userId: activeUser.id,
      asSpectator,
    });
  }

  function handleLeaveRoom() {
    if (room && user) {
      socketRef.current?.emit('room:leave', { roomId: room.id, userId: user.id });
    }
    setRoom(null);
    setScreen('menu');
  }

  const myPlayer = players.find((p) => p.id === user?.id);
  const displaySteps = Math.max(myPlayer?.steps || 0, localSteps);
  const displayMeters = myPlayer?.meters || 0;
  const activeContenders = players.filter((p) => !p.spectator);
  const alivePlayers = activeContenders.filter((p) => !p.eliminated);
  const aliveCount = alivePlayers.length;
  const vsWinner = room?.mode === 'vs' && room?.status === 'active' && activeContenders.length >= 2 && aliveCount === 1 ? alivePlayers[0] : null;

  // ---------------- LAST FINGER MODE ----------------
  if (screen === 'last-finger') {
    return (
      <LastFingerMode
        username={usernameInput || user?.username || ''}
        initialBet={createForm.wagerTitle}
        initialRoomName={createForm.name}
        initialMaxPlayers={createForm.maxPlayers}
        initialIsPublic={createForm.isPublic}
        autoCreate={true}
        onBack={() => setScreen('menu')}
      />
    );
  }

  // ---------------- NUMBER AVG MODE ----------------
  if (screen === 'number-avg') {
    return (
      <NumberAvgMode
        username={usernameInput || user?.username || ''}
        initialBet={createForm.wagerTitle}
        initialRoomName={createForm.name}
        initialMaxPlayers={createForm.maxPlayers}
        initialIsPublic={createForm.isPublic}
        autoCreate={true}
        onBack={() => setScreen('menu')}
      />
    );
  }

  // ---------------- WORD CHAIN MODE ----------------
  if (screen === 'word-chain') {
    return (
      <WordChainMode
        username={usernameInput || user?.username || ''}
        initialBet={createForm.wagerTitle}
        initialRoomName={createForm.name}
        initialMaxPlayers={createForm.maxPlayers}
        initialIsPublic={createForm.isPublic}
        autoCreate={true}
        onBack={() => setScreen('menu')}
      />
    );
  }

  // ---------------- CHAOS WORLD (EĞLENCE MODU) ----------------
  if (screen === 'chaos') {
    return (
      <ChaosWorldMode
        username={usernameInput || user?.username || ''}
        color={selectedColor}
        onBack={() => setScreen('menu')}
      />
    );
  }

  // ---------------- MENU SCREEN ----------------
  if (screen === 'menu') {
    return (
      <div className="min-h-screen bg-slate-950 relative overflow-hidden flex flex-col items-center justify-center p-5">
        <div className="pointer-events-none absolute -top-28 left-1/2 -translate-x-1/2 w-[500px] h-[500px] rounded-full bg-emerald-500/10 blur-3xl" />

        <div className="relative w-full max-w-md space-y-5">
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => {
                if (installPrompt) {
                  installPrompt.prompt();
                } else {
                  alert('Telefona yüklemek için tarayıcı menüsünden "Ana Ekrana Ekle" veya "Uygulamayı Yükle" seçeneğine dokun.');
                }
              }}
              className="px-4 py-2 rounded-full bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-300 text-xs font-bold flex items-center gap-2 transition shadow-lg shadow-emerald-950/50"
            >
              📲 Uygulamayı İndir / Yükle
            </button>
          </div>

          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-br from-emerald-500/25 to-cyan-500/20 border border-emerald-400/40 shadow-lg shadow-emerald-500/10">
              <MapPin className="w-8 h-8 text-emerald-400" />
            </div>
            <h1 className="text-4xl font-black tracking-tight bg-gradient-to-r from-emerald-400 via-teal-300 to-cyan-400 bg-clip-text text-transparent">
              REAL TERRITORY
            </h1>
            <p className="text-slate-400 text-sm">Gerçek dünyada yürü, alanları fethet, rakipleri ele.</p>
          </div>

          {lastRoomId && (
            <button
              type="button"
              onClick={() => handleJoinRoom(lastRoomId, true)}
              className="w-full py-3 px-4 rounded-2xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-400/40 text-indigo-200 text-sm font-bold flex items-center justify-between transition"
            >
              <span className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-indigo-400" /> Son Oyuna İzleyici Dön (#{lastRoomId})
              </span>
              <span className="text-xs text-indigo-400">Canlı İzle →</span>
            </button>
          )}

          <div className="bg-slate-900/80 backdrop-blur-xl border border-slate-800/90 rounded-3xl p-5 space-y-4 shadow-2xl">
            <div>
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Oyuncu Adı</label>
              <input
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="Örn: Ahmet"
                className="mt-1.5 w-full bg-slate-950/90 border border-slate-700/80 rounded-2xl px-4 py-3 text-white font-semibold focus:outline-none focus:border-emerald-400 transition"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Bölge Rengin</label>
                <span className="text-[11px] text-slate-500">Odada benzersiz atanır</span>
              </div>
              <div className="grid grid-cols-4 gap-2.5 mt-2">
                {COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setSelectedColor(c.hex)}
                    className={`h-10 rounded-xl border-2 transition-all ${
                      selectedColor === c.hex
                        ? 'border-white scale-105 shadow-lg'
                        : 'border-transparent opacity-65 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: c.hex }}
                    title={c.name}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <button
              onClick={() => handleAuth('join')}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 hover:brightness-110 text-slate-950 font-black text-lg flex items-center justify-center gap-2 shadow-xl shadow-emerald-500/20 transition"
            >
              <Play className="w-5 h-5 fill-slate-950" /> Oyuna Başla
            </button>
            <button
              onClick={() => setScreen('chaos')}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-fuchsia-500 via-purple-500 to-cyan-400 hover:brightness-110 text-slate-950 font-black text-base flex items-center justify-center gap-2 shadow-xl shadow-fuchsia-500/20 transition"
            >
              🌀 Eğlence Modu (Random World: Chaos)
            </button>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => handleAuth('create')}
                className="py-3.5 rounded-2xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 font-bold flex items-center justify-center gap-2 transition"
              >
                <PlusCircle className="w-5 h-5 text-cyan-400" /> Oda Oluştur
              </button>
              <button
                onClick={() => handleAuth('join')}
                className="py-3.5 rounded-2xl bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 font-bold flex items-center justify-center gap-2 transition"
              >
                <LogIn className="w-5 h-5 text-emerald-400" /> ID ile Katıl
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => handleAuth('profile')}
                className="py-3 rounded-2xl bg-slate-900/60 hover:bg-slate-900 border border-slate-800 text-slate-300 text-sm font-semibold flex items-center justify-center gap-2 transition"
              >
                <User className="w-4 h-4" /> Profil
              </button>
              <button
                onClick={() => setScreen('settings')}
                className="py-3 rounded-2xl bg-slate-900/60 hover:bg-slate-900 border border-slate-800 text-slate-300 text-sm font-semibold flex items-center justify-center gap-2 transition"
              >
                <Settings className="w-4 h-4" /> Ayarlar
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- CREATE ROOM ----------------
  if (screen === 'create') {
    return (
      <div className="min-h-screen bg-slate-950 p-5 flex flex-col items-center justify-center">
        <form
          onSubmit={(e) => {
            if (createForm.mode === 'last-finger') {
              e.preventDefault();
              setScreen('last-finger');
              return;
            }
            if (createForm.mode === 'number-avg') {
              e.preventDefault();
              setScreen('number-avg');
              return;
            }
            if (createForm.mode === 'word-chain') {
              e.preventDefault();
              setScreen('word-chain');
              return;
            }
            handleCreateRoom(e);
          }}
          className="w-full max-w-md bg-slate-900/90 backdrop-blur border border-slate-800 rounded-3xl p-6 space-y-4 shadow-2xl"
        >
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setScreen('menu')} className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h2 className="text-xl font-black">Oda Oluştur</h2>
              <p className="text-xs text-slate-400">Savaş modunu ve kuralları belirle</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setCreateForm({ ...createForm, mode: 'vs' })}
              className={`py-3 rounded-2xl border font-black text-xs transition ${
                createForm.mode === 'vs'
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              👟 Adım VS
            </button>
            <button
              type="button"
              onClick={() => setCreateForm({ ...createForm, mode: 'last-finger' })}
              className={`py-3 rounded-2xl border font-black text-xs transition ${
                createForm.mode === 'last-finger'
                  ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              ✋ Son Çeken
            </button>
            <button
              type="button"
              onClick={() => setCreateForm({ ...createForm, mode: 'number-avg' })}
              className={`py-3 rounded-2xl border font-black text-xs transition ${
                createForm.mode === 'number-avg'
                  ? 'bg-indigo-500/20 border-indigo-400 text-indigo-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              🔢 Sayı 0-100
            </button>
            <button
              type="button"
              onClick={() => setCreateForm({ ...createForm, mode: 'word-chain' })}
              className={`py-3 rounded-2xl border font-black text-xs transition ${
                createForm.mode === 'word-chain'
                  ? 'bg-purple-500/20 border-purple-400 text-purple-300'
                  : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              🧠 Kelime Zinciri
            </button>
          </div>

          <input
            required={createForm.mode === 'vs'}
            placeholder="Oda Adı (Örn: Kadıköy Meydan)"
            value={createForm.name}
            onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
            className="w-full bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 focus:outline-none focus:border-emerald-400"
          />
          {createForm.mode === 'vs' && (
            <input
              placeholder="Özel Oda ID (Boş bırakılırsa otomatik)"
              value={createForm.customId}
              onChange={(e) => setCreateForm({ ...createForm, customId: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 uppercase focus:outline-none focus:border-emerald-400"
            />
          )}
          <input
            placeholder="İddia Başlığı (Örn: Kahve ısmarlar / 500 TL)"
            value={createForm.wagerTitle}
            onChange={(e) => setCreateForm({ ...createForm, wagerTitle: e.target.value })}
            className="w-full bg-slate-950 border border-amber-500/40 rounded-2xl px-4 py-3 text-amber-300 focus:outline-none focus:border-amber-400"
          />

          <div className="flex gap-3">
            <select
              value={createForm.maxPlayers}
              onChange={(e) => setCreateForm({ ...createForm, maxPlayers: Number(e.target.value) })}
              className="w-1/2 bg-slate-950 border border-slate-700 rounded-2xl px-4 py-3 font-semibold"
            >
              {(createForm.mode === 'last-finger'
                ? [4, 3, 2]
                : createForm.mode === 'number-avg' || createForm.mode === 'word-chain'
                ? [10, 8, 6, 4, 3, 2]
                : [5, 4, 3, 2, 1]
              ).map((n) => (
                <option key={n} value={n}>
                  {n} Kişilik
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setCreateForm({ ...createForm, isPublic: !createForm.isPublic })}
              className="w-1/2 rounded-2xl border border-slate-700 bg-slate-950 font-bold text-sm"
            >
              {createForm.isPublic ? '🌐 Herkese Açık' : '🔒 Özel Oda'}
            </button>
          </div>

          <button
            type="submit"
            className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-400 text-slate-950 font-black text-lg shadow-xl shadow-emerald-500/20"
          >
            {createForm.mode === 'last-finger'
              ? 'Son Çeken Odasını Kur'
              : createForm.mode === 'number-avg'
              ? 'Sayı Tahmin Odasını Kur'
              : createForm.mode === 'word-chain'
              ? 'Kelime Zinciri Odasını Kur'
              : 'Odayı Kur ve Gir'}
          </button>
        </form>
      </div>
    );
  }

  // ---------------- JOIN ROOM ----------------
  if (screen === 'join') {
    return (
      <div className="min-h-screen bg-slate-950 p-5 flex flex-col items-center">
        <div className="w-full max-w-md space-y-4">
          <div className="flex items-center gap-3">
            <button onClick={() => setScreen('menu')} className="p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h2 className="text-xl font-black">Odaya Katıl / İzle</h2>
              <p className="text-xs text-slate-400">ID gir veya aktif odalardan seç</p>
            </div>
          </div>

          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 space-y-2">
            <input
              value={joinId}
              onChange={(e) => setJoinId(e.target.value)}
              placeholder="Oda ID (Örn: A7X9K2)"
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 uppercase font-bold tracking-wider"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleJoinRoom(joinId, false)}
                className="py-3 rounded-xl bg-emerald-500 text-slate-950 font-black text-sm"
              >
                Oyuncu Katıl
              </button>
              <button
                onClick={() => handleJoinRoom(joinId, true)}
                className="py-3 rounded-xl bg-indigo-500/20 border border-indigo-400/50 text-indigo-200 font-bold text-sm flex items-center justify-center gap-1.5"
              >
                <Eye className="w-4 h-4" /> İzleyici Gir
              </button>
            </div>
          </div>

          <div className="space-y-2.5 pt-2">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Açık Odalar</h3>
            {publicRooms.length === 0 && (
              <div className="p-6 rounded-2xl bg-slate-900/50 border border-slate-800/80 text-center text-slate-500 text-sm">
                Henüz açık oda yok. Yeni bir oda kur!
              </div>
            )}
            {publicRooms.map((r) => (
              <div
                key={r.id}
                className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 flex justify-between items-center gap-3"
              >
                <div className="min-w-0">
                  <div className="font-bold flex items-center gap-2 flex-wrap">
                    <span className="truncate">{r.name}</span>
                    <span className="text-[11px] text-slate-400">#{r.id}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        r.mode === 'vs' ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'
                      }`}
                    >
                      {r.mode === 'vs' ? 'VS' : 'TOPRAK'}
                    </span>
                  </div>
                  {r.wager_title && <div className="text-xs text-amber-400 mt-0.5 truncate">🏆 {r.wager_title}</div>}
                  <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-2">
                    <span className="flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" /> {r.player_count}/{r.max_players}
                    </span>
                    <span>• {r.status === 'active' ? '🟢 Devam Ediyor' : '⏳ Bekliyor'}</span>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5 shrink-0">
                  {!(r.mode === 'vs' && r.status === 'active') && (
                    <button
                      onClick={() => handleJoinRoom(r.id, false)}
                      className="px-4 py-2 rounded-xl font-bold text-xs bg-emerald-500 text-slate-950"
                    >
                      Katıl
                    </button>
                  )}
                  <button
                    onClick={() => handleJoinRoom(r.id, true)}
                    className="px-4 py-1.5 rounded-xl font-bold text-[11px] bg-indigo-500/25 border border-indigo-400/50 text-indigo-200"
                  >
                    İzle
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ---------------- PROFILE / SETTINGS ----------------
  if (screen === 'profile' || screen === 'settings') {
    return (
      <div className="min-h-screen bg-slate-950 p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-4">
          <div className="flex items-center gap-3">
            <button onClick={() => setScreen('menu')} className="p-2.5 rounded-xl bg-slate-800">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-xl font-black">{screen === 'profile' ? 'Profil' : 'Ayarlar'}</h2>
          </div>
          {screen === 'profile' ? (
            <div className="space-y-3">
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="text-slate-400 text-sm">
                  Oyuncu: <span className="text-white font-bold">{user?.username}</span>
                </div>
                <div className="flex items-center gap-2 text-slate-400 text-sm">
                  Renk: <span className="w-5 h-5 rounded-full inline-block border border-white/40" style={{ backgroundColor: user?.color }} />
                </div>
                <div className="text-slate-400 text-sm">
                  Toplam Adım: <span className="text-emerald-400 font-bold">{(user?.total_steps || 0).toLocaleString('tr-TR')}</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between p-4 rounded-2xl bg-slate-950 border border-slate-800">
              <span className="flex items-center gap-2 font-semibold">
                <Volume2 className="w-5 h-5 text-emerald-400" /> Saldırı Sesli Alarmı
              </span>
              <button
                onClick={() => setSoundEnabled(!soundEnabled)}
                className={`px-4 py-2 rounded-xl font-bold ${soundEnabled ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-400'}`}
              >
                {soundEnabled ? 'Açık' : 'Kapalı'}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ---------------- GAME SCREEN ----------------
  return (
    <div className="relative h-screen w-screen overflow-hidden bg-slate-950">
      {/* Map hidden in VS mode */}
      <div ref={mapContainerRef} className={`h-full w-full z-0 ${room?.mode === 'vs' ? 'hidden' : ''}`} />

      {/* VS Arena Ambient Background */}
      {room?.mode === 'vs' && (
        <div className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_top,_rgba(16,185,129,0.14),_transparent_55%)]" />
      )}

      {/* Top Tactical HUD */}
      <div className="absolute top-3 left-3 right-3 z-20 flex flex-col gap-2 pointer-events-none">
        <div className="flex items-start justify-between gap-2 pointer-events-auto">
          {/* Player Step / Distance / Territory Card with White Step Flash */}
          <div
            className={`backdrop-blur-xl border rounded-2xl px-4 py-2.5 flex items-center gap-3 transition-all duration-150 ${
              stepFlash
                ? 'bg-white/40 border-white ring-4 ring-white shadow-[0_0_36px_rgba(255,255,255,1)]'
                : captureFlash
                ? 'bg-emerald-500/35 border-emerald-300 ring-2 ring-emerald-400'
                : 'bg-slate-900/90 border-slate-700/80 shadow-xl'
            }`}
          >
            <span className="w-3.5 h-3.5 rounded-full shrink-0 ring-2 ring-white/40" style={{ backgroundColor: user?.color }} />
            <div>
              <div className="text-[11px] text-slate-300 font-semibold flex items-center gap-1.5">
                <span>#{room?.id} • {room?.name}</span>
                {room?.mode === 'vs' && (
                  <span className="px-1.5 py-0.5 rounded bg-rose-500/25 text-rose-300 text-[9px] font-black">
                    VS ({aliveCount}/{activeContenders.length})
                  </span>
                )}
              </div>

              {isSpectator ? (
                <div className="text-sm font-black text-indigo-300 flex items-center gap-1.5 mt-0.5">
                  <Eye className="w-4 h-4" /> İZLEYİCİ MODU
                </div>
              ) : (
                <>
                  <div className="flex items-baseline gap-2.5 flex-wrap">
                    <span className="text-3xl font-black text-white tracking-tight tabular-nums leading-none flex items-center gap-1">
                      <Footprints className="w-5 h-5 text-emerald-400" />
                      {sensorSupported ? `${displaySteps.toLocaleString('tr-TR')}` : 'Sensör Yok'}
                    </span>
                    <span className="text-xs font-extrabold text-cyan-300">
                      {displayMeters >= 1000
                        ? `${(displayMeters / 1000).toFixed(2)} KM`
                        : `${displayMeters} M`}
                    </span>
                    {room?.mode !== 'vs' && (
                      <span className="text-xs font-extrabold text-emerald-300">{myPlayer?.area_m2 || 0} M²</span>
                    )}
                  </div>
                  <div className="text-[10px] text-emerald-400/90 font-semibold mt-0.5">
                    {sensorSupported
                      ? `Bugün: ${(myPlayer?.user_today_steps || 0).toLocaleString('tr-TR')} • Toplam: ${(myPlayer?.user_total_steps || 0).toLocaleString('tr-TR')} adım`
                      : 'Cihaz ivmeölçer/jiroskop desteklemiyor — tahmini adım üretilmiyor'}
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex gap-1.5">
            {room?.mode !== 'vs' && (
              <button
                onClick={() => {
                  if (myPosRef.current && mapRef.current) {
                    mapRef.current.setView(myPosRef.current, 18);
                  }
                }}
                className="p-3 rounded-2xl bg-slate-900/90 border border-slate-700 text-emerald-400 hover:bg-slate-800"
                title="Konumuma Odaklan"
              >
                <Crosshair className="w-5 h-5" />
              </button>
            )}
            <button
              onClick={() => setShowLeaderboard(!showLeaderboard)}
              className="p-3 rounded-2xl bg-slate-900/90 border border-slate-700 text-amber-400 hover:bg-slate-800"
              title="Liderlik Tablosu"
            >
              <Trophy className="w-5 h-5" />
            </button>
            <button
              onClick={handleLeaveRoom}
              className="p-3 rounded-2xl bg-slate-900/90 border border-slate-700 text-rose-400 hover:bg-slate-800"
              title="Oyundan Çık (İzleyici olarak dönebilirsin)"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>

        {room?.wager_title && (
          <div className="self-center bg-amber-500/20 border border-amber-400/40 backdrop-blur px-4 py-1 rounded-full text-xs font-bold text-amber-300 shadow">
            🏆 {room.wager_title}
          </div>
        )}

        {captureToast && (
          <div className="self-center bg-emerald-500 text-slate-950 px-4 py-1.5 rounded-full text-xs font-black flex items-center gap-1.5 shadow-lg animate-bounce">
            <Sparkles className="w-4 h-4" /> {captureToast}
          </div>
        )}

        {alarm && (
          <div className="bg-red-600/95 border border-red-300 rounded-2xl p-3 flex items-center gap-3 animate-pulse pointer-events-auto shadow-xl">
            <ShieldAlert className="w-6 h-6 text-white shrink-0" />
            <div className="text-sm font-bold text-white">{alarm.message}</div>
          </div>
        )}
      </div>

      {/* VS Arena: Esports Grade Medium Squares + 0ms Synced Steps & White Flash */}
      {room?.mode === 'vs' && room?.status === 'active' && (
        <div className="absolute inset-x-3 top-28 bottom-16 z-10 flex flex-col items-center justify-center gap-3 pointer-events-none">
          <div className="flex items-center gap-3 bg-slate-900/90 backdrop-blur border border-slate-700/80 px-4 py-1.5 rounded-full text-xs font-bold shadow-lg">
            <span className="text-rose-400 flex items-center gap-1">
              <Swords className="w-3.5 h-3.5" /> VS ARENA
            </span>
            <span className="text-slate-500">•</span>
            <span className="text-emerald-300 tabular-nums">
              {String(Math.floor(vsElapsedSec / 60)).padStart(2, '0')}:{String(vsElapsedSec % 60).padStart(2, '0')}
            </span>
            <span className="text-slate-500">•</span>
            <span className="text-amber-300">Hayatta: {aliveCount}/{activeContenders.length}</span>
          </div>

          {vsWinner && (
            <div className="bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950 px-5 py-2 rounded-2xl font-black text-sm shadow-2xl animate-bounce">
              🏆 KAZANAN: {vsWinner.username}!
            </div>
          )}

          <div
            className={`w-full max-w-lg grid gap-2.5 ${
              activeContenders.length <= 1 ? 'grid-cols-1 max-w-xs' : 'grid-cols-2'
            }`}
          >
            {activeContenders.map((p, idx) => {
              const isMe = p.id === user?.id;
              const flashMe = isMe && stepFlash;
              const pSteps = isMe ? displaySteps : (p.steps || 0);
              const pMeters = isMe ? displayMeters : (p.meters || 0);
              const idleSec = flashMe ? 0 : (p.idle_sec ?? 0);
              const dangerPct = p.eliminated ? 100 : Math.min(100, (idleSec / 3) * 100);
              const statusText = p.eliminated ? 'ELENDİ' : idleSec >= 2 ? 'DURUYOR!' : 'YÜRÜYOR';
              const statusColor = p.eliminated
                ? 'bg-red-500/25 text-red-300 border-red-500/50'
                : idleSec >= 2
                ? 'bg-amber-500/25 text-amber-300 border-amber-500/50 animate-pulse'
                : 'bg-emerald-500/25 text-emerald-300 border-emerald-500/50';

              return (
                <div
                  key={p.id}
                  style={{ borderTopColor: flashMe ? '#ffffff' : p.color }}
                  className={`backdrop-blur-xl border-2 rounded-3xl p-3.5 flex flex-col justify-between aspect-square transition-all duration-100 ${
                    flashMe
                      ? 'bg-white/50 border-white ring-4 ring-white shadow-[0_0_50px_rgba(255,255,255,1)] scale-[1.03]'
                      : p.eliminated
                      ? 'bg-slate-900/55 border-red-900/60 opacity-60'
                      : 'bg-slate-900/90 border-slate-700/80 shadow-2xl'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[10px] font-black text-slate-400">#{idx + 1}</span>
                      <span className="w-3.5 h-3.5 rounded-full shrink-0 ring-2 ring-white/40" style={{ backgroundColor: p.color }} />
                      <span className="font-extrabold text-xs truncate">
                        {p.username} {isMe ? '(Sen)' : ''}
                      </span>
                    </div>
                    <span className={`text-[9px] font-black px-2 py-0.5 rounded-full border shrink-0 ${statusColor}`}>
                      {statusText}
                    </span>
                  </div>

                  <div className="text-center my-1">
                    <div className="text-[10px] text-slate-300 uppercase font-bold tracking-wider">Adım</div>
                    <div className="text-5xl font-black text-white leading-none tracking-tight tabular-nums drop-shadow">
                      {isMe && !sensorSupported ? '—' : pSteps.toLocaleString('tr-TR')}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5 text-center">
                      <div className="bg-slate-950/75 rounded-xl p-1.5">
                        <div className="text-[9px] text-slate-400 font-semibold">Mesafe</div>
                        <div className="font-extrabold text-xs text-cyan-400 tabular-nums">{pMeters}m</div>
                      </div>
                      <div className="bg-slate-950/75 rounded-xl p-1.5">
                        <div className="text-[9px] text-slate-400 font-semibold">Durma</div>
                        <div className="font-extrabold text-xs text-amber-400 tabular-nums">{idleSec}sn</div>
                      </div>
                    </div>
                    <div className="h-1.5 w-full bg-slate-950 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${
                          idleSec >= 2 ? 'bg-red-500' : idleSec >= 1 ? 'bg-amber-400' : 'bg-emerald-400'
                        }`}
                        style={{ width: `${dangerPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Waiting Room Controls (Instant Start — No Countdown) */}
      {room?.status === 'waiting' && (
        <div className="absolute bottom-20 left-4 right-4 z-20 flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText(room.id);
              alert(`Oda Kodu Kopyalandı: ${room.id}`);
            }}
            className="bg-slate-900/95 backdrop-blur border border-emerald-500/40 rounded-2xl px-4 py-2 text-xs text-slate-300 flex items-center gap-2 shadow-lg"
          >
            <span>Oda ID: <strong className="text-emerald-400 tracking-wider">{room.id}</strong> (Kopyala)</span>
            <span>•</span>
            <span>Oyuncu: <strong className="text-white">{activeContenders.length}</strong></span>
            <span>•</span>
            <span>Hazır: <strong className="text-emerald-400">{activeContenders.filter((p) => p.ready).length}</strong></span>
          </button>
          {!isSpectator && (
            <div className="flex justify-center gap-3">
              <button
                onClick={() => socketRef.current.emit('room:ready', { roomId: room.id, userId: user.id, ready: !myPlayer?.ready })}
                className="px-6 py-3.5 rounded-2xl bg-slate-900 border border-emerald-400 text-emerald-400 font-bold flex items-center gap-2 shadow-xl"
              >
                <CheckCircle2 className="w-5 h-5" /> {myPlayer?.ready ? 'Hazırım' : 'Hazır Ol'}
              </button>
              {room.host_id === user?.id && (
                <button
                  onClick={() => socketRef.current.emit('game:start', { roomId: room.id, userId: user.id })}
                  className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-400 text-slate-950 font-black flex items-center gap-2 shadow-xl"
                >
                  <Play className="w-5 h-5 fill-slate-950" /> Oyunu Başlat
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Bottom GPS, Sensor Status & Live Phone Motion Visualizer */}
      <div className="absolute bottom-3 left-3 right-3 z-20 flex justify-between items-end gap-2 pointer-events-none">
        <div className="flex flex-col gap-1.5 items-start">
          <div
            className={`px-3.5 py-2 rounded-full text-xs font-semibold backdrop-blur border ${
              gpsStatus.ok
                ? 'bg-emerald-950/85 border-emerald-500/40 text-emerald-300'
                : 'bg-red-950/85 border-red-500/40 text-red-300'
            }`}
          >
            {gpsStatus.text}
          </div>
          {!sensorSupported && (
            <div className="px-3 py-1.5 rounded-full text-[11px] font-semibold backdrop-blur border bg-amber-950/85 border-amber-500/40 text-amber-300">
              İvmeölçer/Jiroskop algılanmadı (Sadece GPS)
            </div>
          )}
        </div>

        {/* Live Animated Phone Motion Widget */}
        {sensorSupported && !isSpectator && (
          <div
            className={`pointer-events-auto backdrop-blur-xl border rounded-2xl px-3 py-2 flex items-center gap-2.5 shadow-xl transition-colors ${
              phoneMotion.state === 'DELIBERATE'
                ? 'bg-red-950/90 border-red-500/70 text-red-200'
                : phoneMotion.state === 'ACCIDENTAL'
                ? 'bg-amber-950/85 border-amber-500/60 text-amber-200'
                : phoneMotion.state === 'STEADY_WALK'
                ? 'bg-emerald-950/85 border-emerald-500/60 text-emerald-200'
                : 'bg-slate-900/85 border-slate-700/80 text-slate-300'
            }`}
          >
            <div className="w-9 h-11 flex items-center justify-center perspective-[200px]">
              <div
                className={`w-6 h-10 rounded-md border-2 flex flex-col items-center justify-between p-1 transition-transform duration-75 ${
                  phoneMotion.state === 'DELIBERATE'
                    ? 'border-red-400 bg-red-500/30 shadow-[0_0_12px_rgba(248,113,113,0.8)]'
                    : phoneMotion.state === 'ACCIDENTAL'
                    ? 'border-amber-400 bg-amber-500/25 shadow-[0_0_10px_rgba(251,191,36,0.6)]'
                    : phoneMotion.state === 'STEADY_WALK'
                    ? 'border-emerald-400 bg-emerald-500/25 shadow-[0_0_10px_rgba(52,211,153,0.6)]'
                    : 'border-slate-400 bg-slate-800'
                }`}
                style={{
                  transform: `rotateX(${phoneMotion.tiltX}deg) rotateY(${phoneMotion.tiltY}deg) translateY(${phoneMotion.bounceY}px)`,
                }}
              >
                <span className="w-2.5 h-0.5 rounded-full bg-current opacity-60" />
                <span className="w-1.5 h-1.5 rounded-full bg-current" />
              </div>
            </div>
            <div className="min-w-[115px]">
              <div className="text-[10px] font-black tracking-wide uppercase">
                {phoneMotion.state === 'DELIBERATE'
                  ? 'BİLEREK SALLAMA! ✕'
                  : phoneMotion.state === 'ACCIDENTAL'
                  ? 'HAFİF OYNAMA (NORMAL)'
                  : phoneMotion.state === 'STEADY_WALK'
                  ? 'SABİT YÜRÜYÜŞ ✓'
                  : 'TELEFON SABİT'}
              </div>
              <div className="text-[9px] opacity-80">
                {phoneMotion.state === 'DELIBERATE'
                  ? 'Sayım Durduruldu'
                  : phoneMotion.state === 'ACCIDENTAL'
                  ? 'Yanlışlıkla oynama — devam!'
                  : `Yoğunluk: %${phoneMotion.intensity}`}
              </div>
              <div className="h-1 w-full bg-slate-950/80 rounded-full overflow-hidden mt-1">
                <div
                  className={`h-full transition-all duration-75 ${
                    phoneMotion.state === 'DELIBERATE'
                      ? 'bg-red-400'
                      : phoneMotion.state === 'ACCIDENTAL'
                      ? 'bg-amber-400'
                      : phoneMotion.state === 'STEADY_WALK'
                      ? 'bg-emerald-400'
                      : 'bg-slate-400'
                  }`}
                  style={{ width: `${phoneMotion.intensity}%` }}
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Leaderboard Drawer */}
      {showLeaderboard && (
        <div className="absolute top-28 right-3 w-76 z-30 bg-slate-900/95 backdrop-blur-xl border border-slate-700 rounded-3xl p-4 space-y-2 shadow-2xl">
          <div className="font-black text-sm flex items-center gap-2 text-amber-400">
            <Trophy className="w-4 h-4" /> Liderlik Tablosu
          </div>
          {players.map((p, idx) => (
            <div key={p.id} className="flex items-center justify-between text-xs py-2 border-b border-slate-800 last:border-0 gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-slate-400 font-bold w-4">{idx + 1}.</span>
                <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                <span className="font-bold truncate">{p.username}</span>
                {p.spectator ? (
                  <span className="text-[10px] text-indigo-400">(İzleyici)</span>
                ) : p.eliminated ? (
                  <span className="text-[10px] text-red-400">(Elendi)</span>
                ) : !p.online ? (
                  <span className="text-[10px] text-slate-500">(Çevrimdışı)</span>
                ) : null}
              </div>
              <span className="font-extrabold text-emerald-400 shrink-0 tabular-nums">
                {room?.mode === 'vs' ? `${p.steps || 0} adım` : `${p.area_m2} m²`}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* 1V1 TERRITORY DUEL OVERLAY */}
      {duel && (
        <div className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-2xl flex flex-col justify-between p-5 overflow-hidden">
          {/* Dual Player Color Light Glows */}
          <div
            className="pointer-events-none absolute -left-24 top-1/4 w-72 h-72 rounded-full blur-3xl opacity-30"
            style={{ backgroundColor: duel.attacker.color }}
          />
          <div
            className="pointer-events-none absolute -right-24 bottom-1/4 w-72 h-72 rounded-full blur-3xl opacity-30"
            style={{ backgroundColor: duel.defender.color }}
          />

          {/* Top Bar: Countdown / Timer & Leader */}
          <div className="relative z-10 flex flex-col items-center gap-2 pt-2">
            <div className="text-xs font-black tracking-widest uppercase text-slate-400">
              1v1 TOPRAK SAVAŞI
            </div>

            {duel.status === 'countdown' && (
              <div className="text-6xl font-black text-amber-400 animate-bounce drop-shadow-lg">
                {duel.countdown}
              </div>
            )}

            {duel.status === 'racing' && (
              <>
                <div
                  className={`text-2xl font-black px-5 py-1.5 rounded-full border tabular-nums ${
                    duel.remainingSec <= 3
                      ? 'bg-red-500/25 border-red-400 text-red-300 animate-pulse scale-105'
                      : 'bg-slate-900/90 border-slate-700 text-white'
                  }`}
                >
                  Kalan süre: {String(duel.remainingSec).padStart(2, '0')} saniye
                </div>
                <div
                  className={`text-xs font-black px-4 py-1 rounded-full ${
                    duel.leader === 'attacker'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                      : duel.leader === 'defender'
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                  }`}
                >
                  {duel.leader === 'attacker'
                    ? 'Saldıran önde!'
                    : duel.leader === 'defender'
                    ? 'Savunan önde!'
                    : 'Berabere — Savunan avantajlı!'}
                </div>
              </>
            )}
          </div>

          {/* Center Arena: Attacker (Left) vs Defender (Right) */}
          {duel.status !== 'finished' ? (
            <div className="relative z-10 grid grid-cols-1 sm:grid-cols-3 items-center gap-4 my-auto max-w-2xl w-full mx-auto">
              {/* Attacker Card */}
              <div
                className="bg-slate-900/90 border-2 rounded-3xl p-4 flex flex-col items-center text-center gap-2 shadow-2xl"
                style={{ borderColor: duel.attacker.color }}
              >
                <span className="text-[10px] font-black tracking-widest uppercase px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/40">
                  SALDIRAN
                </span>
                <div
                  className="w-16 h-16 rounded-full flex items-center justify-center text-2xl font-black text-slate-950 ring-4 ring-white/20 shadow-lg"
                  style={{ backgroundColor: duel.attacker.color }}
                >
                  {duel.attacker.username?.[0]?.toUpperCase() || 'A'}
                </div>
                <div className="font-black text-lg text-white truncate max-w-full">
                  {duel.attacker.username}
                </div>
                <div className="text-3xl font-black text-emerald-400 tabular-nums">
                  {duel.attacker.meters} metre
                </div>
                <div className="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden">
                  <div
                    className="h-full transition-all duration-300 rounded-full"
                    style={{
                      backgroundColor: duel.attacker.color,
                      width: `${Math.min(100, (duel.attacker.meters / Math.max(25, duel.attacker.meters, duel.defender.meters)) * 100)}%`,
                    }}
                  />
                </div>
              </div>

              {/* Center VS */}
              <div className="flex flex-col items-center justify-center py-1">
                <div className="text-5xl sm:text-6xl font-black italic tracking-tighter bg-gradient-to-b from-amber-300 via-orange-400 to-rose-500 bg-clip-text text-transparent drop-shadow-2xl animate-pulse">
                  VS
                </div>
                {duel.status === 'racing' && duel.countdown === 'SAVAŞ BAŞLADI!' && (
                  <div className="text-[11px] font-black text-emerald-300 mt-1">YÜRÜ!</div>
                )}
              </div>

              {/* Defender Card */}
              <div
                className="bg-slate-900/90 border-2 rounded-3xl p-4 flex flex-col items-center text-center gap-2 shadow-2xl"
                style={{ borderColor: duel.defender.color }}
              >
                <span className="text-[10px] font-black tracking-widest uppercase px-2.5 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                  SAVUNAN
                </span>
                <div
                  className="w-16 h-16 rounded-full flex items-center justify-center text-2xl font-black text-slate-950 ring-4 ring-white/20 shadow-lg"
                  style={{ backgroundColor: duel.defender.color }}
                >
                  {duel.defender.username?.[0]?.toUpperCase() || 'S'}
                </div>
                <div className="font-black text-lg text-white truncate max-w-full">
                  {duel.defender.username}
                </div>
                <div className="text-3xl font-black text-emerald-400 tabular-nums">
                  {duel.defender.meters} metre
                </div>
                <div className="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden">
                  <div
                    className="h-full transition-all duration-300 rounded-full"
                    style={{
                      backgroundColor: duel.defender.color,
                      width: `${Math.min(100, (duel.defender.meters / Math.max(25, duel.attacker.meters, duel.defender.meters)) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          ) : (
            /* Victory / Result Celebration Screen */
            <div className="relative z-10 my-auto max-w-md w-full mx-auto bg-slate-900/95 border-2 border-amber-400/70 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
              {duel.result?.outcome === 'INVALID_GPS' ? (
                <>
                  <div className="text-2xl font-black text-amber-400">GPS DOĞRULAMASI YETERSİZ</div>
                  <div className="text-sm text-slate-300">Savaş iptal edildi, haritaya dönülüyor...</div>
                </>
              ) : (
                <>
                  <div className="text-xs font-black tracking-widest uppercase text-amber-400">SAVAŞ SONUCU</div>
                  <div className="text-4xl font-black text-white animate-bounce">
                    KAZANAN: {duel.result?.winnerName?.toUpperCase()}!
                  </div>
                  <div className="space-y-1 text-base font-bold">
                    <div className="text-slate-200">
                      {duel.attacker.username}: <span className="text-emerald-400">{duel.attacker.meters} metre</span>
                    </div>
                    <div className="text-slate-200">
                      {duel.defender.username}: <span className="text-cyan-400">{duel.defender.meters} metre</span>
                    </div>
                  </div>
                  <div
                    className={`py-2.5 px-4 rounded-2xl font-black text-sm ${
                      duel.result?.outcome === 'CAPTURED'
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-cyan-500 text-slate-950'
                    }`}
                  >
                    {duel.result?.outcome === 'CAPTURED' ? 'TOPRAK ELE GEÇİRİLDİ!' : 'TOPRAK BAŞARIYLA KORUNDU!'}
                  </div>
                  <div className="text-xs text-slate-400">Ana haritaya dönülüyor...</div>
                </>
              )}
            </div>
          )}

          {/* Bottom Safe Walk Notice & Forfeit */}
          <div className="relative z-10 flex items-center justify-between gap-3 max-w-2xl w-full mx-auto pb-2">
            <span className="text-[11px] text-slate-400 font-semibold">
              Güvenlik için koşmayın, normal yürüyüşle ilerleyin.
            </span>
            {duel.status !== 'finished' && (
              <button
                onClick={() => socketRef.current?.emit('duel:leave', { duelId: duel.duelId, userId: user?.id })}
                className="px-3.5 py-2 rounded-xl bg-rose-500/20 border border-rose-500/40 text-rose-300 text-xs font-bold"
              >
                Savaştan Çekil
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
