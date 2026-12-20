// Random World: Chaos — Server-side world state, turn manager, random events, and AI blueprint execution
import { interpretChaosPrompt } from './chaosAI.js';

const BLOCKED_PATTERNS = [
  /<script/i,
  /javascript:/i,
  /eval\s*\(/i,
  /function\s*\(/i,
  /require\s*\(/i,
  /process\./i,
  /\b(nsfw|porn|sex|nude|kill\s*yourself|suicide)\b/i,
];

const COLOR_MAP = [
  { words: ['kırmızı', 'kirmizi', 'red', 'kan'], hex: '#ef4444' },
  { words: ['mavi', 'blue', 'lacivert'], hex: '#3b82f6' },
  { words: ['yeşil', 'yesil', 'green'], hex: '#22c55e' },
  { words: ['sarı', 'sari', 'yellow'], hex: '#eab308' },
  { words: ['altın', 'altin', 'gold'], hex: '#f59e0b' },
  { words: ['mor', 'purple', 'lila'], hex: '#a855f7' },
  { words: ['pembe', 'pink'], hex: '#ec4899' },
  { words: ['turuncu', 'orange'], hex: '#f97316' },
  { words: ['siyah', 'black', 'karanlık'], hex: '#1e293b' },
  { words: ['beyaz', 'white', 'kar'], hex: '#f8fafc' },
];

const ENTITY_MAP = [
  { kind: 'cow', words: ['inek', 'cow', 'boğa', 'öküz'], label: 'İnek', color: '#f8fafc', mass: 6 },
  { kind: 'penguin', words: ['penguen', 'penguin'], label: 'Penguen', color: '#0f172a', mass: 2 },
  { kind: 'cat', words: ['kedi', 'cat', 'pisicik'], label: 'Kedi', color: '#f97316', mass: 1.5 },
  { kind: 'dog', words: ['köpek', 'kopek', 'dog', 'kurt'], label: 'Köpek', color: '#b45309', mass: 2.5 },
  { kind: 'duck', words: ['ördek', 'ordek', 'tavuk', 'kuş', 'duck', 'chicken'], label: 'Ördek', color: '#facc15', mass: 1.5 },
  { kind: 'sheep', words: ['koyun', 'kuzu', 'sheep'], label: 'Koyun', color: '#f1f5f9', mass: 3 },
  { kind: 'dino', words: ['dinozor', 'dino', 'ejderha', 'dragon', 't-rex'], label: 'Dinozor', color: '#16a34a', mass: 10 },
  { kind: 'robot', words: ['robot', 'cyborg', 'bot'], label: 'Robot', color: '#64748b', mass: 5 },
  { kind: 'alien', words: ['uzaylı', 'uzayli', 'alien'], label: 'Uzaylı', color: '#4ade80', mass: 2 },
  { kind: 'car', words: ['araba', 'otomobil', 'taksi', 'kamyon', 'car', 'yarış arabası'], label: 'Araba', color: '#ef4444', mass: 8 },
  { kind: 'plane', words: ['uçak', 'ucak', 'helikopter', 'jet', 'plane'], label: 'Uçak', color: '#e2e8f0', mass: 7 },
  { kind: 'rocket', words: ['roket', 'füze', 'rocket'], label: 'Roket', color: '#f43f5e', mass: 6 },
  { kind: 'ufo', words: ['ufo', 'uçan daire'], label: 'UFO', color: '#38bdf8', mass: 5 },
  { kind: 'boat', words: ['gemi', 'tekne', 'yat', 'kayık', 'boat'], label: 'Tekne', color: '#d97706', mass: 7 },
  { kind: 'house', words: ['ev', 'bina', 'kule', 'şato', 'villa', 'house'], label: 'Ev', color: '#fbbf24', mass: 14 },
  { kind: 'tree', words: ['ağaç', 'agac', 'çam', 'palmiye', 'orman', 'tree'], label: 'Ağaç', color: '#15803d', mass: 8 },
  { kind: 'snowman', words: ['kardan adam', 'snowman'], label: 'Kardan Adam', color: '#ffffff', mass: 3 },
  { kind: 'ball', words: ['top', 'küre', 'ball', 'futbol'], label: 'Top', color: '#f97316', mass: 3 },
  { kind: 'box', words: ['kutu', 'sandık', 'küp', 'blok', 'box'], label: 'Kutu', color: '#a16207', mass: 3 },
  { kind: 'table', words: ['masa', 'table'], label: 'Masa', color: '#78350f', mass: 5 },
  { kind: 'chair', words: ['koltuk', 'sandalye', 'taht', 'chair'], label: 'Koltuk', color: '#7c3aed', mass: 3 },
  { kind: 'meteor', words: ['meteor', 'taş', 'kaya', 'asteroit', 'göktaşı'], label: 'Meteor', color: '#57534e', mass: 12 },
  { kind: 'pizza', words: ['pizza'], label: 'Pizza', color: '#f59e0b', mass: 2 },
  { kind: 'burger', words: ['hamburger', 'burger'], label: 'Hamburger', color: '#d97706', mass: 2 },
  { kind: 'cake', words: ['pasta', 'kek', 'cake'], label: 'Pasta', color: '#f472b6', mass: 2.5 },
  { kind: 'apple', words: ['elma', 'apple'], label: 'Elma', color: '#dc2626', mass: 1.5 },
  { kind: 'banana', words: ['muz', 'banana'], label: 'Muz', color: '#facc15', mass: 1.5 },
  { kind: 'diamond', words: ['elmas', 'mücevher', 'kristal', 'diamond'], label: 'Elmas', color: '#38bdf8', mass: 4 },
  { kind: 'toilet', words: ['tuvalet', 'klozet', 'toilet'], label: 'Tuvalet', color: '#f8fafc', mass: 4 },
  { kind: 'trampoline', words: ['trambolin', 'trampoline', 'yay'], label: 'Trambolin', color: '#06b6d4', mass: 5 },
  { kind: 'confetti', words: ['bomba', 'dinamit', 'havai fişek', 'patla', 'konfeti'], label: 'Konfeti Bombası', color: '#ec4899', mass: 2 },
];

export function parseChaosPrompt(rawText) {
  const text = (rawText || '').trim();
  if (!text) return { ok: false, error: 'Boş istek gönderilemez.' };

  const low = text.toLocaleLowerCase('tr-TR');

  // Modifiers
  let scale = 1.0;
  if (/\b(dev|devasa|kocaman|büyük|devleş|giant)\b/i.test(low)) scale = 2.8;
  else if (/\b(küçük|kucuk|minik|mini|cüce|tiny)\b/i.test(low)) scale = 0.5;

  let count = 1;
  if (/\b(bir sürü|bir suru|sürü|ordu|yağmur|yağsın|yagsin|dolu|her yerde|hepsi)\b/i.test(low)) {
    count = 7;
  } else {
    const numMatch = low.match(/\b(\d+)\b/);
    if (numMatch) {
      count = Math.min(10, Math.max(1, parseInt(numMatch[1], 10)));
    }
  }

  const flying = /\b(uç|uc|uçsun|ucsun|uçan|ucan|havalan)\b/i.test(low);
  const walking = /\b(yürü|yuru|yürüsün|yurusun|yürüyen|yuruyen|koş|dans)\b/i.test(low);
  const fromSky = /\b(gökyüzü|gokyuzu|gökten|gokten|düşsün|dussun|yağ|yag|yukarıdan)\b/i.test(low);
  const bouncy = /\b(zıpla|zipla|sek|seksin|zıplayan)\b/i.test(low);

  let customColor = null;
  for (const c of COLOR_MAP) {
    if (c.words.some((w) => low.includes(w))) {
      customColor = c.hex;
      break;
    }
  }

  const worldChanges = [];

  // World-wide physics / environment checks
  if (low.includes('yer çekim') || low.includes('yerçekim') || low.includes('gravity')) {
    if (/\b(kapan|kapansın|sıfır|sifir|yok|olmasın|kaldır|uzay)\b/i.test(low)) {
      worldChanges.push({ key: 'gravity', value: -0.5, durationMs: 25000, msg: '🌌 Yer çekimi geçici olarak kapandı!' });
    } else if (/\b(ters|yukarı)\b/i.test(low)) {
      worldChanges.push({ key: 'gravity', value: 12, durationMs: 20000, msg: '🙃 Yer çekimi tersine döndü!' });
    } else {
      worldChanges.push({ key: 'gravity', value: -18, msg: '🌍 Yer çekimi normale döndü.' });
    }
  }

  if (/\b(ters dön|ters don|dünya ters|dunya ters)\b/i.test(low)) {
    worldChanges.push({ key: 'inverted', value: true, durationMs: 22000, msg: '🙃 Dünya ters döndü!' });
  }

  if (/\b(her yer su|su dol|sel|deniz|okyanus|suyla kaplan|su olsun)\b/i.test(low)) {
    worldChanges.push({ key: 'waterLevel', value: 1.5, msg: '🌊 Dünya sular altında kaldı!' });
  } else if (/\b(su çekil|kurusun|su gitsin)\b/i.test(low)) {
    worldChanges.push({ key: 'waterLevel', value: -10, msg: '☀️ Sular çekildi.' });
  }

  if (/\b(buz|buzla|kaygan|don)\b/i.test(low)) {
    worldChanges.push({ key: 'iceMode', value: true, msg: '🧊 Zemin buzla kaplandı!' });
  }

  if ((low.includes('araba') || low.includes('her şey') || low.includes('hersey')) && flying) {
    worldChanges.push({ key: 'flyingCars', value: true, msg: '🚗✈️ Arabalar uçmaya başladı!' });
  }

  if (/\b(herkes dev|devleş|devles|büyüyelim|buyuyelim|büyü)\b/i.test(low) && !ENTITY_MAP.some((e) => e.words.some((w) => low.includes(w)))) {
    worldChanges.push({ key: 'playerScale', value: 2.5, msg: '🦶 Herkes devleşti!' });
  } else if (/\b(küçülelim|kuculelim|herkes küçük)\b/i.test(low)) {
    worldChanges.push({ key: 'playerScale', value: 0.5, msg: '🐜 Herkes küçüldü!' });
  }

  if (/\b(gece|karanlık)\b/i.test(low)) {
    worldChanges.push({ key: 'skyColor', value: '#090d1f', msg: '🌙 Gökyüzü geceye döndü!' });
  } else if (/\b(gündüz|gunduz|sabah)\b/i.test(low)) {
    worldChanges.push({ key: 'skyColor', value: '#7dd3fc', msg: '☀️ Gökyüzü gündüze döndü!' });
  } else if (/\b(disko|gökkuşağı|gokkusagi|parti|renkli)\b/i.test(low)) {
    worldChanges.push({ key: 'discoSky', value: true, durationMs: 25000, msg: '🪩 Disko gökyüzü başladı!' });
  } else if (customColor && (low.includes('gökyüzü') || low.includes('gokyuzu') || low.includes('hava'))) {
    worldChanges.push({ key: 'skyColor', value: customColor, msg: '🎨 Gökyüzünün rengi değişti!' });
  }

  // Entity matching — if no preset matches, spawn a custom 3D object with their exact text!
  let matchedEntity = null;
  for (const ent of ENTITY_MAP) {
    if (ent.words.some((w) => low.includes(w))) {
      matchedEntity = ent;
      break;
    }
  }

  if (!matchedEntity && worldChanges.length === 0) {
    const palette = ['#ec4899', '#a855f7', '#38bdf8', '#f59e0b', '#22c55e', '#ef4444'];
    matchedEntity = {
      kind: 'custom',
      label: text.slice(0, 40),
      color: customColor || palette[Math.floor(Math.random() * palette.length)],
      mass: 4,
    };
  }

  return {
    ok: true,
    entity: matchedEntity
      ? {
          kind: matchedEntity.kind,
          label: matchedEntity.label,
          color: customColor || matchedEntity.color,
          mass: matchedEntity.mass * scale,
          scale,
          count,
          flying,
          walking,
          fromSky: fromSky || scale >= 2.5,
          bouncy: bouncy || matchedEntity.kind === 'ball' || matchedEntity.kind === 'trampoline',
        }
      : null,
    worldChanges,
  };
}

export function attachChaosEngine(io) {
  const createEmptyWorld = () => ({
    players: new Map(), // socketId -> player
    entities: [],
    worldFlags: {
      gravity: -18,
      inverted: false,
      waterLevel: -10,
      iceMode: false,
      skyColor: '#7dd3fc',
      discoSky: false,
      flyingCars: false,
      playerScale: 1.0,
      bouncyFloor: false,
      playerAccessory: null,
    },
    turn: {
      order: [], // array of socketIds
      currentPlayerId: null,
      currentPlayerName: null,
      deadline: null,
    },
    nextRandomEventAt: Date.now() + 60000,
    events: [
      {
        id: 'init',
        text: '🌍 Bomboş Kaos Dünyası başlatıldı. İlk fikri sen yaz!',
        type: 'system',
        at: Date.now(),
      },
    ],
  });

  let world = createEmptyWorld();
  let entitySeq = 1;
  const flagTimers = new Map();

  const pushEvent = (text, type = 'player') => {
    world.events.unshift({
      id: `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text,
      type,
      at: Date.now(),
    });
    if (world.events.length > 25) world.events.pop();
  };

  const getPublicState = () => ({
    players: Array.from(world.players.values()),
    entities: world.entities,
    worldFlags: world.worldFlags,
    turn: {
      currentPlayerId: world.turn.currentPlayerId,
      currentPlayerName: world.turn.currentPlayerName,
      deadline: world.turn.deadline,
    },
    nextRandomEventAt: world.nextRandomEventAt,
    events: world.events,
  });

  const broadcastState = () => {
    io.to('chaos:world').emit('chaos:state', getPublicState());
  };

  const advanceTurn = () => {
    const activeIds = Array.from(world.players.keys());
    if (activeIds.length === 0) {
      world.turn.currentPlayerId = null;
      world.turn.currentPlayerName = null;
      world.turn.deadline = null;
      return;
    }

    const curIdx = activeIds.indexOf(world.turn.currentPlayerId);
    const nextIdx = curIdx === -1 ? 0 : (curIdx + 1) % activeIds.length;
    const nextId = activeIds[nextIdx];
    const nextPlayer = world.players.get(nextId);

    world.turn.currentPlayerId = nextId;
    world.turn.currentPlayerName = nextPlayer?.name || 'Oyuncu';
    world.turn.deadline = Date.now() + 15000;
  };

  const spawnEntities = (spec, createdBy, nearPlayer) => {
    const spawned = [];
    const baseX = nearPlayer ? nearPlayer.x : 0;
    const baseZ = nearPlayer ? nearPlayer.z : 0;

    for (let i = 0; i < (spec.count || 1); i++) {
      const spread = (spec.count || 1) > 1 ? 14 : 6;
      const angle = Math.random() * Math.PI * 2;
      const dist = spec.atCenter ? 0 : 3 + Math.random() * spread;
      const x = spec.atCenter ? 0 : Math.max(-42, Math.min(42, baseX + Math.cos(angle) * dist));
      const z = spec.atCenter ? 0 : Math.max(-42, Math.min(42, baseZ + Math.sin(angle) * dist));
      const y = spec.riseFromWater
        ? -2.5
        : spec.fromSky
        ? 22 + Math.random() * 14
        : spec.flying
        ? 8 + Math.random() * 4
        : 3.5 + Math.random() * 3;

      const ent = {
        id: `ent-${entitySeq++}`,
        kind: spec.kind || 'custom',
        label: spec.label || 'Kaos',
        color: spec.color || '#38bdf8',
        scale: spec.scale || 1,
        mass: spec.mass || 4,
        flying: !!spec.flying || (spec.kind === 'car' && world.worldFlags.flyingCars),
        walking: !!spec.walking,
        dancing: !!spec.dancing,
        bouncy: !!spec.bouncy,
        riseFromWater: !!spec.riseFromWater,
        upsideDown: !!spec.upsideDown,
        parts: spec.parts || null,
        x,
        y,
        z,
        vx: (Math.random() - 0.5) * 1.5,
        vy: spec.riseFromWater ? 6 : 0,
        vz: (Math.random() - 0.5) * 1.5,
        createdBy,
        createdAt: Date.now(),
      };
      world.entities.push(ent);
      spawned.push(ent);
    }

    // Keep max 90 entities so performance stays smooth on all devices
    if (world.entities.length > 90) {
      world.entities.splice(0, world.entities.length - 90);
    }
    return spawned;
  };

  const applyWorldChange = (chg) => {
    const prevValue =
      chg.key === 'gravity'
        ? -18
        : chg.key === 'inverted'
        ? false
        : chg.key === 'discoSky'
        ? false
        : world.worldFlags[chg.key];

    world.worldFlags[chg.key] = chg.value;
    if (chg.key === 'flyingCars' && chg.value === true) {
      world.entities.forEach((e) => {
        if (e.kind === 'car') e.flying = true;
      });
    }

    if (chg.durationMs) {
      if (flagTimers.has(chg.key)) clearTimeout(flagTimers.get(chg.key));
      const t = setTimeout(() => {
        world.worldFlags[chg.key] = prevValue;
        pushEvent(`⏱️ Etki sona erdi (${chg.key === 'gravity' ? 'Yer çekimi normal' : chg.key === 'inverted' ? 'Dünya düzeldi' : 'Normal gökyüzü'}).`, 'system');
        broadcastState();
      }, chg.durationMs);
      flagTimers.set(chg.key, t);
    }
  };

  const RANDOM_EVENTS = [
    () => {
      const ents = spawnEntities(
        { kind: 'ball', label: 'Devasa Top', color: '#f97316', mass: 12, scale: 3.4, count: 1, flying: false, walking: false, fromSky: true, bouncy: true },
        'Rastgele Olay',
        null
      );
      pushEvent('🎲 Rastgele Olay: Gökyüzünden devasa bir top düştü!', 'random');
      io.to('chaos:world').emit('chaos:spawn', ents);
    },
    () => {
      applyWorldChange({ key: 'inverted', value: true, durationMs: 18000 });
      pushEvent('🎲 Rastgele Olay: Dünya bir anda ters döndü!', 'random');
    },
    () => {
      applyWorldChange({ key: 'gravity', value: -1.2, durationMs: 16000 });
      pushEvent('🎲 Rastgele Olay: Yer çekimi zayıfladı!', 'random');
    },
    () => {
      world.worldFlags.playerScale = world.worldFlags.playerScale > 1.5 ? 1.0 : 2.5;
      pushEvent(
        world.worldFlags.playerScale > 1.5
          ? '🎲 Rastgele Olay: Herkes devleşti!'
          : '🎲 Rastgele Olay: Herkes normal boyutuna döndü!',
        'random'
      );
    },
    () => {
      const colors = ['#ec4899', '#8b5cf6', '#06b6d4', '#090d1f', '#f59e0b', '#7dd3fc'];
      world.worldFlags.skyColor = colors[Math.floor(Math.random() * colors.length)];
      pushEvent('🎲 Rastgele Olay: Gökyüzünün rengi aniden değişti!', 'random');
    },
    () => {
      const animals = [
        { kind: 'penguin', label: 'Penguen', color: '#0f172a', mass: 2 },
        { kind: 'cow', label: 'İnek', color: '#f8fafc', mass: 6 },
        { kind: 'duck', label: 'Ördek', color: '#facc15', mass: 1.5 },
      ];
      const pick = animals[Math.floor(Math.random() * animals.length)];
      const ents = spawnEntities(
        { ...pick, scale: 1.1, count: 5, flying: false, walking: true, fromSky: true, bouncy: false },
        'Rastgele Olay',
        null
      );
      pushEvent(`🎲 Rastgele Olay: Dünyaya bir sürü ${pick.label.toLowerCase()} indi!`, 'random');
      io.to('chaos:world').emit('chaos:spawn', ents);
    },
    () => {
      world.worldFlags.iceMode = !world.worldFlags.iceMode;
      pushEvent(
        world.worldFlags.iceMode
          ? '🎲 Rastgele Olay: Harita aniden buzla kaplandı!'
          : '🎲 Rastgele Olay: Buzlar eridi!',
        'random'
      );
    },
  ];

  // Server loop for 15s turn timeout & 60s random event
  setInterval(() => {
    const now = Date.now();
    let changed = false;

    if (world.players.size > 0 && world.turn.deadline && now >= world.turn.deadline) {
      const skippedName = world.turn.currentPlayerName || 'Oyuncu';
      pushEvent(`⏳ ${skippedName} yazmadığı için sırası atlandı.`, 'system');
      advanceTurn();
      changed = true;
    }

    if (world.players.size > 0 && now >= world.nextRandomEventAt) {
      world.nextRandomEventAt = now + 60000;
      const fn = RANDOM_EVENTS[Math.floor(Math.random() * RANDOM_EVENTS.length)];
      fn();
      changed = true;
    }

    if (changed) {
      broadcastState();
    }
  }, 1000);

  return {
    registerSocket(socket) {
      socket.on('chaos:join', ({ name, color }) => {
        socket.join('chaos:world');
        const angle = Math.random() * Math.PI * 2;
        const player = {
          socketId: socket.id,
          name: (name || `Kaotik_${socket.id.slice(0, 3)}`).trim(),
          color: color || '#38bdf8',
          x: Math.cos(angle) * 5,
          y: 1.5,
          z: Math.sin(angle) * 5,
          ry: 0,
        };
        world.players.set(socket.id, player);

        if (!world.turn.currentPlayerId || !world.players.has(world.turn.currentPlayerId)) {
          advanceTurn();
        }
        if (world.players.size === 1) {
          world.nextRandomEventAt = Date.now() + 60000;
        }

        pushEvent(`👋 ${player.name} dünyaya iniş yaptı!`, 'system');
        socket.emit('chaos:state', getPublicState());
        socket.to('chaos:world').emit('chaos:playerJoined', player);
        broadcastState();
      });

      socket.on('chaos:move', ({ x, y, z, ry }) => {
        const p = world.players.get(socket.id);
        if (!p) return;
        p.x = Number(x) || 0;
        p.y = Number(y) || 0;
        p.z = Number(z) || 0;
        p.ry = Number(ry) || 0;
        socket.to('chaos:world').emit('chaos:playerMoved', {
          socketId: socket.id,
          x: p.x,
          y: p.y,
          z: p.z,
          ry: p.ry,
        });
      });

      socket.on('chaos:prompt', async ({ text }) => {
        const player = world.players.get(socket.id);
        if (!player) return;
        if (world.turn.currentPlayerId !== socket.id) {
          return socket.emit('chaos:error', 'Şu an sıra sende değil! Lütfen sıranı bekle.');
        }

        const interpreted = await interpretChaosPrompt(text);
        if (!interpreted.ok) {
          return socket.emit('chaos:error', interpreted.error || 'Bir şeyler yaz!');
        }

        const allSpawned = [];
        for (const entSpec of interpreted.entities || []) {
          const spawned = spawnEntities(entSpec, player.name, player);
          allSpawned.push(...spawned);
        }

        for (const chg of interpreted.worldChanges || []) {
          applyWorldChange(chg);
        }

        // Apply global target modifiers (e.g. "Bütün ağaçlar yürümeye başlasın")
        const modifiedIds = [];
        for (const mod of interpreted.targetModifiers || []) {
          world.entities.forEach((ent) => {
            if (ent.kind === mod.matchKind) {
              if (mod.walking) ent.walking = true;
              if (mod.flying) ent.flying = true;
              if (mod.dancing) ent.dancing = true;
              if (mod.bouncy) ent.bouncy = true;
              modifiedIds.push(ent);
            }
          });
        }

        pushEvent(`✨ ${player.name}: "${text.trim()}"`, 'player');
        if (allSpawned.length > 0) {
          io.to('chaos:world').emit('chaos:spawn', allSpawned);
        }
        if (modifiedIds.length > 0) {
          io.to('chaos:world').emit('chaos:modify', modifiedIds);
        }
        if (interpreted.sound) {
          io.to('chaos:world').emit('chaos:sound', interpreted.sound);
        }

        advanceTurn();
        broadcastState();
      });

      socket.on('chaos:reset', () => {
        const player = world.players.get(socket.id);
        if (!player) return;
        const savedPlayers = new Map(world.players);
        flagTimers.forEach((t) => clearTimeout(t));
        flagTimers.clear();
        world = createEmptyWorld();
        world.players = savedPlayers;
        advanceTurn();
        pushEvent(`🔄 ${player.name} dünyayı sıfırladı — tertemiz boş dünya!`, 'system');
        broadcastState();
      });

      socket.on('chaos:leave', () => {
        if (world.players.has(socket.id)) {
          const p = world.players.get(socket.id);
          world.players.delete(socket.id);
          socket.leave('chaos:world');
          pushEvent(`🚪 ${p.name} dünyadan ayrıldı.`, 'system');
          if (world.turn.currentPlayerId === socket.id) {
            advanceTurn();
          }
          broadcastState();
        }
      });

      socket.on('disconnect', () => {
        if (world.players.has(socket.id)) {
          const p = world.players.get(socket.id);
          world.players.delete(socket.id);
          pushEvent(`🚪 ${p.name} bağlantısı kesildi.`, 'system');
          if (world.turn.currentPlayerId === socket.id) {
            advanceTurn();
          }
          broadcastState();
        }
      });
    },
  };
}
