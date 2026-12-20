import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

const SEAT_COLORS = [0xf43f5e, 0x06b6d4, 0x10b981, 0xf59e0b, 0xa855f7, 0xec4899, 0x3b82f6, 0x84cc16];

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
  sprite.scale.set(2.2, 0.55, 1);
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

function makeCenterHoloSprite(avg, target, closestName, farthestName) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 340;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = 'rgba(10, 15, 35, 0.88)';
  ctx.beginPath();
  ctx.roundRect(14, 14, 612, 312, 32);
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 5;
  ctx.stroke();

  ctx.fillStyle = '#7dd3fc';
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ORTALAMA IŞIĞI', 320, 58);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 48px monospace';
  ctx.fillText(`ORT: ${avg.toFixed(1)}   |   2/3: ${target.toFixed(1)}`, 320, 125);

  ctx.fillStyle = '#34d399';
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.fillText(`✓ En Yakın: ${closestName}`, 320, 200);

  ctx.fillStyle = '#f87171';
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.fillText(`☠ En Uzak: ${farthestName}`, 320, 260);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(4.2, 2.25, 1);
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

  // Track orbit drag angle
  const orbitRef = useRef({ yaw: 0, targetYaw: 0, dragging: false, lastX: 0 });

  // Track knife animation per round
  const animRef = useRef({
    lastKey: null,
    knifeStartTime: 0,
    impactDone: false,
    shakeUntil: 0,
    vanishedIds: new Set(),
  });

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05030a);
    scene.fog = new THREE.FogExp2(0x05030a, 0.042);

    const camera = new THREE.PerspectiveCamera(
      48,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(0, 6.2, 9.2);
    camera.lookAt(0, 1.0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lights
    const ambient = new THREE.AmbientLight(0x94a3b8, 0.55);
    scene.add(ambient);

    const overhead = new THREE.SpotLight(0xffffff, 85, 25, Math.PI / 3.2, 0.5, 1.2);
    overhead.position.set(0, 9.5, 0);
    overhead.castShadow = true;
    scene.add(overhead);

    const rimRed = new THREE.PointLight(0xdc2626, 14, 18);
    rimRed.position.set(-6, 4, -5);
    scene.add(rimRed);

    const rimCyan = new THREE.PointLight(0x06b6d4, 14, 18);
    rimCyan.position.set(6, 4, 5);
    scene.add(rimCyan);

    // Floor
    const floorGeo = new THREE.CircleGeometry(16, 48);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b0a12, roughness: 0.9, metalness: 0.1 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    // Center Table
    const tableGroup = new THREE.Group();
    const tableTop = new THREE.Mesh(
      new THREE.CylinderGeometry(3.15, 3.15, 0.22, 48),
      new THREE.MeshStandardMaterial({ color: 0x1b1224, roughness: 0.35, metalness: 0.3 })
    );
    tableTop.position.y = 1.05;
    tableTop.castShadow = true;
    tableTop.receiveShadow = true;
    tableGroup.add(tableTop);

    const tableRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.95, 0.045, 12, 64),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 1.4 })
    );
    tableRing.rotation.x = Math.PI / 2;
    tableRing.position.y = 1.17;
    tableGroup.add(tableRing);

    const tableLeg = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 0.75, 1.05, 24),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6, metalness: 0.5 })
    );
    tableLeg.position.y = 0.52;
    tableGroup.add(tableLeg);
    scene.add(tableGroup);

    // Dynamic layers
    const seatsGroup = new THREE.Group();
    scene.add(seatsGroup);

    const beamGroup = new THREE.Group();
    scene.add(beamGroup);

    const beamColumn = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 1.45, 5.5, 32, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    beamColumn.position.y = 3.9;
    beamGroup.add(beamColumn);

    const beamLight = new THREE.PointLight(0x7dd3fc, 25, 12);
    beamLight.position.set(0, 2.5, 0);
    beamGroup.add(beamLight);
    beamGroup.visible = false;

    let holoSprite = null;
    const knife = buildKnifeMesh();
    knife.visible = false;
    scene.add(knife);

    // Blood particles on impact
    const bloodParticles = [];
    const particleGroup = new THREE.Group();
    scene.add(particleGroup);

    let lastRenderedSignature = '';
    const seatObjects = new Map();

    const rebuildSeats = (curRoom, curMyId) => {
      seatsGroup.clear();
      seatObjects.clear();

      const players = curRoom.players || [];
      const count = Math.max(1, players.length);
      const myIdx = Math.max(0, players.findIndex((p) => p.socketId === curMyId));

      players.forEach((p, i) => {
        // Rotate so current user sits in front (nearest camera at angle 0 -> z+)
        const relIdx = (i - myIdx + count) % count;
        const angle = (relIdx / count) * Math.PI * 2;
        const radius = 4.35;
        const sx = Math.sin(angle) * radius;
        const sz = Math.cos(angle) * radius;

        const seatGroup = new THREE.Group();
        seatGroup.position.set(sx, 0, sz);
        seatGroup.lookAt(0, 0, 0);

        const accent = SEAT_COLORS[i % SEAT_COLORS.length];

        // Chair
        const chairGroup = new THREE.Group();
        const seatPad = new THREE.Mesh(
          new THREE.BoxGeometry(0.95, 0.12, 0.95),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 })
        );
        seatPad.position.y = 0.65;
        chairGroup.add(seatPad);

        const backrest = new THREE.Mesh(
          new THREE.BoxGeometry(0.95, 1.05, 0.12),
          new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 })
        );
        backrest.position.set(0, 1.2, -0.42);
        chairGroup.add(backrest);

        [
          [-0.38, -0.38],
          [0.38, -0.38],
          [-0.38, 0.38],
          [0.38, 0.38],
        ].forEach(([lx, lz]) => {
          const leg = new THREE.Mesh(
            new THREE.CylinderGeometry(0.045, 0.045, 0.65, 8),
            new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6 })
          );
          leg.position.set(lx, 0.325, lz);
          chairGroup.add(leg);
        });
        seatGroup.add(chairGroup);

        // Blood splatter on empty chair (hidden until eliminated)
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

        // Character Body + Head + Arms + Tablet
        const charGroup = new THREE.Group();
        const torso = new THREE.Mesh(
          new THREE.CylinderGeometry(0.28, 0.34, 0.85, 16),
          new THREE.MeshStandardMaterial({ color: accent, roughness: 0.55 })
        );
        torso.position.set(0, 1.15, -0.05);
        charGroup.add(torso);

        const head = new THREE.Mesh(
          new THREE.SphereGeometry(0.26, 20, 20),
          new THREE.MeshStandardMaterial({ color: 0xe2c7b0, roughness: 0.6 })
        );
        head.position.set(0, 1.78, -0.02);
        charGroup.add(head);

        // Glowing eyes facing table
        [-0.085, 0.085].forEach((ex) => {
          const eye = new THREE.Mesh(
            new THREE.SphereGeometry(0.035, 8, 8),
            new THREE.MeshBasicMaterial({ color: p.isBot ? 0x38bdf8 : 0x0f172a })
          );
          eye.position.set(ex, 1.81, 0.21);
          charGroup.add(eye);
        });

        // Arms reaching to tablet
        [-0.3, 0.3].forEach((ax) => {
          const arm = new THREE.Mesh(
            new THREE.CylinderGeometry(0.07, 0.06, 0.65, 10),
            new THREE.MeshStandardMaterial({ color: accent, roughness: 0.6 })
          );
          arm.rotation.x = Math.PI / 2.6;
          arm.position.set(ax, 1.25, 0.32);
          charGroup.add(arm);
        });

        // Player's 3D Tablet on table edge
        const isReveal = curRoom.status === 'round_result' || curRoom.status === 'finished';
        const line1 = isReveal ? 'SAYI' : p.picked ? 'HAZIR' : 'SEÇİYOR';
        const line2 = isReveal ? String(p.number ?? '-') : p.picked ? '✓' : '...';
        const glow = isReveal ? '#38bdf8' : p.picked ? '#34d399' : '#64748b';

        const tabletGroup = new THREE.Group();
        const tabletBody = new THREE.Mesh(
          new THREE.BoxGeometry(0.76, 0.05, 0.5),
          new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.3 })
        );
        tabletGroup.add(tabletBody);

        const tabletScreen = new THREE.Mesh(
          new THREE.PlaneGeometry(0.68, 0.42),
          new THREE.MeshBasicMaterial({ map: makeTabletTexture(line1, line2, glow) })
        );
        tabletScreen.rotation.x = -Math.PI / 2;
        tabletScreen.position.y = 0.028;
        tabletGroup.add(tabletScreen);

        tabletGroup.position.set(0, 1.22, 1.15);
        tabletGroup.rotation.x = 0.28;
        charGroup.add(tabletGroup);

        seatGroup.add(charGroup);

        // Nameplate sprite
        const isMe = p.socketId === curMyId;
        const label = `${p.isBot ? '🤖 ' : ''}${p.name}${isMe ? ' (Sen)' : ''}`;
        const nameSprite = makeTextSprite(
          label,
          isMe ? 'rgba(6, 78, 59, 0.9)' : 'rgba(15, 23, 42, 0.85)',
          '#ffffff',
          isMe ? '#34d399' : 'rgba(148,163,184,0.45)'
        );
        nameSprite.position.set(0, 2.45, 0);
        seatGroup.add(nameSprite);

        seatsGroup.add(seatGroup);

        // World head position for knife targeting
        const headWorld = new THREE.Vector3(sx, 1.82, sz);
        seatObjects.set(p.socketId, {
          seatGroup,
          charGroup,
          bloodGroup,
          nameSprite,
          headWorld,
          player: p,
        });
      });
    };

    // Touch / Mouse drag to orbit camera around table
    const onPointerDown = (e) => {
      orbitRef.current.dragging = true;
      orbitRef.current.lastX = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
    };
    const onPointerMove = (e) => {
      if (!orbitRef.current.dragging) return;
      const x = e.clientX ?? e.touches?.[0]?.clientX ?? 0;
      const dx = x - orbitRef.current.lastX;
      orbitRef.current.lastX = x;
      orbitRef.current.targetYaw -= dx * 0.008;
    };
    const onPointerUp = () => {
      orbitRef.current.dragging = false;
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
    const clock = new THREE.Clock();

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

          // Update center light beam & hologram
          const isReveal = curRoom.status === 'round_result' || curRoom.status === 'finished';
          if (isReveal && curRoom.average !== null && curRoom.target !== null) {
            beamGroup.visible = true;
            if (holoSprite) beamGroup.remove(holoSprite);
            holoSprite = makeCenterHoloSprite(
              curRoom.average,
              curRoom.target,
              curRoom.closestName || '-',
              curRoom.farthestName || '-'
            );
            holoSprite.position.set(0, 2.55, 0);
            beamGroup.add(holoSprite);
          } else {
            beamGroup.visible = false;
          }

          // Trigger knife throw if new elimination occurred this round
          if (isReveal && curRoom.lastEliminated?.socketId) {
            const key = `${curRoom.round}:${curRoom.lastEliminated.socketId}`;
            if (animRef.current.lastKey !== key) {
              animRef.current.lastKey = key;
              animRef.current.knifeStartTime = now;
              animRef.current.impactDone = false;
            }
          } else if (curRoom.status === 'picking') {
            animRef.current.impactDone = false;
            knife.visible = false;
          }
        }

        // Update eliminated / knife animation
        const isReveal = curRoom.status === 'round_result' || curRoom.status === 'finished';
        const elimId = curRoom.lastEliminated?.socketId;

        seatObjects.forEach((obj, sid) => {
          const isCurrentTarget = isReveal && sid === elimId;
          if (obj.player.eliminated && !isCurrentTarget) {
            obj.charGroup.visible = false;
            obj.bloodGroup.visible = true;
          } else if (isCurrentTarget) {
            const elapsed = (now - animRef.current.knifeStartTime) / 1000;
            if (elapsed < 0.65) {
              // Knife flying from center above table into target's head
              obj.charGroup.visible = true;
              obj.bloodGroup.visible = false;
              knife.visible = true;
              const t = Math.min(1, elapsed / 0.65);
              const startPos = new THREE.Vector3(0, 3.2, 0);
              const targetPos = obj.headWorld;
              knife.position.lerpVectors(startPos, targetPos, t);
              knife.lookAt(targetPos);
              knife.rotateZ(elapsed * 22);
            } else {
              // Impact! Character vanishes, leaving only blood on chair!
              knife.visible = false;
              obj.charGroup.visible = false;
              obj.bloodGroup.visible = true;

              if (!animRef.current.impactDone) {
                animRef.current.impactDone = true;
                animRef.current.shakeUntil = now + 500;
                // Spawn 3D blood droplets
                for (let k = 0; k < 18; k++) {
                  const drop = new THREE.Mesh(
                    new THREE.SphereGeometry(0.055, 6, 6),
                    new THREE.MeshBasicMaterial({ color: 0xdc2626 })
                  );
                  drop.position.copy(obj.headWorld);
                  drop.userData.vel = new THREE.Vector3(
                    (Math.random() - 0.5) * 0.14,
                    Math.random() * 0.12 + 0.04,
                    (Math.random() - 0.5) * 0.14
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
      }

      // Animate blood particles
      for (let i = bloodParticles.length - 1; i >= 0; i--) {
        const p = bloodParticles[i];
        p.position.add(p.userData.vel);
        p.userData.vel.y -= 0.008;
        p.userData.life -= 0.025;
        p.scale.setScalar(Math.max(0.01, p.userData.life));
        if (p.position.y < 0.02 || p.userData.life <= 0) {
          particleGroup.remove(p);
          bloodParticles.splice(i, 1);
        }
      }

      // Hologram gentle float
      if (beamGroup.visible && holoSprite) {
        holoSprite.position.y = 2.65 + Math.sin(clock.getElapsedTime() * 2.4) * 0.1;
      }

      // Smooth orbit + impact camera shake
      orbitRef.current.yaw += (orbitRef.current.targetYaw - orbitRef.current.yaw) * 0.08;
      const r = 9.0;
      let cx = Math.sin(orbitRef.current.yaw) * r;
      let cz = Math.cos(orbitRef.current.yaw) * r;
      let cy = 5.9;

      if (now < animRef.current.shakeUntil) {
        cx += (Math.random() - 0.5) * 0.45;
        cy += (Math.random() - 0.5) * 0.35;
        cz += (Math.random() - 0.5) * 0.45;
      }

      camera.position.set(cx, cy, cz);
      camera.lookAt(0, 1.35, 0);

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
