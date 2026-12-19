import { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import L from 'leaflet';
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
} from 'lucide-react';
import { createMotionTracker, playAlarmSiren, requestAllPermissions, requestNotificationPermission, sendOSNotification } from './utils/sensors';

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
    mode: 'territory',
    maxPlayers: 10,
    isPublic: true,
  });

  // Active game state
  const [room, setRoom] = useState(null);
  const [players, setPlayers] = useState([]);
  const [territories, setTerritories] = useState({});
  const [countdown, setCountdown] = useState(null);
  const [alarm, setAlarm] = useState(null);
  const [gpsStatus, setGpsStatus] = useState({ text: 'GPS Bekleniyor...', ok: true });
  const [sensorSupported, setSensorSupported] = useState(true);
  const [stepFlash, setStepFlash] = useState(false);
  const [captureFlash, setCaptureFlash] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [installPrompt, setInstallPrompt] = useState(null);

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
  const playerMarkersRef = useRef(new Map());
  const myPosRef = useRef(null);

  // Initialize Socket.IO
  useEffect(() => {
    const s = io(SERVER_URL, { autoConnect: true });
    socketRef.current = s;

    s.on('room:state', ({ room: r, players: p, territories: t }) => {
      setRoom(r);
      setPlayers(p);
      const mapObj = {};
      t.forEach((cell) => {
        mapObj[cell.cell_id] = cell;
      });
      setTerritories(mapObj);
      setScreen('game');
    });

    s.on('leaderboard:update', ({ players: p }) => {
      setPlayers(p);
    });

    s.on('game:countdown', ({ seconds }) => {
      let c = seconds;
      setCountdown(c);
      const timer = setInterval(() => {
        c -= 1;
        if (c > 0) {
          setCountdown(c);
        } else if (c === 0) {
          setCountdown(room?.mode === 'vs' ? 'DURMA!' : 'BAŞLA!');
        } else {
          setCountdown(null);
          clearInterval(timer);
        }
      }, 1000);
    });

    s.on('game:started', () => {
      setRoom((prev) => (prev ? { ...prev, status: 'active' } : prev));
    });

    s.on('territory:captured', (cell) => {
      setTerritories((prev) => ({ ...prev, [cell.cell_id]: cell }));
      if (cell.owner_id === user?.id) {
        setCaptureFlash(true);
        setTimeout(() => setCaptureFlash(false), 650);
      }
    });

    s.on('player:position', ({ userId, username, color, lat, lng }) => {
      if (!mapRef.current) return;
      let marker = playerMarkersRef.current.get(userId);
      if (!marker) {
        marker = L.circleMarker([lat, lng], {
          radius: 9,
          color: '#ffffff',
          weight: 2,
          fillColor: color,
          fillOpacity: 1,
        })
          .bindTooltip(username, { permanent: true, direction: 'top', offset: [0, -10] })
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

    s.on('movement:rejected', ({ detail }) => {
      setGpsStatus({ text: detail || 'Hareket doğrulanamadı', ok: false });
    });

    s.on('error:msg', ({ message }) => {
      alert(message);
    });

    return () => s.disconnect();
  }, [soundEnabled]);

  useEffect(() => {
    if (user && socketRef.current) {
      socketRef.current.emit('user:register', { userId: user.id });
    }
  }, [user]);

  // Fetch public rooms when opening join screen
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
    }).setView([41.0082, 28.9784], 17);

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      cellLayersRef.current.clear();
      playerMarkersRef.current.clear();
    };
  }, [screen]);

  // Sync territory cells onto Leaflet map
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    Object.values(territories).forEach((cell) => {
      const existing = cellLayersRef.current.get(cell.cell_id);
      if (existing) {
        existing.setStyle({ color: cell.owner_color, fillColor: cell.owner_color });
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
            weight: 1,
            fillColor: cell.owner_color,
            fillOpacity: 0.42,
          }
        ).addTo(map);
        cellLayersRef.current.set(cell.cell_id, rect);
      }
    });
  }, [territories]);

  // Real GPS + Accelerometer tracking during active game
  useEffect(() => {
    if (screen !== 'game' || !room || !user) return;
    requestNotificationPermission();
    let flashTimer = null;
    const triggerStepFlash = () => {
      setStepFlash(true);
      if (flashTimer) clearTimeout(flashTimer);
      flashTimer = setTimeout(() => setStepFlash(false), 320);
    };
    const motionTracker = createMotionTracker(() => {
      if (room.status === 'active') triggerStepFlash();
    });

    // Keep screen/sensors active in foreground when supported (battery-friendly WakeLock)
    let wakeLock = null;
    if ('wakeLock' in navigator) {
      navigator.wakeLock.request('screen').then((wl) => {
        wakeLock = wl;
      }).catch(() => {});
    }

    if (!('geolocation' in navigator)) {
      setGpsStatus({ text: 'Cihazda GPS desteklenmiyor', ok: false });
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        myPosRef.current = [latitude, longitude];
        if (mapRef.current && !mapRef.current._rtCentered) {
          mapRef.current.setView([latitude, longitude], 18);
          mapRef.current._rtCentered = true;
        }
        setGpsStatus({ text: `GPS Aktif (±${Math.round(accuracy)}m)`, ok: accuracy <= 100 });

        if (room.status === 'active') {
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

    // 1.2s motion heartbeat so rhythmic walking steps count even if GPS holds position indoors
    const stepTimer = setInterval(() => {
      if (room.status !== 'active' || !myPosRef.current) return;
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
    }, 1200);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(stepTimer);
      clearTimeout(sensorCheckTimer);
      if (flashTimer) clearTimeout(flashTimer);
      if (wakeLock) wakeLock.release().catch(() => {});
      motionTracker.destroy();
    };
  }, [screen, room?.id, room?.status, user?.id]);

  async function handleAuth(nextScreen) {
    if (!usernameInput.trim()) return alert('Lütfen oyuncu adını gir');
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
      if (nextScreen) setScreen(nextScreen);
    }
  }

  async function handleCreateRoom(e) {
    e.preventDefault();
    if (!user) return alert('Önce giriş yapmalısın');
    const res = await fetch(`${SERVER_URL}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...createForm, hostId: user.id }),
    });
    const data = await res.json();
    if (data.error) return alert(data.error);
    socketRef.current.emit('room:join', { roomId: data.room.id, userId: user.id });
  }

  function handleJoinRoom(id) {
    if (!user) return alert('Önce giriş yapmalısın');
    if (!id.trim()) return alert('Oda ID girin');
    socketRef.current.emit('room:join', { roomId: id.trim().toUpperCase(), userId: user.id });
  }

  const myPlayer = players.find((p) => p.id === user?.id);

  // ---------------- SCREENS ----------------
  if (screen === 'menu') {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md space-y-6">
          <div className="text-center space-y-2">
            <button
              type="button"
              onClick={() => {
                if (installPrompt) {
                  installPrompt.prompt();
                } else {
                  alert('Telefona yüklemek için tarayıcı menüsünden "Ana Ekrana Ekle" veya "Uygulamayı Yükle" seçeneğine dokun.');
                }
              }}
              className="mb-2 px-4 py-2 rounded-full bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 text-xs font-bold"
            >
              📲 Uygulamayı İndir / Yükle
            </button>
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-emerald-500/15 border border-emerald-400/30 mb-2">
              <MapPin className="w-8 h-8 text-emerald-400" />
            </div>
            <h1 className="text-4xl font-black tracking-tight bg-gradient-to-r from-emerald-400 to-cyan-400 bg-clip-text text-transparent">
              REAL TERRITORY
            </h1>
            <p className="text-slate-400 text-sm">Gerçek dünyada yürü, haritayı fethet.</p>
          </div>

          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div>
              <label className="text-xs font-semibold text-slate-400 uppercase">Oyuncu Adı</label>
              <input
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="Örn: Ahmet"
                className="mt-1 w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-400 uppercase">Bölge Rengin</label>
              <div className="grid grid-cols-4 gap-2 mt-2">
                {COLORS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => setSelectedColor(c.hex)}
                    className={`h-10 rounded-xl border-2 transition ${
                      selectedColor === c.hex ? 'border-white scale-105' : 'border-transparent opacity-70'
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
              className="w-full py-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-lg flex items-center justify-center gap-2 transition"
            >
              <Play className="w-5 h-5" /> Oyuna Başla
            </button>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => handleAuth('create')}
                className="py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-700 font-semibold flex items-center justify-center gap-2"
              >
                <PlusCircle className="w-5 h-5 text-cyan-400" /> Oda Oluştur
              </button>
              <button
                onClick={() => handleAuth('join')}
                className="py-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-700 font-semibold flex items-center justify-center gap-2"
              >
                <LogIn className="w-5 h-5 text-emerald-400" /> ID ile Katıl
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                onClick={() => handleAuth('profile')}
                className="py-3 rounded-xl bg-slate-900/60 border border-slate-800 text-slate-300 text-sm flex items-center justify-center gap-2"
              >
                <User className="w-4 h-4" /> Profil
              </button>
              <button
                onClick={() => setScreen('settings')}
                className="py-3 rounded-xl bg-slate-900/60 border border-slate-800 text-slate-300 text-sm flex items-center justify-center gap-2"
              >
                <Settings className="w-4 h-4" /> Ayarlar
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'create') {
    return (
      <div className="min-h-screen bg-slate-950 p-6 flex flex-col items-center justify-center">
        <form onSubmit={handleCreateRoom} className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => setScreen('menu')} className="p-2 rounded-xl bg-slate-800">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-xl font-bold">Oda Oluştur</h2>
          </div>

          <input
            required
            placeholder="Oda Adı (Örn: Kadıköy Meydan)"
            value={createForm.name}
            onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3"
          />
          <input
            placeholder="Özel Oda ID (Boş bırakılırsa otomatik)"
            value={createForm.customId}
            onChange={(e) => setCreateForm({ ...createForm, customId: e.target.value })}
            className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-3 uppercase"
          />
          <input
            placeholder="İddia Başlığı (Örn: En çok toprağı kazanan 500 TL kazanır)"
            value={createForm.wagerTitle}
            onChange={(e) => setCreateForm({ ...createForm, wagerTitle: e.target.value })}
            className="w-full bg-slate-950 border border-amber-500/40 rounded-xl px-4 py-3 text-amber-300"
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setCreateForm({ ...createForm, mode: 'territory', maxPlayers: 10 })}
              className={`py-3 rounded-xl border text-xs font-bold ${
                createForm.mode === 'territory'
                  ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                  : 'bg-slate-950 border-slate-700 text-slate-400'
              }`}
            >
              1. Sınırsız Toprak Alma
            </button>
            <button
              type="button"
              onClick={() => setCreateForm({ ...createForm, mode: 'vs', maxPlayers: 5 })}
              className={`py-3 rounded-xl border text-xs font-bold ${
                createForm.mode === 'vs'
                  ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                  : 'bg-slate-950 border-slate-700 text-slate-400'
              }`}
            >
              2. VS (Durma, Elenirsin!)
            </button>
          </div>
          <div className="flex gap-3">
            {createForm.mode === 'vs' ? (
              <select
                value={createForm.maxPlayers}
                onChange={(e) => setCreateForm({ ...createForm, maxPlayers: Number(e.target.value) })}
                className="w-1/2 bg-slate-950 border border-slate-700 rounded-xl px-4 py-3"
              >
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>{n} Kişilik VS</option>
                ))}
              </select>
            ) : (
              <input
                type="number"
                min={2}
                max={50}
                value={createForm.maxPlayers}
                onChange={(e) => setCreateForm({ ...createForm, maxPlayers: e.target.value })}
                className="w-1/2 bg-slate-950 border border-slate-700 rounded-xl px-4 py-3"
              />
            )}
            <button
              type="button"
              onClick={() => setCreateForm({ ...createForm, isPublic: !createForm.isPublic })}
              className="w-1/2 rounded-xl border border-slate-700 bg-slate-950 font-semibold text-sm"
            >
              {createForm.isPublic ? 'Herkese Açık' : 'Özel Oda'}
            </button>
          </div>
          <button type="submit" className="w-full py-4 rounded-xl bg-emerald-500 text-slate-950 font-bold text-lg">
            Odayı Kur ve Gir
          </button>
        </form>
      </div>
    );
  }

  if (screen === 'join') {
    return (
      <div className="min-h-screen bg-slate-950 p-6 flex flex-col items-center">
        <div className="w-full max-w-md space-y-4">
          <div className="flex items-center gap-3">
            <button onClick={() => setScreen('menu')} className="p-2 rounded-xl bg-slate-800">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-xl font-bold">Odaya Katıl</h2>
          </div>
          <div className="flex gap-2">
            <input
              value={joinId}
              onChange={(e) => setJoinId(e.target.value)}
              placeholder="Oda ID (Örn: A7X9K2)"
              className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 uppercase"
            />
            <button
              onClick={() => handleJoinRoom(joinId)}
              className="px-6 rounded-xl bg-emerald-500 text-slate-950 font-bold"
            >
              Katıl
            </button>
          </div>

          <div className="space-y-2 pt-2">
            <h3 className="text-xs font-semibold text-slate-400 uppercase">Açık Odalar</h3>
            {publicRooms.length === 0 && <p className="text-slate-500 text-sm">Henüz açık oda yok.</p>}
            {publicRooms.map((r) => (
              <div
                key={r.id}
                onClick={() => handleJoinRoom(r.id)}
                className="p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/50 cursor-pointer flex justify-between items-center"
              >
                <div>
                  <div className="font-bold">{r.name} <span className="text-xs text-slate-400">#{r.id}</span></div>
                  {r.wager_title && <div className="text-xs text-amber-400 mt-0.5">{r.wager_title}</div>}
                </div>
                <div className="text-sm text-slate-300 flex items-center gap-1">
                  <Users className="w-4 h-4" /> {r.player_count}/{r.max_players}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'profile' || screen === 'settings') {
    return (
      <div className="min-h-screen bg-slate-950 p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-3">
            <button onClick={() => setScreen('menu')} className="p-2 rounded-xl bg-slate-800">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h2 className="text-xl font-bold">{screen === 'profile' ? 'Profil' : 'Ayarlar'}</h2>
          </div>
          {screen === 'profile' ? (
            <div className="space-y-2">
              <div className="text-slate-400 text-sm">Oyuncu: <span className="text-white font-bold">{user?.username}</span></div>
              <div className="flex items-center gap-2 text-slate-400 text-sm">
                Renk: <span className="w-5 h-5 rounded-full inline-block" style={{ backgroundColor: user?.color }} />
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2"><Volume2 className="w-5 h-5 text-emerald-400" /> Saldırı Sesli Alarmı</span>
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
      <div ref={mapContainerRef} className={`h-full w-full z-0 ${room?.mode === 'vs' ? 'hidden' : ''}`} />

      {/* Top HUD */}
      <div className="absolute top-3 left-3 right-3 z-10 flex flex-col gap-2 pointer-events-none">
        <div className="flex items-center justify-between gap-2 pointer-events-auto">
          <div
            className={`backdrop-blur border rounded-2xl px-4 py-2.5 flex items-center gap-3 transition-all duration-150 ${
              stepFlash
                ? 'bg-white/35 border-white ring-4 ring-white shadow-[0_0_30px_rgba(255,255,255,0.95)]'
                : captureFlash
                ? 'bg-emerald-500/30 border-emerald-300 ring-2 ring-emerald-400'
                : 'bg-slate-900/90 border-slate-700/80'
            }`}
          >
            <span className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: user?.color }} />
            <div>
              <div className="text-[11px] text-slate-300">Oda #{room?.id} • {room?.name} {room?.mode === 'vs' ? '• VS' : ''}</div>
              <div className="flex items-baseline gap-3">
                <span className="text-2xl font-black text-white tracking-tight">
                  {sensorSupported ? `${(myPlayer?.steps || 0).toLocaleString('tr-TR')} ADIM` : 'Sensör Yok'}
                </span>
                <span className="text-sm font-bold text-cyan-300">
                  {myPlayer?.meters >= 1000
                    ? `${(myPlayer.meters / 1000).toFixed(2)} KM`
                    : `${myPlayer?.meters || 0} M`}
                </span>
                <span className="text-sm font-bold text-emerald-300">{myPlayer?.area_m2 || 0} M²</span>
              </div>
              <div className="text-[10px] text-emerald-400 font-semibold">
                {sensorSupported
                  ? `Bugün: ${(myPlayer?.user_today_steps || 0).toLocaleString('tr-TR')} • Toplam: ${(myPlayer?.user_total_steps || 0).toLocaleString('tr-TR')} adım`
                  : 'Cihaz ivmeölçer/jiroskop desteklemiyor — tahmini adım üretilmiyor'}
              </div>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => {
                if (myPosRef.current && mapRef.current) {
                  mapRef.current.setView(myPosRef.current, 18);
                }
              }}
              className="p-3 rounded-2xl bg-slate-900/90 border border-slate-700 text-emerald-400"
              title="Konumuma Odaklan"
            >
              <Crosshair className="w-5 h-5" />
            </button>
            <button
              onClick={() => setShowLeaderboard(!showLeaderboard)}
              className="p-3 rounded-2xl bg-slate-900/90 border border-slate-700 text-amber-400"
              title="Liderlik Tablosu"
            >
              <Trophy className="w-5 h-5" />
            </button>
          </div>
        </div>

        {room?.wager_title && (
          <div className="self-center bg-amber-500/20 border border-amber-400/40 backdrop-blur px-4 py-1.5 rounded-full text-xs font-bold text-amber-300">
            🏆 {room.wager_title}
          </div>
        )}

        {alarm && (
          <div className="bg-red-600/95 border border-red-300 rounded-2xl p-3 flex items-center gap-3 animate-pulse pointer-events-auto">
            <ShieldAlert className="w-6 h-6 text-white shrink-0" />
            <div className="text-sm font-bold text-white">{alarm.message}</div>
          </div>
        )}
      </div>

      {/* VS Split-Screen Player Cards (4 bitişik orta boy kare, büyük adım sayısı) */}
      {room?.mode === 'vs' && room?.status === 'active' && (
        <div
          className={`absolute inset-x-3 top-24 mx-auto max-w-lg z-10 grid gap-2 pointer-events-none ${
            players.length <= 1 ? 'grid-cols-1' : 'grid-cols-2'
          }`}
        >
          {players.map((p) => {
            const idleSec = p.idle_sec ?? 0;
            const statusText = p.eliminated ? 'ELENDİ' : idleSec >= 4 ? 'DURUYOR!' : 'YÜRÜYOR';
            const statusColor = p.eliminated
              ? 'bg-red-500/20 text-red-400 border-red-500/40'
              : idleSec >= 4
              ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
              : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
            const isMe = p.id === user?.id;
            const flashMe = isMe && stepFlash;
            return (
              <div
                key={p.id}
                className={`backdrop-blur border rounded-2xl p-3 flex flex-col justify-between aspect-square transition-all duration-150 ${
                  flashMe
                    ? 'bg-white/40 border-white ring-4 ring-white shadow-[0_0_38px_rgba(255,255,255,0.95)] scale-[1.02]'
                    : 'bg-slate-900/90 border-slate-700/80'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                    <span className="font-bold text-xs truncate">{p.username}</span>
                  </div>
                  <span className={`text-[9px] font-black px-1.5 py-0.5 rounded-full border shrink-0 ${statusColor}`}>
                    {statusText}
                  </span>
                </div>
                <div className="text-center my-1">
                  <div className="text-[10px] text-slate-300 uppercase font-semibold">Adım</div>
                  <div className="text-5xl font-black text-white leading-none tracking-tight">
                    {isMe && !sensorSupported ? '—' : (p.steps || 0)}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1 text-center">
                  <div className="bg-slate-950/70 rounded-lg p-1">
                    <div className="text-[9px] text-slate-400">Metre</div>
                    <div className="font-bold text-xs text-cyan-400">{p.meters || 0}m</div>
                  </div>
                  <div className="bg-slate-950/70 rounded-lg p-1">
                    <div className="text-[9px] text-slate-400">Durma</div>
                    <div className="font-bold text-xs text-amber-400">{idleSec}sn</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Waiting / Start Controls */}
      {room?.status === 'waiting' && (
        <div className="absolute bottom-20 left-4 right-4 z-10 flex justify-center gap-3">
          <button
            onClick={() => socketRef.current.emit('room:ready', { roomId: room.id, userId: user.id, ready: !myPlayer?.ready })}
            className="px-6 py-3.5 rounded-2xl bg-slate-900 border border-emerald-400 text-emerald-400 font-bold flex items-center gap-2"
          >
            <CheckCircle2 className="w-5 h-5" /> {myPlayer?.ready ? 'Hazırım' : 'Hazır Ol'}
          </button>
          {room.host_id === user?.id && (
            <button
              onClick={() => socketRef.current.emit('game:start', { roomId: room.id, userId: user.id })}
              className="px-6 py-3.5 rounded-2xl bg-emerald-500 text-slate-950 font-black flex items-center gap-2"
            >
              <Play className="w-5 h-5" /> Oyunu Başlat
            </button>
          )}
        </div>
      )}

      {/* Bottom GPS & Anti-Cheat Status */}
      <div className="absolute bottom-4 left-4 right-4 z-10 flex justify-between items-center gap-2 pointer-events-none">
        <div
          className={`px-3.5 py-2 rounded-full text-xs font-semibold backdrop-blur border ${
            gpsStatus.ok
              ? 'bg-emerald-950/80 border-emerald-500/40 text-emerald-300'
              : 'bg-red-950/80 border-red-500/40 text-red-300'
          }`}
        >
          {gpsStatus.text}
        </div>
        {!sensorSupported && (
          <div className="px-3 py-2 rounded-full text-xs font-semibold backdrop-blur border bg-amber-950/85 border-amber-500/40 text-amber-300">
            İvmeölçer/Jiroskop algılanmadı (Sadece GPS)
          </div>
        )}
      </div>

      {/* Countdown Overlay */}
      {countdown !== null && (
        <div className="absolute inset-0 z-30 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center">
          <div className="text-7xl font-black text-emerald-400 animate-bounce">{countdown}</div>
        </div>
      )}

      {/* Leaderboard Drawer */}
      {showLeaderboard && (
        <div className="absolute top-24 right-3 w-72 z-20 bg-slate-900/95 backdrop-blur border border-slate-700 rounded-2xl p-4 space-y-2">
          <div className="font-bold text-sm flex items-center gap-2 text-amber-400">
            <Trophy className="w-4 h-4" /> Liderlik Tablosu
          </div>
          {players.map((p, idx) => (
            <div key={p.id} className="flex items-center justify-between text-sm py-1.5 border-b border-slate-800 last:border-0">
              <div className="flex items-center gap-2">
                <span className="text-slate-400 font-bold w-4">{idx + 1}.</span>
                <span className="w-3 h-3 rounded-full" style={{ backgroundColor: p.color }} />
                <span className="font-semibold">{p.username}</span>
                {!p.online && <span className="text-[10px] text-slate-500">(Çevrimdışı)</span>}
              </div>
              <span className="font-bold text-emerald-400">{p.area_m2} m²</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
