import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

const SEAT_COLORS = [0xf43f5e, 0x06b6d4, 0x10b981, 0xf59e0b, 0xa855f7, 0xec4899, 0x3b82f6, 0x84cc16];

// Web Audio synthesizer: tension drone/riser + sudden BAM impact
function playTensionSequence() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // 1. Deep ominous drone (0s -> 4.6s)
    const droneOsc = ctx.createOscillator();
    const droneGain = ctx.createGain();
    droneOsc.type = 'sawtooth';
    droneOsc.frequency.setValueAtTime(55, now);
    droneOsc.frequency.exponentialRampToValueAtTime(92, now + 4.4);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(160, now);
    filter.frequency.exponentialRampToValueAtTime(950, now + 4.4);

    droneGain.gain.setValueAtTime(0.001, now);
    droneGain.gain.linearRampToValueAtTime(0.22, now + 1.8);
    droneGain.gain.linearRampToValueAtTime(0.32, now + 4.3);
    droneGain.gain.exponentialRampToValueAtTime(0.001, now + 4.6);

    droneOsc.connect(filter);
    filter.connect(droneGain);
    droneGain.connect(ctx.destination);
    droneOsc.start(now);
    droneOsc.stop(now + 4.65);

    // 2. Heartbeat pulses during tension (2.0s -> 4.2s)
    [2.1, 2.75, 3.3, 3.75, 4.1].forEach((t) => {
      const hb = ctx.createOscillator();
      const hbGain = ctx.createGain();
      hb.type = 'sine';
      hb.frequency.setValueAtTime(85, now + t);
      hb.frequency.exponentialRampToValueAtTime(32, now + t + 0.18);
      hbGain.gain.setValueAtTime(0.35, now + t);
      hbGain.gain.exponentialRampToValueAtTime(0.001, now + t + 0.22);
      hb.connect(hbGain);
      hbGain.connect(ctx.destination);
      hb.start(now + t);
      hb.stop(now + t + 0.24);
    });
  } catch {
    // Ignore audio errors if blocked
  }
}

function playBamImpact() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Sub-bass BAM thud
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(140, now);
    sub.frequency.exponentialRampToValueAtTime(28, now + 0.45);
    subGain.gain.setValueAtTime(0.75, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.6);

    // Sharp metallic slash noise burst
    const bufferSize = ctx.sampleRate * 0.35;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.08));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.55, now);
    nGain.gain.exponentialRampToValueAtTime(0.01, now + 0.35);
    noise.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
  } catch {
    // Ignore audio errors
  }
}

function makeTextSprite(text, bgColor = 'rgba(15,23,42,0.85)', textColor = '#ffffff', borderColor = 'rgba(148,163,184,0.45)', fontSize = 34) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.roundRect(16, 16, 480, 96, 24);
  ctx.fill();

  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = textColor;
  ctx.font = `900 ${fontSize}px system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.85, 0.46, 1);
  return sprite;
}

function makeTabletTexture(line1, line2, glowColor = '#38bdf8') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 0, 256, 160);

  ctx.strokeStyle = glowColor;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 244, 148);

  ctx.fillStyle = glowColor;
  ctx.font = 'bold 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(line1, 128, 52);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 44px monospace';
  ctx.fillText(line2, 128, 114);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function makeCenterHoloSprite(avg, target, closestName, farthestName, showNames) {
  const canvas = document.createElement('canvas');
  canvas.width = 680;
  canvas.height = 360;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(8, 12, 28, 0.9)';
  ctx.beginPath();
  ctx.roundRect(14, 14, 652, 332, 32);
  ctx.fill();

  ctx.strokeStyle = showNames ? 'rgba(248, 113, 113, 0.9)' : 'rgba(125, 211, 252, 0.9)';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.fillStyle = '#7dd3fc';
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ORTALAMA IŞIĞI', 340, 58);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 48px monospace';
  ctx.fillText(`ORT: ${avg.toFixed(1)}   |   2/3: ${target.toFixed(1)}`, 340, 128);

  if (showNames) {
    ctx.fillStyle = '#34d399';
    ctx.font = '900 32px system-ui, sans-serif';
    ctx.fillText(`✓ En Yakın: ${closestName}`, 340, 210);

    ctx.fillStyle = '#f87171';
    ctx.font = '900 32px system-ui, sans-serif';
    ctx.fillText(`☠ En Uzak: ${farthestName}`, 340, 275);
  } else {
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 26px system-ui, sans-serif';
    ctx.fillText('Hesaplanıyor...', 340, 235);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 1.7, 1);
  return sprite;
}

function buildKnifeMesh() {
  const knife = new THREE.Group();

  const bladeGeo = new THREE.ConeGeometry(0.11, 0.95, 4);
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.92,
    roughness: 0.15,
    emissive: 0x334155,
  });
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.rotation.x = Math.PI / 2;
  blade.position.z = 0.45;
  knife.add(blade);

  const tipGeo = new THREE.ConeGeometry(0.065, 0.32, 4);
  const tipMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0x7f1d1d,
    roughness: 0.3,
  });
  const tip = new THREE.Mesh(tipGeo, tipMat);
  tip.rotation.x = Math.PI / 2;
  tip.position.z = 0.82;
  knife.add(tip);

  const guardGeo = new THREE.BoxGeometry(0.32, 0.06, 0.06);
  const guardMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.8 });
  const guard = new THREE.Mesh(guardGeo, guardMat);
  knife.add(guard);

  const handleGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.42, 8);
  const handleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.8 });
  const handle = new THREE.Mesh(handleGeo, handleMat);
  handle.rotation.x = Math.PI / 2;
  handle.position.z = -0.22;
  knife.add(handle);

  return knife;
}

export default function TableScene3D({ room, mySocketId }) {
  const mountRef = useRef(null);
  const stateRef = useRef({ room, mySocketId });
  stateRef.current = { room, mySocketId };

  // First-person head look offset (yaw / pitch)
  const lookRef = useRef({ yaw: 0, pitch: -0.14, targetYaw: 0, targetPitch: -0.14, dragging: false, lastX: 0, lastY: 0 });

  // Multi-stage slow reveal timeline
  const animRef = useRef({
    lastKey: null,
    revealStart: 0,
    namesShown: false,
    tensionPlayed: false,
    impactDone: false,
    shakeUntil: 0,
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x040208);
    scene.fog = new THREE.FogExp2(0x040208, 0.055);

    const camera = new THREE.PerspectiveCamera(
      62,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      80
    );

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Room Lighting
    const ambient = new THREE.AmbientLight(0x94a3b8, 0.5);
    scene.add(ambient);

    const overhead = new THREE.SpotLight(0xffffff, 75, 22, Math.PI / 3.0, 0.55, 1.2);
    overhead.position.set(0, 8.5, 0);
    overhead.castShadow = true;
    scene.add(overhead);

    const rimRed = new THREE.PointLight(0xdc2626, 12, 16);
    rimRed.position.set(-5, 3.8, -4);
    scene.add(rimRed);

    const rimCyan = new THREE.PointLight(0x06b6d4, 12, 16);
    rimCyan.position.set(5, 3.8, 4);
    scene.add(rimCyan);

    // Floor & Dark Room Walls
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(15, 48),
      new THREE.MeshStandardMaterial({ color: 0x090810, roughness: 0.9, metalness: 0.1 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Center Table
    const tableGroup = new THREE.Group();
    const tableTop = new THREE.Mesh(
      new THREE.CylinderGeometry(2.75, 2.75, 0.2, 48),
      new THREE.MeshStandardMaterial({ color: 0x1a1024, roughness: 0.35, metalness: 0.3 })
    );
    tableTop.position.y = 0.98;
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    tableGroup.add(tableTop);

    const tableRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.58, 0.04, 12, 64),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 1.3 })
    );
    tableRing.rotation.x = Math.PI / 2;
    tableRing.position.y = 1.09;
    tableGroup.add(tableRing);

    const tableLeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.7, 0.98, 24),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6, metalness: 0.5 })
    );
    tableLeg.position.y = 0.49;
    tableGroup.add(tableLeg);
    scene.add(tableGroup);

    const seatsGroup = new THREE.Group();
    scene.add(seatsGroup);

    // Light Beam Rising from Table
    const beamGroup = new THREE.Group();
    scene.add(beamGroup);

    const beamColumn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 1.25, 4.5, 32, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    beamColumn.position.y = 3.2;
    beamGroup.add(beamColumn);

    const beamLight = new THREE.PointLight(0x7dd3fc, 0, 12);
    beamLight.position.set(0, 2.2, 0);
    beamGroup.add(beamLight);
    beamGroup.visible = false;

    let holoSprite = null;
    const knife = buildKnifeMesh();
    knife.visible = false;
    scene.add(knife);

    const bloodParticles = [];
    const particleGroup = new THREE.Group();
    scene.add(particleGroup);

    let lastRenderedSignature = '';
    const seatObjects = new Map();
    const myEyePos = new THREE.Vector3(0, 1.88, 3.85);

    const rebuildSeats = (curRoom, curMyId) => {
      seatsGroup.clear();
      seatObjects.clear();

      const players = curRoom.players || [];
      const count = Math.max(1, players.length);
      const myIdx = Math.max(0, players.findIndex((p) => p.socketId === curMyId));

      players.forEach((p, i) => {
        const relIdx = (i - myIdx + count) % count;
        const angle = (relIdx / count) * Math.PI * 2;
        const radius = 3.85;
        const sx = Math.sin(angle) * radius;
        const sz = Math.cos(angle) * radius;

        const isMe = p.socketId === curMyId;
        if (isMe) {
          myEyePos.set(sx, 1.86, sz);
        }

        const seatGroup = new THREE.Group();
        seatGroup.position.set(sx, 0, sz);
        seatGroup.lookAt(0, 0, 0);

        const accent = SEAT_COLORS[i % SEAT_COLORS.length];

        // Chair
        const chairGroup = new THREE.Group();
        const seatPad = new THREE.Mesh(
          new THREE.BoxGeometry(0.9, 0.12, 0.9),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 })
        );
        seatPad.position.y = 0.65;
        chairGroup.add(seatPad);

        const backrest = new THREE.Mesh(
          new THREE.BoxGeometry(0.9, 1.0, 0.12),
          new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 })
        );
        backrest.position.set(0, 1.18, -0.4);
        chairGroup.add(backrest);

        [
          [-0.36, -0.36],
          [0.36, -0.36],
          [-0.36, 0.36],
          [0.36, 0.36],
        ].forEach(([lx, lz]) => {
          const leg = new THREE.Mesh(
            new THREE.CylinderGeometry(0.04, 0.04, 0.65, 8),
            new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6 })
          );
          leg.position.set(lx, 0.325, lz);
          chairGroup.add(leg);
        });
        seatGroup.add(chairGroup);

        // Blood splatter (hidden until eliminated)
        const bloodGroup = new THREE.Group();
        const bloodSeat = new THREE.Mesh(
          new THREE.CircleGeometry(0.42, 20),
          new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0x450a0a, roughness: 0.25 })
        );
        bloodSeat.rotation.x = -Math.PI / 2;
        bloodSeat.position.set(0, 0.72, 0.04);
        bloodGroup.add(bloodSeat);

        const bloodFloor = new THREE.Mesh(
          new THREE.CircleGeometry(0.68, 24),
          new THREE.MeshStandardMaterial({ color: 0x7f1d1d, emissive: 0x450a0a, roughness: 0.2 })
        );
        bloodFloor.rotation.x = -Math.PI / 2;
        bloodFloor.position.set(0, 0.02, 0.15);
        bloodGroup.add(bloodFloor);
        bloodGroup.visible = false;
        seatGroup.add(bloodGroup);

        // Character mesh (hide our own head/torso in 1st-person so it doesn't block our camera!)
        const charGroup = new THREE.Group();
        if (!isMe) {
          const torso = new THREE.Mesh(
            new THREE.CylinderGeometry(0.27, 0.33, 0.85, 16),
            new THREE.MeshStandardMaterial({ color: accent, roughness: 0.55 })
          );
          torso.position.set(0, 1.15, -0.05);
          charGroup.add(torso);

          const head = new THREE.Mesh(
            new THREE.SphereGeometry(0.25, 20, 20),
            new THREE.MeshStandardMaterial({ color: 0xe2c7b0, roughness: 0.6 })
          );
          head.position.set(0, 1.78, -0.02);
          charGroup.add(head);

          [-0.08, 0.08].forEach((ex) => {
            const eye = new THREE.Mesh(
              new THREE.SphereGeometry(0.035, 8, 8),
              new THREE.MeshBasicMaterial({ color: p.isBot ? 0x38bdf8 : 0x0f172a })
            );
            eye.position.set(ex, 1.81, 0.21);
            charGroup.add(eye);
          });

          [-0.28, 0.28].forEach((ax) => {
            const arm = new THREE.Mesh(
              new THREE.CylinderGeometry(0.065, 0.055, 0.62, 10),
              new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6 })
            );
            arm.rotation.x = Math.PI / 2.6;
            arm.position.set(ax, 1.24, 0.32);
            charGroup.add(arm);
          });
        }

        // Player's 3D Tablet on table edge
        const isReveal = curRoom.status === 'round_result' || curRoom.status === 'finished';
        const line1 = isReveal ? 'SAYI' : p.picked ? 'HAZIR' : 'SEÇİYOR';
        const line2 = isReveal ? String(p.number ?? '-') : p.picked ? '✓' : '...';
        const glow = isReveal ? '#38bdf8' : p.picked ? '#34d399' : '#64748b';

        const tabletGroup = new THREE.Group();
        const tabletBody = new THREE.Mesh(
          new THREE.BoxGeometry(0.72, 0.045, 0.46),
          new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.3 })
        );
        tabletGroup.add(tabletBody);

        const tabletScreen = new THREE.Mesh(
          new THREE.PlaneGeometry(0.64, 0.38),
          new THREE.MeshBasicMaterial({ map: makeTabletTexture(line1, line2, glow) })
        );
        tabletScreen.rotation.x = -Math.PI / 2;
        tabletScreen.position.y = 0.026;
        tabletGroup.add(tabletScreen);

        tabletGroup.position.set(0, 1.15, 1.35);
        tabletGroup.rotation.x = 0.22;
        charGroup.add(tabletGroup);

        seatGroup.add(charGroup);

        if (!isMe) {
          const label = `${p.isBot ? '🤖 ' : ''}${p.name}`;
          const nameSprite = makeTextSprite(
            label,
            'rgba(15, 23, 42, 0.85)',
            '#ffffff',
            'rgba(148,163,184,0.45)'
          );
          nameSprite.position.set(0, 2.38, 0);
          seatGroup.add(nameSprite);
        }

        seatsGroup.add(seatGroup);

        seatObjects.set(p.socketId, {
          seatGroup,
          charGroup,
          bloodGroup,
          headWorld: new THREE.Vector3(sx, 1.8, sz),
          player: p,
          isMe,
        });
      });
    };

    // Drag to look around from your seat (1st-person head rotation)
    const onPointerDown = (e) => {
      lookRef.current.dragging = true;
      lookRef.current.lastX = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
      lookRef.current.lastY = e.clientY ?? e.touches?.[0]?.clientY ?? 0;
    };
    const onPointerMove = (e) => {
      if (!lookRef.current.dragging) return;
      const x = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
      const y = e.clientY ?? e.touches?.[0]?.clientY ?? 0;
      const dx = x - lookRef.current.lastX;
      const dy = y - lookRef.current.lastY;
      lookRef.current.lastX = x;
      lookRef.current.lastY = y;
      lookRef.current.targetYaw = Math.max(-1.35, Math.min(1.35, lookRef.current.targetYaw + dx * 0.005));
      lookRef.current.targetPitch = Math.max(-0.55, Math.min(0.45, lookRef.current.targetPitch + dy * 0.004));
    };
    const onPointerUp = () => {
      lookRef.current.dragging = false;
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const now = performance.now();
      const { room: curRoom, mySocketId: curMyId } = stateRef.current;

      if (curRoom) {
        const sig = JSON.stringify({
          r: curRoom.round,
          s: curRoom.status,
          p: (curRoom.players || []).map((x) => [x.socketId, x.picked, x.number, x.eliminated]),
        });
        if (sig !== lastRenderedSignature) {
          lastRenderedSignature = sig;
          rebuildSeats(curRoom, curMyId);

          const isReveal = curRoom.status === 'round_result' || curRoom.status === 'finished';
          if (isReveal && curRoom.average !== null && curRoom.target !== null) {
            const key = `${curRoom.round}:${curRoom.status}:${curRoom.lastEliminated?.socketId || ''}`;
            if (animRef.current.lastKey !== key) {
              animRef.current.lastKey = key;
              animRef.current.revealStart = now;
              animRef.current.namesShown = false;
              animRef.current.tensionPlayed = false;
              animRef.current.impactDone = false;

              beamGroup.visible = true;
              if (holoSprite) beamGroup.remove(holoSprite);
              holoSprite = makeCenterHoloSprite(
                curRoom.average,
                curRoom.target,
                curRoom.closestName || '-',
                curRoom.farthestName || '-',
                false // Phase 1: only average rises slowly first!
              );
              holoSprite.position.set(0, 1.15, 0);
              beamGroup.add(holoSprite);
            }
          } else {
            beamGroup.visible = false;
            knife.visible = false;
          }
        }

        // Timed Slow Staged Reveal:
        // 0.0s -> 2.2s : Light beam fades in, Ortalama slowly rises from table
        // 2.2s -> 4.3s : En Yakın & En Uzak appear + Tension Music starts + Head turns toward target
        // 4.3s -> 5.0s : Knife flies across table into farthest player's head
        // 5.0s+        : BAM! Impact sound + shake + blood burst + player vanishes!
        const isReveal = curRoom.status === 'round_result' || curRoom.status === 'finished';
        const elimId = curRoom.lastEliminated?.socketId;

        if (isReveal && beamGroup.visible && holoSprite) {
          const elapsed = (now - animRef.current.revealStart) / 1000;

          // Stage 1: Slow rise & light intensification (0 -> 2.2s)
          const riseT = Math.min(1, elapsed / 2.2);
          const easedRise = 1 - Math.pow(1 - riseT, 3);
          holoSprite.position.y = 1.15 + easedRise * 1.45;
          beamColumn.material.opacity = easedRise * 0.25;
          beamLight.intensity = easedRise * 28;

          // Stage 2: Show En Yakın & En Uzak + start Tension Music at 2.2s
          if (elapsed >= 2.2 && !animRef.current.namesShown) {
            animRef.current.namesShown = true;
            beamGroup.remove(holoSprite);
            holoSprite = makeCenterHoloSprite(
              curRoom.average,
              curRoom.target,
              curRoom.closestName || '-',
              curRoom.farthestName || '-',
              true
            );
            holoSprite.position.set(0, 2.6, 0);
            beamGroup.add(holoSprite);

            if (!animRef.current.tensionPlayed) {
              animRef.current.tensionPlayed = true;
              playTensionSequence();
            }
          }

          // Gently steer head toward target player during Stage 2-3 if not dragging
          if (elapsed >= 2.3 && elapsed < 5.4 && !lookRef.current.dragging && elimId) {
            const targetObj = seatObjects.get(elimId);
            if (targetObj && !targetObj.isMe) {
              const dir = new THREE.Vector3().subVectors(targetObj.headWorld, myEyePos);
              const desiredYaw = Math.atan2(-dir.x, -dir.z);
              lookRef.current.targetYaw += (desiredYaw - lookRef.current.targetYaw) * 0.04;
            }
          }

          // Stage 3 & 4: Knife throw (4.3s -> 5.0s) & BAM Impact (5.0s+)
          seatObjects.forEach((obj, sid) => {
            const isTarget = sid === elimId;
            if (obj.player.eliminated && !isTarget) {
              obj.charGroup.visible = false;
              obj.bloodGroup.visible = true;
            } else if (isTarget) {
              if (elapsed < 4.3) {
                obj.charGroup.visible = true;
                obj.bloodGroup.visible = false;
                knife.visible = false;
              } else if (elapsed < 5.0) {
                obj.charGroup.visible = true;
                obj.bloodGroup.visible = false;
                knife.visible = true;
                const kt = (elapsed - 4.3) / 0.7;
                const startPos = new THREE.Vector3(0, 2.9, 0);
                knife.position.lerpVectors(startPos, obj.headWorld, kt);
                knife.lookAt(obj.headWorld);
                knife.rotateZ(elapsed * 24);
              } else {
                // BAM!
                knife.visible = false;
                obj.charGroup.visible = false;
                obj.bloodGroup.visible = true;

                if (!animRef.current.impactDone) {
                  animRef.current.impactDone = true;
                  animRef.current.shakeUntil = now + 550;
                  playBamImpact();

                  for (let k = 0; k < 22; k++) {
                    const drop = new THREE.Mesh(
                      new THREE.SphereGeometry(0.055, 6, 6),
                      new THREE.MeshBasicMaterial({ color: 0xdc2626 })
                    );
                    drop.position.copy(obj.headWorld);
                    drop.userData.vel = new THREE.Vector3(
                      (Math.random() - 0.5) * 0.16,
                      Math.random() * 0.13 + 0.04,
                      (Math.random() - 0.5) * 0.16
                    );
                    drop.userData.life = 1.0;
                    particleGroup.add(drop);
                    bloodParticles.push(drop);
                  }
                }
              }
            } else {
              obj.charGroup.visible = true;
              obj.bloodGroup.visible = false;
            }
          });
        } else {
          // Picking phase: ensure previously eliminated stay vanished
          seatObjects.forEach((obj) => {
            if (obj.player.eliminated) {
              obj.charGroup.visible = false;
              obj.bloodGroup.visible = true;
            } else {
              obj.charGroup.visible = true;
              obj.bloodGroup.visible = false;
            }
          });
        }
      }

      // Animate blood droplets
      for (let i = bloodParticles.length - 1; i >= 0; i--) {
        const p = bloodParticles[i];
        p.position.add(p.userData.vel);
        p.userData.vel.y -= 0.008;
        p.userData.life -= 0.022;
        p.scale.setScalar(Math.max(0.01, p.userData.life));
        if (p.position.y < 0.02 || p.userData.life <= 0) {
          particleGroup.remove(p);
          bloodParticles.splice(i, 1);
        }
      }

      // First-Person Camera seated at myEyePos looking across table
      lookRef.current.yaw += (lookRef.current.targetYaw - lookRef.current.yaw) * 0.1;
      lookRef.current.pitch += (lookRef.current.targetPitch - lookRef.current.pitch) * 0.1;

      let camX = myEyePos.x;
      let camY = myEyePos.y;
      let camZ = myEyePos.z;

      if (now < animRef.current.shakeUntil) {
        camX += (Math.random() - 0.5) * 0.25;
        camY += (Math.random() - 0.5) * 0.22;
        camZ += (Math.random() - 0.5) * 0.25;
      }

      camera.position.set(camX, camY, camZ);
      const lookDir = new THREE.Vector3(
        -Math.sin(lookRef.current.yaw) * Math.cos(lookRef.current.pitch),
        Math.sin(lookRef.current.pitch),
        -Math.cos(lookRef.current.yaw) * Math.cos(lookRef.current.pitch)
      );
      camera.lookAt(camX + lookDir.x * 5, camY + lookDir.y * 5, camZ + lookDir.z * 5);

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
  }, []);

  return (
    <div
      ref={mountRef}
      className="w-full h-full touch-none cursor-grab active:cursor-grabbing"
    />
  );
}
