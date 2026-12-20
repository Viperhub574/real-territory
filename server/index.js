import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import { Server } from 'socket.io';
import { v4 as uuidv4 } from 'uuid';
import db from './db.js';
import { CELL_AREA_M2, detectLoopClosure, haversineMeters, polygonAreaM2, toCell, validateMovement } from './anticheat.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../client/dist')));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

// In-memory active socket mapping: userId -> Set<socketId>
const userSockets = new Map();
// In-memory last movement state: `${roomId}:${userId}` -> { lat, lng, timestamp }
const moveStates = new Map();
// In-memory 1v1 Territory Duels
const activeDuels = new Map(); // duelId -> duel
const cellLocks = new Map(); // `${roomId}:${cellId}` -> duelId
const playerInDuel = new Map(); // `${roomId}:${userId}` -> duelId

function emitToUser(userId, event, payload) {
  const sids = userSockets.get(userId);
  if (!sids) return;
  for (const sid of sids) {
    io.to(sid).emit(event, payload);
  }
}

function finishDuel(duelId, reason = 'TIMEOUT', abandonerId = null) {
  const duel = activeDuels.get(duelId);
  if (!duel || duel.finished) return;
  duel.finished = true;
  if (duel.timer) clearInterval(duel.timer);
  if (duel.countdownTimer) clearInterval(duel.countdownTimer);

  const cellKey = `${duel.roomId}:${duel.cellId}`;
  cellLocks.delete(cellKey);
  playerInDuel.delete(`${duel.roomId}:${duel.attacker.id}`);
  playerInDuel.delete(`${duel.roomId}:${duel.defender.id}`);
  activeDuels.delete(duelId);

  const now = Date.now();
  const atkM = Number(duel.attacker.meters.toFixed(1));
  const defM = Number(duel.defender.meters.toFixed(1));

  let attackerWins = false;
  let outcome = 'DEFENDED';

  if (reason === 'INVALID_GPS') {
    outcome = 'INVALID_GPS';
  } else if (reason === 'ABANDONED' && abandonerId) {
    attackerWins = abandonerId === duel.defender.id;
    outcome = attackerWins ? 'CAPTURED' : 'DEFENDED';
  } else {
    // Tie goes to defender
    attackerWins = atkM > defM;
    outcome = attackerWins ? 'CAPTURED' : 'DEFENDED';
  }

  const winner = outcome === 'INVALID_GPS' ? null : attackerWins ? duel.attacker : duel.defender;

  if (attackerWins && outcome === 'CAPTURED') {
    db.prepare(
      `INSERT INTO territories (room_id, cell_id, lat_idx, lng_idx, owner_id, captured_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(room_id, cell_id) DO UPDATE SET owner_id = excluded.owner_id, captured_at = excluded.captured_at`
    ).run(duel.roomId, duel.cellId, duel.latIdx, duel.lngIdx, duel.attacker.id, now);

    io.to(duel.roomId).emit('territory:captured', {
      cell_id: duel.cellId,
      lat_idx: duel.latIdx,
      lng_idx: duel.lngIdx,
      owner_id: duel.attacker.id,
      owner_name: duel.attacker.username,
      owner_color: duel.attacker.color,
      captured_at: now,
      stolen_from: duel.defender.id,
    });

    const lossMsg = `ALARM! ${duel.attacker.username} 1v1 savaşında toprağınızı ele geçirdi (${atkM}m - ${defM}m)!`;
    const notifId = uuidv4();
    db.prepare(
      `INSERT INTO notifications (id, user_id, room_id, type, message, attacker_name, read, created_at)
       VALUES (?, ?, ?, 'TERRITORY_LOST_DUEL', ?, ?, 0, ?)`
    ).run(notifId, duel.defender.id, duel.roomId, lossMsg, duel.attacker.username, now);

    emitToUser(duel.defender.id, 'territory:under_attack', {
      id: notifId,
      roomId: duel.roomId,
      attackerName: duel.attacker.username,
      message: lossMsg,
      timestamp: now,
    });
  }

  db.prepare(
    `INSERT INTO duel_history (id, room_id, cell_id, attacker_id, defender_id, attacker_meters, defender_meters, winner_id, outcome, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    duel.id,
    duel.roomId,
    duel.cellId,
    duel.attacker.id,
    duel.defender.id,
    atkM,
    defM,
    winner?.id || null,
    outcome,
    now
  );

  const resultPayload = {
    duelId: duel.id,
    roomId: duel.roomId,
    cellId: duel.cellId,
    outcome,
    reason,
    winnerId: winner?.id || null,
    winnerName: winner?.username || null,
    winnerRole: winner ? (winner.id === duel.attacker.id ? 'attacker' : 'defender') : null,
    attacker: { ...duel.attacker, meters: atkM },
    defender: { ...duel.defender, meters: defM },
  };

  emitToUser(duel.attacker.id, 'duel:finished', resultPayload);
  emitToUser(duel.defender.id, 'duel:finished', resultPayload);
  io.to(duel.roomId).emit('leaderboard:update', { players: getRoomLeaderboard(duel.roomId) });
}

function start1v1Duel(roomId, cellId, latIdx, lngIdx, attacker, defender) {
  const cellKey = `${roomId}:${cellId}`;
  const atkKey = `${roomId}:${attacker.id}`;
  const defKey = `${roomId}:${defender.id}`;

  if (cellLocks.has(cellKey) || playerInDuel.has(atkKey) || playerInDuel.has(defKey)) {
    return false;
  }

  const duelId = uuidv4();
  const duel = {
    id: duelId,
    roomId,
    cellId,
    latIdx,
    lngIdx,
    status: 'countdown',
    countdown: 3,
    attacker: { id: attacker.id, username: attacker.username, color: attacker.color, meters: 0, lowGpsCount: 0 },
    defender: { id: defender.id, username: defender.username, color: defender.color, meters: 0, lowGpsCount: 0 },
    startedAt: null,
    endsAt: null,
    finished: false,
    timer: null,
    countdownTimer: null,
  };

  activeDuels.set(duelId, duel);
  cellLocks.set(cellKey, duelId);
  playerInDuel.set(atkKey, duelId);
  playerInDuel.set(defKey, duelId);

  const startPayload = {
    duelId,
    roomId,
    cellId,
    countdown: 3,
    attacker: duel.attacker,
    defender: duel.defender,
  };
  emitToUser(attacker.id, 'duel:started', startPayload);
  emitToUser(defender.id, 'duel:started', startPayload);

  let cd = 3;
  duel.countdownTimer = setInterval(() => {
    if (duel.finished) return clearInterval(duel.countdownTimer);
    cd -= 1;
    if (cd > 0) {
      duel.countdown = cd;
      emitToUser(attacker.id, 'duel:countdown', { duelId, countdown: cd });
      emitToUser(defender.id, 'duel:countdown', { duelId, countdown: cd });
    } else if (cd === 0) {
      clearInterval(duel.countdownTimer);
      duel.status = 'racing';
      duel.startedAt = Date.now();
      duel.endsAt = duel.startedAt + 10000;

      emitToUser(attacker.id, 'duel:countdown', { duelId, countdown: 'SAVAŞ BAŞLADI!' });
      emitToUser(defender.id, 'duel:countdown', { duelId, countdown: 'SAVAŞ BAŞLADI!' });

      duel.timer = setInterval(() => {
        if (duel.finished) return clearInterval(duel.timer);
        const remainingMs = Math.max(0, duel.endsAt - Date.now());
        const remainingSec = Math.ceil(remainingMs / 1000);
        const atkM = Number(duel.attacker.meters.toFixed(1));
        const defM = Number(duel.defender.meters.toFixed(1));
        const leader = atkM > defM ? 'attacker' : defM > atkM ? 'defender' : 'tie';

        emitToUser(attacker.id, 'duel:tick', { duelId, remainingSec, attackerMeters: atkM, defenderMeters: defM, leader });
        emitToUser(defender.id, 'duel:tick', { duelId, remainingSec, attackerMeters: atkM, defenderMeters: defM, leader });

        if (remainingMs <= 0) {
          finishDuel(duelId, 'TIMEOUT');
        }
      }, 400);
    }
  }, 1000);

  return true;
}

const PALETTE = ['#00F5D4', '#FF3366', '#FFD166', '#9B5DE5', '#3A86FF', '#FB5607', '#06D6A0', '#F15BB5'];

function getRoomLeaderboard(roomId) {
  const rows = db
    .prepare(
      `SELECT u.id, u.username, u.color, u.total_steps, u.today_steps, u.total_meters,
              rp.online, rp.ready, rp.eliminated, rp.spectator, rp.steps, rp.meters,
              rp.last_lat, rp.last_lng, rp.last_move_at,
              (SELECT COUNT(*) FROM territories t WHERE t.room_id = rp.room_id AND t.owner_id = u.id) AS cell_count,
              (SELECT COALESCE(SUM(area_m2), 0) FROM room_polygons p WHERE p.room_id = rp.room_id AND p.owner_id = u.id) AS poly_area
       FROM room_players rp
       JOIN users u ON u.id = rp.user_id
       WHERE rp.room_id = ?
       ORDER BY rp.spectator ASC, rp.eliminated ASC, (poly_area + rp.meters) DESC, rp.steps DESC, u.username ASC`
    )
    .all(roomId);

  const now = Date.now();
  return rows.map((r) => {
    const totalMeters = Math.round(r.meters || 0);
    const totalSteps = r.steps || 0;
    const idleSec = r.last_move_at ? Math.max(0, Math.floor((now - r.last_move_at) / 1000)) : 0;
    const areaM2 = Math.round((r.poly_area || 0) + totalMeters);
    return {
      ...r,
      area_m2: areaM2,
      meters: totalMeters,
      steps: totalSteps,
      user_total_steps: r.total_steps || 0,
      user_today_steps: r.today_steps || 0,
      user_total_meters: Math.round(r.total_meters || 0),
      idle_sec: idleSec,
    };
  });
}

function getRoomPolygons(roomId) {
  return db
    .prepare(
      `SELECT p.id, p.owner_id, p.coords_json, p.area_m2, p.captured_at, u.username AS owner_name, u.color AS owner_color
       FROM room_polygons p
       JOIN users u ON u.id = p.owner_id
       WHERE p.room_id = ?`
    )
    .all(roomId)
    .map((p) => ({ ...p, coords: JSON.parse(p.coords_json) }));
}

function getRoomTrails(roomId) {
  return db
    .prepare(
      `SELECT pt.user_id, pt.coords_json, u.username, u.color
       FROM player_trails pt
       JOIN users u ON u.id = pt.user_id
       WHERE pt.room_id = ?`
    )
    .all(roomId)
    .map((t) => ({ ...t, coords: JSON.parse(t.coords_json) }));
}

function getRoomTerritories(roomId) {
  return db
    .prepare(
      `SELECT t.cell_id, t.lat_idx, t.lng_idx, t.owner_id, t.captured_at, u.username AS owner_name, u.color AS owner_color
       FROM territories t
       JOIN users u ON u.id = t.owner_id
       WHERE t.room_id = ?`
    )
    .all(roomId);
}

// REST: Auth / Profile
app.post('/api/auth', (req, res) => {
  const { username, color } = req.body;
  if (!username || !username.trim()) {
    return res.status(400).json({ error: 'Kullanıcı adı gerekli' });
  }
  const cleanName = username.trim().slice(0, 20);
  const existing = db.prepare('SELECT * FROM users WHERE username = ?').get(cleanName);
  if (existing) {
    if (color) {
      db.prepare('UPDATE users SET color = ? WHERE id = ?').run(color, existing.id);
      existing.color = color;
    }
    return res.json({ user: existing });
  }
  const user = {
    id: uuidv4(),
    username: cleanName,
    color: color || '#00F5D4',
    total_area_m2: 0,
    created_at: Date.now(),
  };
  db.prepare('INSERT INTO users (id, username, color, total_area_m2, created_at) VALUES (?, ?, ?, ?, ?)').run(
    user.id,
    user.username,
    user.color,
    user.total_area_m2,
    user.created_at
  );
  res.json({ user });
});

// REST: List public rooms
app.get('/api/rooms', (req, res) => {
  const rooms = db
    .prepare(
      `SELECT r.*, u.username AS host_name,
              (SELECT COUNT(*) FROM room_players rp WHERE rp.room_id = r.id) AS player_count
       FROM rooms r
       JOIN users u ON u.id = r.host_id
       WHERE r.is_public = 1
       ORDER BY r.created_at DESC
       LIMIT 30`
    )
    .all();
  res.json({ rooms });
});

// REST: Create room
app.post('/api/rooms', (req, res) => {
  const { customId, name, title, wagerTitle, mode, maxPlayers, isPublic, hostId } = req.body;
  if (!name || !hostId) {
    return res.status(400).json({ error: 'Oda adı ve kurucu bilgisi gerekli' });
  }
  const roomId = (customId && customId.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '')) ||
    Math.random().toString(36).substring(2, 8).toUpperCase();

  const exists = db.prepare('SELECT id FROM rooms WHERE id = ?').get(roomId);
  if (exists) {
    return res.status(409).json({ error: 'Bu Oda ID zaten kullanılıyor' });
  }

  const roomMode = mode === 'vs' ? 'vs' : 'territory';
  const room = {
    id: roomId,
    name: name.trim().slice(0, 40),
    title: (title || name).trim().slice(0, 60),
    wager_title: (wagerTitle || '').trim().slice(0, 100),
    mode: roomMode,
    max_players: roomMode === 'vs' ? Math.min(5, Math.max(1, Number(maxPlayers) || 5)) : Math.min(50, Math.max(2, Number(maxPlayers) || 10)),
    is_public: isPublic === false ? 0 : 1,
    host_id: hostId,
    status: 'waiting',
    created_at: Date.now(),
  };

  db.prepare(
    `INSERT INTO rooms (id, name, title, wager_title, mode, max_players, is_public, host_id, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    room.id,
    room.name,
    room.title,
    room.wager_title,
    room.mode,
    room.max_players,
    room.is_public,
    room.host_id,
    room.status,
    room.created_at
  );

  db.prepare('INSERT OR IGNORE INTO room_players (room_id, user_id, ready, online) VALUES (?, ?, 1, 1)').run(
    room.id,
    hostId
  );

  // Notify all clients so the new room appears instantly in public room lists
  if (room.is_public) {
    io.emit('rooms:updated');
  }

  res.json({ room });
});

// REST: Get room details
app.get('/api/rooms/:id', (req, res) => {
  const roomId = req.params.id.toUpperCase();
  const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId);
  if (!room) return res.status(404).json({ error: 'Oda bulunamadı' });
  const players = getRoomLeaderboard(roomId);
  const territories = getRoomTerritories(roomId);
  res.json({ room, players, territories });
});

// REST: Unread notifications for user
app.get('/api/notifications/:userId', (req, res) => {
  const list = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? AND read = 0 ORDER BY created_at DESC LIMIT 20')
    .all(req.params.userId);
  res.json({ notifications: list });
});

app.get('/api/duels/:roomId', (req, res) => {
  const duels = db
    .prepare(
      `SELECT d.*, ua.username AS attacker_name, ud.username AS defender_name
       FROM duel_history d
       JOIN users ua ON ua.id = d.attacker_id
       JOIN users ud ON ud.id = d.defender_id
       WHERE d.room_id = ?
       ORDER BY d.created_at DESC
       LIMIT 20`
    )
    .all(req.params.roomId.toUpperCase());
  res.json({ duels });
});

app.post('/api/notifications/:userId/read', (req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.params.userId);
  res.json({ ok: true });
});

// Socket.IO Real-time Engine
const lfRooms = new Map();
const naRooms = new Map();
const wcRooms = new Map();

io.on('connection', (socket) => {
  let currentUserId = null;
  let currentRoomId = null;

  socket.on('lf:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(4, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      startedAt: null,
      winnerIndex: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          index: 0,
          holding: false,
          eliminated: false,
          reason: '',
          holdMs: 0,
        },
      ],
    };
    lfRooms.set(id, room);
    socket.join(`lf:${id}`);
    io.to(`lf:${id}`).emit('lf:state', room);
  });

  socket.on('lf:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = lfRooms.get(id);
    if (!room) return socket.emit('lf:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('lf:error', 'Oyun çoktan başladı!');
    if (room.players.length >= (room.maxPlayers || 4)) return socket.emit('lf:error', `Oda dolu (max ${room.maxPlayers || 4} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`lf:${id}`);
      return io.to(`lf:${id}`).emit('lf:state', room);
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      index: room.players.length,
      holding: false,
      eliminated: false,
      reason: '',
      holdMs: 0,
    });
    socket.join(`lf:${id}`);
    io.to(`lf:${id}`).emit('lf:state', room);
  });

  socket.on('lf:kick', ({ roomId, targetSocketId }) => {
    const room = lfRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (targetSocketId === socket.id) return;
    room.players = room.players
      .filter((p) => p.socketId !== targetSocketId)
      .map((p, idx) => ({ ...p, index: idx }));
    io.to(targetSocketId).emit('lf:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`lf:${room.id}`).emit('lf:state', room);
  });

  // -------- NUMBER AVERAGE (0-100 2/3) MODE --------
  socket.on('na:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby', // lobby | picking | finished
      average: null,
      target: null,
      winnerNames: [],
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          picked: false,
          number: null,
        },
      ],
    };
    naRooms.set(id, room);
    socket.join(`na:${id}`);
    io.to(`na:${id}`).emit('na:state', room);
  });

  socket.on('na:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = naRooms.get(id);
    if (!room) return socket.emit('na:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('na:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('na:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`na:${id}`);
      return io.to(`na:${id}`).emit('na:state', room);
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      picked: false,
      number: null,
    });
    socket.join(`na:${id}`);
    io.to(`na:${id}`).emit('na:state', room);
  });

  socket.on('na:kick', ({ roomId, targetSocketId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('na:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:start', ({ roomId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'picking';
    room.average = null;
    room.target = null;
    room.winnerNames = [];
    room.players = room.players.map((p) => ({ ...p, picked: false, number: null }));
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:pick', ({ roomId, number }) => {
    const room = naRooms.get(roomId);
    if (!room || room.status !== 'picking') return;
    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player || player.picked) return;
    const val = Math.min(100, Math.max(0, Number(number)));
    if (Number.isNaN(val)) return;
    player.picked = true;
    player.number = val;

    if (room.players.every((p) => p.picked)) {
      const sum = room.players.reduce((acc, p) => acc + p.number, 0);
      const avg = sum / room.players.length;
      const target = avg * (2 / 3);
      room.average = avg;
      room.target = target;

      let minDiff = Infinity;
      room.players.forEach((p) => {
        const diff = Math.abs(p.number - target);
        if (diff < minDiff) minDiff = diff;
      });
      room.winnerNames = room.players
        .filter((p) => Math.abs(p.number - target) <= minDiff + 0.0001)
        .map((p) => p.name);
      room.status = 'finished';
    }
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:reset', ({ roomId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'lobby';
    room.average = null;
    room.target = null;
    room.winnerNames = [];
    room.players = room.players.map((p) => ({ ...p, picked: false, number: null }));
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('lf:start', ({ roomId }) => {
    const room = lfRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.startedAt = Date.now();
    room.winnerIndex = null;
    room.players = room.players.map((p) => ({
      ...p,
      holding: false,
      eliminated: false,
      reason: '',
      holdMs: 0,
    }));
    io.to(`lf:${room.id}`).emit('lf:state', room);
  });

  // -------- NUMBER AVERAGE (0-100 2/3) MODE --------
  socket.on('na:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby', // lobby | picking | finished
      average: null,
      target: null,
      winnerNames: [],
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          picked: false,
          number: null,
        },
      ],
    };
    naRooms.set(id, room);
    socket.join(`na:${id}`);
    io.to(`na:${id}`).emit('na:state', room);
  });

  socket.on('na:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = naRooms.get(id);
    if (!room) return socket.emit('na:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('na:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('na:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`na:${id}`);
      return io.to(`na:${id}`).emit('na:state', room);
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      picked: false,
      number: null,
    });
    socket.join(`na:${id}`);
    io.to(`na:${id}`).emit('na:state', room);
  });

  socket.on('na:kick', ({ roomId, targetSocketId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('na:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:start', ({ roomId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'picking';
    room.average = null;
    room.target = null;
    room.winnerNames = [];
    room.players = room.players.map((p) => ({ ...p, picked: false, number: null }));
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:pick', ({ roomId, number }) => {
    const room = naRooms.get(roomId);
    if (!room || room.status !== 'picking') return;
    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player || player.picked) return;
    const val = Math.min(100, Math.max(0, Number(number)));
    if (Number.isNaN(val)) return;
    player.picked = true;
    player.number = val;

    if (room.players.every((p) => p.picked)) {
      const sum = room.players.reduce((acc, p) => acc + p.number, 0);
      const avg = sum / room.players.length;
      const target = avg * (2 / 3);
      room.average = avg;
      room.target = target;

      let minDiff = Infinity;
      room.players.forEach((p) => {
        const diff = Math.abs(p.number - target);
        if (diff < minDiff) minDiff = diff;
      });
      room.winnerNames = room.players
        .filter((p) => Math.abs(p.number - target) <= minDiff + 0.0001)
        .map((p) => p.name);
      room.status = 'finished';
    }
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:reset', ({ roomId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'lobby';
    room.average = null;
    room.target = null;
    room.winnerNames = [];
    room.players = room.players.map((p) => ({ ...p, picked: false, number: null }));
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('lf:hold', ({ roomId, holding }) => {
    const room = lfRooms.get(roomId);
    if (!room) return;
    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player || player.eliminated) return;
    player.holding = !!holding;
    io.to(`lf:${room.id}`).emit('lf:state', room);
  });

  // -------- NUMBER AVERAGE (0-100 2/3) MODE --------
  socket.on('na:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby', // lobby | picking | finished
      average: null,
      target: null,
      winnerNames: [],
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          picked: false,
          number: null,
        },
      ],
    };
    naRooms.set(id, room);
    socket.join(`na:${id}`);
    io.to(`na:${id}`).emit('na:state', room);
  });

  socket.on('na:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = naRooms.get(id);
    if (!room) return socket.emit('na:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('na:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('na:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`na:${id}`);
      return io.to(`na:${id}`).emit('na:state', room);
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      picked: false,
      number: null,
    });
    socket.join(`na:${id}`);
    io.to(`na:${id}`).emit('na:state', room);
  });

  socket.on('na:kick', ({ roomId, targetSocketId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('na:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:start', ({ roomId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'picking';
    room.average = null;
    room.target = null;
    room.winnerNames = [];
    room.players = room.players.map((p) => ({ ...p, picked: false, number: null }));
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:pick', ({ roomId, number }) => {
    const room = naRooms.get(roomId);
    if (!room || room.status !== 'picking') return;
    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player || player.picked) return;
    const val = Math.min(100, Math.max(0, Number(number)));
    if (Number.isNaN(val)) return;
    player.picked = true;
    player.number = val;

    if (room.players.every((p) => p.picked)) {
      const sum = room.players.reduce((acc, p) => acc + p.number, 0);
      const avg = sum / room.players.length;
      const target = avg * (2 / 3);
      room.average = avg;
      room.target = target;

      let minDiff = Infinity;
      room.players.forEach((p) => {
        const diff = Math.abs(p.number - target);
        if (diff < minDiff) minDiff = diff;
      });
      room.winnerNames = room.players
        .filter((p) => Math.abs(p.number - target) <= minDiff + 0.0001)
        .map((p) => p.name);
      room.status = 'finished';
    }
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:reset', ({ roomId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'lobby';
    room.average = null;
    room.target = null;
    room.winnerNames = [];
    room.players = room.players.map((p) => ({ ...p, picked: false, number: null }));
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('lf:eliminate', ({ roomId, reason }) => {
    const room = lfRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player || player.eliminated) return;
    player.holding = false;
    player.eliminated = true;
    player.reason = reason || 'Parmağını çekti!';
    player.holdMs = room.startedAt ? Date.now() - room.startedAt : 0;

    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length === 1) {
      alive[0].holdMs = room.startedAt ? Date.now() - room.startedAt : 0;
      room.winnerIndex = alive[0].index;
      room.status = 'finished';
    } else if (alive.length === 0) {
      let best = room.players[0];
      room.players.forEach((p) => {
        if (p.holdMs > best.holdMs) best = p;
      });
      room.winnerIndex = best.index;
      room.status = 'finished';
    }
    io.to(`lf:${room.id}`).emit('lf:state', room);
  });

  // -------- NUMBER AVERAGE (0-100 2/3) MODE --------
  socket.on('na:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby', // lobby | picking | finished
      average: null,
      target: null,
      winnerNames: [],
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          picked: false,
          number: null,
        },
      ],
    };
    naRooms.set(id, room);
    socket.join(`na:${id}`);
    io.to(`na:${id}`).emit('na:state', room);
  });

  socket.on('na:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = naRooms.get(id);
    if (!room) return socket.emit('na:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('na:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('na:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`na:${id}`);
      return io.to(`na:${id}`).emit('na:state', room);
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      picked: false,
      number: null,
    });
    socket.join(`na:${id}`);
    io.to(`na:${id}`).emit('na:state', room);
  });

  socket.on('na:kick', ({ roomId, targetSocketId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('na:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:start', ({ roomId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'picking';
    room.average = null;
    room.target = null;
    room.winnerNames = [];
    room.players = room.players.map((p) => ({ ...p, picked: false, number: null }));
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:pick', ({ roomId, number }) => {
    const room = naRooms.get(roomId);
    if (!room || room.status !== 'picking') return;
    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player || player.picked) return;
    const val = Math.min(100, Math.max(0, Number(number)));
    if (Number.isNaN(val)) return;
    player.picked = true;
    player.number = val;

    if (room.players.every((p) => p.picked)) {
      const sum = room.players.reduce((acc, p) => acc + p.number, 0);
      const avg = sum / room.players.length;
      const target = avg * (2 / 3);
      room.average = avg;
      room.target = target;

      let minDiff = Infinity;
      room.players.forEach((p) => {
        const diff = Math.abs(p.number - target);
        if (diff < minDiff) minDiff = diff;
      });
      room.winnerNames = room.players
        .filter((p) => Math.abs(p.number - target) <= minDiff + 0.0001)
        .map((p) => p.name);
      room.status = 'finished';
    }
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:reset', ({ roomId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'lobby';
    room.average = null;
    room.target = null;
    room.winnerNames = [];
    room.players = room.players.map((p) => ({ ...p, picked: false, number: null }));
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('lf:reset', ({ roomId }) => {
    const room = lfRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'lobby';
    room.startedAt = null;
    room.winnerIndex = null;
    room.players = room.players.map((p) => ({
      ...p,
      holding: false,
      eliminated: false,
      reason: '',
      holdMs: 0,
    }));
    io.to(`lf:${room.id}`).emit('lf:state', room);
  });

  // -------- NUMBER AVERAGE (0-100 2/3) MODE --------
  socket.on('na:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby', // lobby | picking | finished
      average: null,
      target: null,
      winnerNames: [],
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          picked: false,
          number: null,
        },
      ],
    };
    naRooms.set(id, room);
    socket.join(`na:${id}`);
    io.to(`na:${id}`).emit('na:state', room);
  });

  socket.on('na:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = naRooms.get(id);
    if (!room) return socket.emit('na:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('na:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('na:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`na:${id}`);
      return io.to(`na:${id}`).emit('na:state', room);
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      picked: false,
      number: null,
    });
    socket.join(`na:${id}`);
    io.to(`na:${id}`).emit('na:state', room);
  });

  socket.on('na:kick', ({ roomId, targetSocketId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('na:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:start', ({ roomId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'picking';
    room.average = null;
    room.target = null;
    room.winnerNames = [];
    room.players = room.players.map((p) => ({ ...p, picked: false, number: null }));
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:pick', ({ roomId, number }) => {
    const room = naRooms.get(roomId);
    if (!room || room.status !== 'picking') return;
    const player = room.players.find((p) => p.socketId === socket.id);
    if (!player || player.picked) return;
    const val = Math.min(100, Math.max(0, Number(number)));
    if (Number.isNaN(val)) return;
    player.picked = true;
    player.number = val;

    if (room.players.every((p) => p.picked)) {
      const sum = room.players.reduce((acc, p) => acc + p.number, 0);
      const avg = sum / room.players.length;
      const target = avg * (2 / 3);
      room.average = avg;
      room.target = target;

      let minDiff = Infinity;
      room.players.forEach((p) => {
        const diff = Math.abs(p.number - target);
        if (diff < minDiff) minDiff = diff;
      });
      room.winnerNames = room.players
        .filter((p) => Math.abs(p.number - target) <= minDiff + 0.0001)
        .map((p) => p.name);
      room.status = 'finished';
    }
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('na:reset', ({ roomId }) => {
    const room = naRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'lobby';
    room.average = null;
    room.target = null;
    room.winnerNames = [];
    room.players = room.players.map((p) => ({ ...p, picked: false, number: null }));
    io.to(`na:${room.id}`).emit('na:state', room);
  });

  // -------- WORD CHAIN (KELİME ZİNCİRİ) MODE --------
  const advanceWcTurn = (room) => {
    const alive = room.players.filter((p) => !p.eliminated);
    if (alive.length <= 1) {
      room.status = 'finished';
      room.winnerName = alive[0]?.name || null;
      if (room.timer) clearInterval(room.timer);
      room.timer = null;
      return;
    }
    let next = (room.currentTurnIndex + 1) % room.players.length;
    while (room.players[next].eliminated) {
      next = (next + 1) % room.players.length;
    }
    room.currentTurnIndex = next;
    room.turnDeadline = Date.now() + 10000;
  };

  socket.on('wc:create', ({ name, roomName, maxPlayers, isPublic, bet }) => {
    const id = Math.random().toString(36).substring(2, 6).toUpperCase();
    const maxP = Math.min(10, Math.max(2, Number(maxPlayers) || 4));
    const room = {
      id,
      roomName: (roomName || `${name || 'Oyuncu'} Odası`).trim(),
      maxPlayers: maxP,
      isPublic: isPublic !== false,
      hostSocketId: socket.id,
      bet: (bet || '').trim(),
      status: 'lobby',
      currentTurnIndex: 0,
      lastWord: '',
      usedWords: [],
      turnDeadline: null,
      winnerName: null,
      timer: null,
      players: [
        {
          socketId: socket.id,
          name: (name || 'Oyuncu 1').trim(),
          eliminated: false,
        },
      ],
    };
    wcRooms.set(id, room);
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:join', ({ roomId, name }) => {
    const id = (roomId || '').trim().toUpperCase();
    const room = wcRooms.get(id);
    if (!room) return socket.emit('wc:error', 'Oda bulunamadı!');
    if (room.status !== 'lobby') return socket.emit('wc:error', 'Oyun çoktan başladı!');
    if (room.players.length >= room.maxPlayers) return socket.emit('wc:error', `Oda dolu (max ${room.maxPlayers} kişi)!`);
    if (room.players.some((p) => p.socketId === socket.id)) {
      socket.join(`wc:${id}`);
      return io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
    }
    room.players.push({
      socketId: socket.id,
      name: (name || `Oyuncu ${room.players.length + 1}`).trim(),
      eliminated: false,
    });
    socket.join(`wc:${id}`);
    io.to(`wc:${id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:kick', ({ roomId, targetSocketId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id || targetSocketId === socket.id) return;
    room.players = room.players.filter((p) => p.socketId !== targetSocketId);
    io.to(targetSocketId).emit('wc:kicked', 'Oda kurucusu tarafından odadan atıldınız.');
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:start', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    room.status = 'active';
    room.currentTurnIndex = 0;
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.turnDeadline = Date.now() + 10000;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    if (room.timer) clearInterval(room.timer);
    room.timer = setInterval(() => {
      if (room.status !== 'active') return;
      if (Date.now() > room.turnDeadline) {
        const cur = room.players[room.currentTurnIndex];
        if (cur) cur.eliminated = true;
        advanceWcTurn(room);
        io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
      }
    }, 500);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:word', ({ roomId, word }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.status !== 'active') return;
    const cur = room.players[room.currentTurnIndex];
    if (!cur || cur.socketId !== socket.id || cur.eliminated) return;

    const clean = (word || '').trim().toLocaleLowerCase('tr-TR');
    if (clean.length < 2) return socket.emit('wc:error', 'En az 2 harfli kelime yaz!');
    if (room.usedWords.includes(clean)) return socket.emit('wc:error', 'Bu kelime zaten kullanıldı!');
    if (room.lastWord) {
      const reqChar = room.lastWord.slice(-1);
      if (clean[0] !== reqChar) {
        return socket.emit('wc:error', `"${reqChar.toUpperCase()}" harfiyle başlamalı!`);
      }
    }

    room.usedWords.push(clean);
    room.lastWord = clean;
    advanceWcTurn(room);
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('wc:reset', ({ roomId }) => {
    const room = wcRooms.get(roomId);
    if (!room || room.hostSocketId !== socket.id) return;
    if (room.timer) clearInterval(room.timer);
    room.timer = null;
    room.status = 'lobby';
    room.lastWord = '';
    room.usedWords = [];
    room.winnerName = null;
    room.players = room.players.map((p) => ({ ...p, eliminated: false }));
    io.to(`wc:${room.id}`).emit('wc:state', { ...room, timer: undefined });
  });

  socket.on('user:register', ({ userId }) => {
    currentUserId = userId;
    if (!userSockets.has(userId)) userSockets.set(userId, new Set());
    userSockets.get(userId).add(socket.id);
  });

  socket.on('room:join', ({ roomId, userId, asSpectator }) => {
    const cleanRoomId = roomId.toUpperCase();
    const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(cleanRoomId);
    if (!room) {
      return socket.emit('error:msg', { message: 'Oda bulunamadı' });
    }
    if (room.status === 'finished' || room.status === 'closed') {
      return socket.emit('error:msg', { message: 'Bu oyun sona erdi veya oda kapandı.' });
    }

    const existingMember = db
      .prepare('SELECT spectator, eliminated, online FROM room_players WHERE room_id = ? AND user_id = ?')
      .get(cleanRoomId, userId);
    const countRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM room_players WHERE room_id = ? AND spectator = 0')
      .get(cleanRoomId);

    // Join as player by default for waiting rooms AND active territory rooms;
    // Join as spectator only if explicitly requested, rejoining after leaving an active match, or joining an already-started VS match.
    const isRejoiningActive = Boolean(existingMember && existingMember.online === 0 && room.status === 'active');
    const isLateToVs = Boolean(!existingMember && room.mode === 'vs' && room.status === 'active');
    const joinAsSpectator = Boolean(asSpectator) || isRejoiningActive || isLateToVs;

    if (!joinAsSpectator && !existingMember && countRow.cnt >= room.max_players) {
      return socket.emit('error:msg', { message: 'Oda dolu! İzleyici olarak katılabilirsiniz.' });
    }

    currentRoomId = cleanRoomId;
    currentUserId = userId;
    socket.join(cleanRoomId);

    // Ensure unique color in this room
    const userRow = db.prepare('SELECT color FROM users WHERE id = ?').get(userId);
    const usedColors = db
      .prepare('SELECT u.color FROM room_players rp JOIN users u ON u.id = rp.user_id WHERE rp.room_id = ? AND rp.user_id != ?')
      .all(cleanRoomId, userId)
      .map((r) => r.color);
    if (userRow && usedColors.includes(userRow.color)) {
      const freeColor = PALETTE.find((c) => !usedColors.includes(c)) || PALETTE[0];
      db.prepare('UPDATE users SET color = ? WHERE id = ?').run(freeColor, userId);
    }

    db.prepare(
      `INSERT INTO room_players (room_id, user_id, ready, online, spectator, last_seen)
       VALUES (?, ?, 0, 1, ?, ?)
       ON CONFLICT(room_id, user_id) DO UPDATE SET online = 1, spectator = CASE WHEN ? = 1 THEN 1 ELSE room_players.spectator END, last_seen = excluded.last_seen`
    ).run(cleanRoomId, userId, joinAsSpectator ? 1 : 0, Date.now(), joinAsSpectator ? 1 : 0);

    const players = getRoomLeaderboard(cleanRoomId);
    const territories = getRoomTerritories(cleanRoomId);
    const polygons = getRoomPolygons(cleanRoomId);
    const trails = getRoomTrails(cleanRoomId);
    socket.emit('room:state', { room, players, territories, polygons, trails, isSpectator: joinAsSpectator });
    io.to(cleanRoomId).emit('leaderboard:update', { players });
  });

  socket.on('room:leave', ({ roomId, userId }) => {
    const cleanRoomId = roomId.toUpperCase();
    socket.leave(cleanRoomId);
    db.prepare('UPDATE room_players SET online = 0, last_seen = ? WHERE room_id = ? AND user_id = ?').run(
      Date.now(),
      cleanRoomId,
      userId
    );
    io.to(cleanRoomId).emit('leaderboard:update', { players: getRoomLeaderboard(cleanRoomId) });
    if (currentRoomId === cleanRoomId) currentRoomId = null;
  });

  socket.on('room:ready', ({ roomId, userId, ready }) => {
    const cleanRoomId = roomId.toUpperCase();
    db.prepare('UPDATE room_players SET ready = ? WHERE room_id = ? AND user_id = ?').run(
      ready ? 1 : 0,
      cleanRoomId,
      userId
    );
    io.to(cleanRoomId).emit('leaderboard:update', { players: getRoomLeaderboard(cleanRoomId) });
  });

  socket.on('game:start', ({ roomId, userId }) => {
    const cleanRoomId = roomId.toUpperCase();
    const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(cleanRoomId);
    if (!room || room.host_id !== userId) return;

    const now = Date.now();
    db.prepare("UPDATE rooms SET status = 'active' WHERE id = ?").run(cleanRoomId);
    db.prepare('UPDATE room_players SET last_move_at = ?, eliminated = 0 WHERE room_id = ?').run(now, cleanRoomId);
    io.to(cleanRoomId).emit('game:started', { startedAt: now });
    io.to(cleanRoomId).emit('leaderboard:update', { players: getRoomLeaderboard(cleanRoomId) });
  });

  socket.on('duel:leave', ({ duelId, userId }) => {
    const duel = activeDuels.get(duelId);
    if (!duel) return;
    if (duel.attacker.id === userId || duel.defender.id === userId) {
      finishDuel(duelId, 'ABANDONED', userId);
    }
  });

  socket.on('player:move', ({ roomId, userId, lat, lng, accuracy, motion }) => {
    const cleanRoomId = roomId.toUpperCase();
    const room = db.prepare('SELECT status, mode FROM rooms WHERE id = ?').get(cleanRoomId);
    if (!room || room.status !== 'active') return;

    const stateKey = `${cleanRoomId}:${userId}`;
    const prevState = moveStates.get(stateKey);
    const now = Date.now();

    // Check if player is currently inside a 1v1 Territory Duel
    const activeDuelId = playerInDuel.get(stateKey);
    if (activeDuelId) {
      const duel = activeDuels.get(activeDuelId);
      if (!duel || duel.status !== 'racing') return;

      const check = validateMovement(prevState, { lat, lng, accuracy, timestamp: now, motion });
      if (!check.valid) {
        if (check.reason === 'LOW_GPS_ACCURACY') {
          const fighter = duel.attacker.id === userId ? duel.attacker : duel.defender;
          fighter.lowGpsCount += 1;
          socket.emit('movement:rejected', { reason: check.reason, detail: check.detail });
          if (fighter.lowGpsCount >= 8) {
            finishDuel(activeDuelId, 'INVALID_GPS');
          }
        } else if (check.reason !== 'STATIONARY') {
          socket.emit('movement:rejected', { reason: check.reason, detail: check.detail });
        }
        return;
      }

      moveStates.set(stateKey, { lat, lng, timestamp: now, lastSeq: check.seq ?? prevState?.lastSeq });
      // Safe walking speed enforcement (reject sprinting > 4.2 m/s, clamp tick to safe brisk walk)
      if (check.speed > 4.2) {
        socket.emit('movement:rejected', { reason: 'SAFE_WALK_ONLY', detail: 'Güvenlik için koşmayın, normal yürüyün!' });
        return;
      }
      const fighter = duel.attacker.id === userId ? duel.attacker : duel.defender;
      fighter.meters += check.distance || 0;

      const remainingMs = Math.max(0, duel.endsAt - Date.now());
      const remainingSec = Math.ceil(remainingMs / 1000);
      const atkM = Number(duel.attacker.meters.toFixed(1));
      const defM = Number(duel.defender.meters.toFixed(1));
      const leader = atkM > defM ? 'attacker' : defM > atkM ? 'defender' : 'tie';

      emitToUser(duel.attacker.id, 'duel:tick', { duelId: duel.id, remainingSec, attackerMeters: atkM, defenderMeters: defM, leader });
      emitToUser(duel.defender.id, 'duel:tick', { duelId: duel.id, remainingSec, attackerMeters: atkM, defenderMeters: defM, leader });
      return;
    }

    const check = validateMovement(prevState, { lat, lng, accuracy, timestamp: now, motion });

    const rp = db.prepare('SELECT eliminated, spectator, steps FROM room_players WHERE room_id = ? AND user_id = ?').get(cleanRoomId, userId);
    if (rp?.eliminated || rp?.spectator) return;

    if (!check.valid) {
      if (check.reason !== 'STATIONARY') {
        socket.emit('movement:rejected', { reason: check.reason, detail: check.detail, serverSteps: rp?.steps || 0 });
      }
      return;
    }

    // Lock stationary step farming if GPS confirms zero physical movement (> 4 steps without 1.0m move)
    let anchorLat = prevState?.anchorLat ?? lat;
    let anchorLng = prevState?.anchorLng ?? lng;
    let unconfirmedSteps = prevState?.unconfirmedSteps ?? 0;

    const anchorDist = prevState?.anchorLat != null
      ? haversineMeters(anchorLat, anchorLng, lat, lng)
      : 0;

    if (anchorDist >= 1.0) {
      anchorLat = lat;
      anchorLng = lng;
      unconfirmedSteps = 0;
    } else if (check.detectedSteps > 0 && accuracy != null && accuracy <= 35) {
      unconfirmedSteps += check.detectedSteps;
      if (unconfirmedSteps > 6) {
        socket.emit('movement:rejected', {
          reason: 'STATIONARY_SHAKE',
          detail: 'Yerinde kalındı — adım için GPS yer değişimi gerekli!',
          serverSteps: rp?.steps || 0,
        });
        return;
      }
    }

    moveStates.set(stateKey, {
      lat,
      lng,
      timestamp: now,
      lastSeq: check.seq ?? prevState?.lastSeq,
      anchorLat,
      anchorLng,
      unconfirmedSteps,
    });
    const distMeters = check.distance || 0;
    // Never fabricate/estimate steps when device motion sensors are unavailable
    const addedSteps = check.sensorAvailable ? (check.detectedSteps || 0) : 0;
    const todayStr = new Date().toISOString().slice(0, 10);

    db.prepare(
      `UPDATE room_players
       SET last_lat = ?, last_lng = ?, last_seen = ?, last_move_at = ?,
           meters = COALESCE(meters, 0) + ?,
           steps = COALESCE(steps, 0) + ?
       WHERE room_id = ? AND user_id = ?`
    ).run(lat, lng, now, now, distMeters, addedSteps, cleanRoomId, userId);

    db.prepare(
      `UPDATE users
       SET total_steps = COALESCE(total_steps, 0) + ?,
           today_steps = CASE WHEN today_date = ? THEN COALESCE(today_steps, 0) + ? ELSE ? END,
           today_date = ?,
           total_meters = COALESCE(total_meters, 0) + ?
       WHERE id = ?`
    ).run(addedSteps, todayStr, addedSteps, addedSteps, todayStr, distMeters, userId);

    const user = db.prepare('SELECT id, username, color FROM users WHERE id = ?').get(userId);
    if (!user) return;

    // Broadcast live position and instant step/meter leaderboard update
    io.to(cleanRoomId).emit('player:position', {
      userId,
      username: user.username,
      color: user.color,
      lat,
      lng,
    });

    // Trail Line + Closed Loop Polygon Fill (1 step = 1m trail, closing a loop fills interior!)
    if (room.mode !== 'vs') {
      const trailRow = db.prepare('SELECT coords_json FROM player_trails WHERE room_id = ? AND user_id = ?').get(cleanRoomId, userId);
      let trail = trailRow ? JSON.parse(trailRow.coords_json) : [];
      const lastPt = trail[trail.length - 1];
      if (!lastPt || haversineMeters(lastPt[0], lastPt[1], lat, lng) >= 0.9) {
        trail.push([lat, lng]);
        if (trail.length > 400) trail.shift();

        const loopCoords = detectLoopClosure(trail);
        if (loopCoords) {
          const areaM2 = Math.round(polygonAreaM2(loopCoords));
          const polyId = uuidv4();
          db.prepare(
            `INSERT INTO room_polygons (id, room_id, owner_id, coords_json, area_m2, captured_at)
             VALUES (?, ?, ?, ?, ?, ?)`
          ).run(polyId, cleanRoomId, userId, JSON.stringify(loopCoords), areaM2, now);

          io.to(cleanRoomId).emit('polygon:captured', {
            id: polyId,
            owner_id: userId,
            owner_name: user.username,
            owner_color: user.color,
            coords: loopCoords,
            area_m2: areaM2,
            captured_at: now,
          });

          // Reset trail to latest point after closing the loop
          trail = [[lat, lng]];
        }

        db.prepare(
          `INSERT INTO player_trails (room_id, user_id, coords_json, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(room_id, user_id) DO UPDATE SET coords_json = excluded.coords_json, updated_at = excluded.updated_at`
        ).run(cleanRoomId, userId, JSON.stringify(trail), now);

        io.to(cleanRoomId).emit('trail:update', {
          userId,
          username: user.username,
          color: user.color,
          coords: trail,
        });
      }
    }

    io.to(cleanRoomId).emit('leaderboard:update', { players: getRoomLeaderboard(cleanRoomId) });

    // Territory capture logic
    const { cellId, latIdx, lngIdx } = toCell(lat, lng);
    const existingCell = db
      .prepare('SELECT owner_id FROM territories WHERE room_id = ? AND cell_id = ?')
      .get(cleanRoomId, cellId);

    if (!existingCell || existingCell.owner_id !== userId) {
      const previousOwnerId = existingCell ? existingCell.owner_id : null;
      const cellKey = `${cleanRoomId}:${cellId}`;

      // If cell is locked in a 1v1 duel, block third-party interference
      if (cellLocks.has(cellKey)) {
        return;
      }

      // If another online non-spectator player owns this territory, trigger 1v1 Territory Duel!
      if (previousOwnerId && previousOwnerId !== userId && room.mode !== 'vs') {
        const defRow = db
          .prepare('SELECT rp.online, rp.spectator, u.id, u.username, u.color FROM room_players rp JOIN users u ON u.id = rp.user_id WHERE rp.room_id = ? AND rp.user_id = ?')
          .get(cleanRoomId, previousOwnerId);

        const defOnline = defRow && (defRow.online === 1 || (userSockets.get(previousOwnerId)?.size || 0) > 0);
        if (defOnline && !defRow.spectator && !playerInDuel.has(`${cleanRoomId}:${previousOwnerId}`)) {
          const started = start1v1Duel(cleanRoomId, cellId, latIdx, lngIdx, user, defRow);
          if (started) return;
        }
      }

      db.prepare(
        `INSERT INTO territories (room_id, cell_id, lat_idx, lng_idx, owner_id, captured_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(room_id, cell_id) DO UPDATE SET owner_id = excluded.owner_id, captured_at = excluded.captured_at`
      ).run(cleanRoomId, cellId, latIdx, lngIdx, userId, now);

      io.to(cleanRoomId).emit('territory:captured', {
        cell_id: cellId,
        lat_idx: latIdx,
        lng_idx: lngIdx,
        owner_id: userId,
        owner_name: user.username,
        owner_color: user.color,
        captured_at: now,
        stolen_from: previousOwnerId,
      });

      // Update leaderboard
      io.to(cleanRoomId).emit('leaderboard:update', { players: getRoomLeaderboard(cleanRoomId) });

      // Trigger real-time alarm if stolen from another player (even if offline!)
      if (previousOwnerId && previousOwnerId !== userId) {
        const alertMsg = `ALARM! ${user.username} topraklarınızı ele geçiriyor! Acilen oyuna giriş yapın!`;
        const notifId = uuidv4();
        db.prepare(
          `INSERT INTO notifications (id, user_id, room_id, type, message, attacker_name, read, created_at)
           VALUES (?, ?, ?, 'TERRITORY_ATTACK', ?, ?, 0, ?)`
        ).run(notifId, previousOwnerId, cleanRoomId, alertMsg, user.username, now);

        const targetSockets = userSockets.get(previousOwnerId);
        if (targetSockets) {
          for (const sid of targetSockets) {
            io.to(sid).emit('territory:under_attack', {
              id: notifId,
              roomId: cleanRoomId,
              attackerName: user.username,
              message: alertMsg,
              timestamp: now,
            });
          }
        }
      }
    }
  });

  socket.on('disconnect', () => {
    if (currentUserId && userSockets.has(currentUserId)) {
      userSockets.get(currentUserId).delete(socket.id);
    }
    if (currentRoomId && currentUserId) {
      db.prepare('UPDATE room_players SET online = 0, last_seen = ? WHERE room_id = ? AND user_id = ?').run(
        Date.now(),
        currentRoomId,
        currentUserId
      );
      io.to(currentRoomId).emit('leaderboard:update', { players: getRoomLeaderboard(currentRoomId) });
    }
  });
});

// VS Mode: eliminate players immediately when they stop walking (> 3 seconds idle)
setInterval(() => {
  const cutoff = Date.now() - 3000;
  const stale = db
    .prepare(
      `SELECT rp.room_id, rp.user_id, u.username
       FROM room_players rp
       JOIN rooms r ON r.id = rp.room_id
       JOIN users u ON u.id = rp.user_id
       WHERE r.mode = 'vs' AND r.status = 'active' AND rp.eliminated = 0 AND rp.spectator = 0
         AND rp.last_move_at IS NOT NULL AND rp.last_move_at < ?`
    )
    .all(cutoff);

  for (const row of stale) {
    db.prepare('UPDATE room_players SET eliminated = 1 WHERE room_id = ? AND user_id = ?').run(row.room_id, row.user_id);
    io.to(row.room_id).emit('player:eliminated', { userId: row.user_id, username: row.username });
    io.to(row.room_id).emit('leaderboard:update', { players: getRoomLeaderboard(row.room_id) });
  }

  // Refresh live idle_sec for all active VS rooms
  const activeVs = db.prepare("SELECT id FROM rooms WHERE mode = 'vs' AND status = 'active'").all();
  for (const r of activeVs) {
    io.to(r.id).emit('leaderboard:update', { players: getRoomLeaderboard(r.id) });
  }
}, 1000);

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`REAL TERRITORY server running on http://localhost:${PORT}`);
});
