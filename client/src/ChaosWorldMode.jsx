import React, { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {
  ArrowLeft,
  RotateCcw,
  Send,
  Users,
  Sparkles,
  Clock,
  AlertCircle,
  Zap,
} from 'lucide-react';
import { buildChaosModel, buildPlayerMesh } from './chaosModels';

const QUICK_IDEAS = [
  'Gökyüzünden dev inek düşsün',
  'Bir sürü penguen gelsin',
  'Arabalar uçsun',
  'Dev bir ev yürümeye başlasın',
  'Her yer su olsun',
  'Yer çekimi kapansın',
];

export default function ChaosWorldMode({ username = '', color = '#38bdf8', onBack }) {
  const mountRef = useRef(null);
  const socketRef = useRef(null);

  const [worldState, setWorldState] = useState(null);
  const [promptText, setPromptText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [now, setNow] = useState(Date.now());
  const [isPointerLocked, setIsPointerLocked] = useState(false);

  // Refs synced into the Three.js / cannon-es loop
  const stateRef = useRef(null);
  stateRef.current = worldState;

  const myIdRef = useRef(null);
  const keysRef = useRef({});
  const joyRef = useRef({ dx: 0, dy: 0 });
  const jumpQueuedRef = useRef(false);
  const isTypingRef = useRef(false);

  const lookRef = useRef({
    yaw: 0,
    pitch: -0.25,
    dragging: false,
    lastX: 0,
    lastY: 0,
  });

  // Live 1s/200ms UI clock for countdowns
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  // Setup Three.js + cannon-es + Socket.IO
  useEffect(() => {
    const serverUrl =
      window.location.hostname === 'localhost'
        ? 'http://localhost:3001'
        : window.location.origin;

    const socket = io(serverUrl, { transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    const container = mountRef.current;
    if (!container) return;

    // 1. THREE.JS SCENE
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#7dd3fc');
    scene.fog = new THREE.Fog('#7dd3fc', 35, 115);

    const camera = new THREE.PerspectiveCamera(
      65,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.1,
      200
    );

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lighting
    const hemi = new THREE.HemisphereLight(0xffffff, 0x334155, 0.75);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffffff, 1.35);
    sun.position.set(28, 45, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 5;
    sun.shadow.camera.far = 130;
    sun.shadow.camera.left = -50;
    sun.shadow.camera.right = 50;
    sun.shadow.camera.top = 50;
    sun.shadow.camera.bottom = -50;
    scene.add(sun);

    // Ground (starts completely clean & wide)
    const groundMat = new THREE.MeshStandardMaterial({
      color: 0x4ade80,
      roughness: 0.85,
      metalness: 0.05,
    });
    const groundMesh = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.receiveShadow = true;
    scene.add(groundMesh);

    const gridHelper = new THREE.GridHelper(240, 60, 0x166534, 0x15803d);
    gridHelper.position.y = 0.02;
    gridHelper.material.opacity = 0.25;
    gridHelper.material.transparent = true;
    scene.add(gridHelper);

    // Water plane (hidden below floor until "Her yer su olsun")
    const waterMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 240, 24, 24),
      new THREE.MeshStandardMaterial({
        color: 0x0284c7,
        transparent: true,
        opacity: 0.72,
        roughness: 0.15,
        metalness: 0.3,
      })
    );
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.y = -10;
    scene.add(waterMesh);

    // 2. CANNON-ES PHYSICS WORLD
    const physWorld = new CANNON.World({
      gravity: new CANNON.Vec3(0, -18, 0),
    });
    physWorld.broadphase = new CANNON.SAPBroadphase(physWorld);

    const defaultMat = new CANNON.Material('default');
    const groundPhysMat = new CANNON.Material('ground');
    const contactMat = new CANNON.ContactMaterial(groundPhysMat, defaultMat, {
      friction: 0.4,
      restitution: 0.35,
    });
    physWorld.addContactMaterial(contactMat);

    const groundBody = new CANNON.Body({
      type: CANNON.Body.STATIC,
      material: groundPhysMat,
      shape: new CANNON.Plane(),
    });
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    physWorld.addBody(groundBody);

    // Local Player Physics Body (sphere so movement glides smoothly & pushes objects)
    const localPlayerBody = new CANNON.Body({
      mass: 5,
      material: defaultMat,
      shape: new CANNON.Sphere(0.65),
      position: new CANNON.Vec3(0, 2, 5),
      linearDamping: 0.25,
      angularDamping: 0.9,
    });
    physWorld.addBody(localPlayerBody);

    // Entity & Remote Player Maps
    const entityMap = new Map(); // id -> { mesh, body, spec }
    const remotePlayers = new Map(); // socketId -> { mesh, targetPos, targetRy }
    const myMesh = buildPlayerMesh(username || 'Sen', color);
    scene.add(myMesh);

    const syncEntities = (entitiesList) => {
      const incomingIds = new Set(entitiesList.map((e) => e.id));
      // Remove missing (e.g. after world reset)
      entityMap.forEach((obj, id) => {
        if (!incomingIds.has(id)) {
          scene.remove(obj.mesh);
          physWorld.removeBody(obj.body);
          entityMap.delete(id);
        }
      });

      // Add new entities
      entitiesList.forEach((ent) => {
        if (entityMap.has(ent.id)) {
          entityMap.get(ent.id).spec = ent;
          return;
        }
        const mesh = buildChaosModel(ent);
        const [hx, hy, hz] = mesh.userData.halfExtents || [0.7, 0.7, 0.7];
        const shape =
          mesh.userData.shape === 'sphere'
            ? new CANNON.Sphere(hx)
            : new CANNON.Box(new CANNON.Vec3(hx, hy, hz));

        const body = new CANNON.Body({
          mass: ent.mass || 4,
          material: defaultMat,
          shape,
          position: new CANNON.Vec3(ent.x, ent.y, ent.z),
          linearDamping: 0.15,
          angularDamping: 0.25,
        });
        body.velocity.set(ent.vx || 0, ent.vy || 0, ent.vz || 0);
        physWorld.addBody(body);
        scene.add(mesh);
        entityMap.set(ent.id, { mesh, body, spec: ent });
      });
    };

    // Socket Events
    socket.on('connect', () => {
      myIdRef.current = socket.id;
      socket.emit('chaos:join', { name: username || 'Kaotik', color });
    });

    socket.on('chaos:state', (nextState) => {
      setWorldState(nextState);
      syncEntities(nextState.entities || []);

      // Sync remote players
      const activeIds = new Set((nextState.players || []).map((p) => p.socketId));
      remotePlayers.forEach((rp, sid) => {
        if (!activeIds.has(sid)) {
          scene.remove(rp.mesh);
          remotePlayers.delete(sid);
        }
      });
      (nextState.players || []).forEach((p) => {
        if (p.socketId === socket.id) return;
        if (!remotePlayers.has(p.socketId)) {
          const m = buildPlayerMesh(p.name, p.color);
          m.position.set(p.x, p.y, p.z);
          scene.add(m);
          remotePlayers.set(p.socketId, {
            mesh: m,
            targetPos: new THREE.Vector3(p.x, p.y, p.z),
            targetRy: p.ry || 0,
          });
        }
      });
    });

    socket.on('chaos:spawn', (newEnts) => {
      if (Array.isArray(newEnts)) {
        newEnts.forEach((ent) => {
          if (!entityMap.has(ent.id)) {
            syncEntities([...Array.from(entityMap.values()).map((v) => v.spec), ent]);
          }
        });
      }
    });

    socket.on('chaos:playerMoved', ({ socketId, x, y, z, ry }) => {
      const rp = remotePlayers.get(socketId);
      if (rp) {
        rp.targetPos.set(x, y, z);
        rp.targetRy = ry || 0;
      }
    });

    socket.on('chaos:error', (msg) => {
      setErrorMsg(msg);
      setTimeout(() => setErrorMsg(''), 4000);
    });

    // Input handlers (WASD + Space + Mouse Look)
    const onKeyDown = (e) => {
      if (isTypingRef.current) return;
      keysRef.current[e.code] = true;
      if (e.code === 'Space') {
        jumpQueuedRef.current = true;
      }
    };
    const onKeyUp = (e) => {
      keysRef.current[e.code] = false;
    };

    const onPointerLockChange = () => {
      setIsPointerLocked(document.pointerLockElement === renderer.domElement);
    };

    const onMouseDown = (e) => {
      if (e.target !== renderer.domElement) return;
      lookRef.current.dragging = true;
      lookRef.current.lastX = e.clientX;
      lookRef.current.lastY = e.clientY;
    };
    const onMouseMove = (e) => {
      if (document.pointerLockElement === renderer.domElement) {
        lookRef.current.yaw -= e.movementX * 0.0028;
        lookRef.current.pitch = Math.max(-1.1, Math.min(0.65, lookRef.current.pitch - e.movementY * 0.0028));
      } else if (lookRef.current.dragging) {
        const dx = e.clientX - lookRef.current.lastX;
        const dy = e.clientY - lookRef.current.lastY;
        lookRef.current.lastX = e.clientX;
        lookRef.current.lastY = e.clientY;
        lookRef.current.yaw -= dx * 0.005;
        lookRef.current.pitch = Math.max(-1.1, Math.min(0.65, lookRef.current.pitch - dy * 0.005));
      }
    };
    const onMouseUp = () => {
      lookRef.current.dragging = false;
    };

    const onTouchStartLook = (e) => {
      if (e.target !== renderer.domElement || e.touches.length !== 1) return;
      lookRef.current.dragging = true;
      lookRef.current.lastX = e.touches[0].clientX;
      lookRef.current.lastY = e.touches[0].clientY;
    };
    const onTouchMoveLook = (e) => {
      if (!lookRef.current.dragging || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - lookRef.current.lastX;
      const dy = e.touches[0].clientY - lookRef.current.lastY;
      lookRef.current.lastX = e.touches[0].clientX;
      lookRef.current.lastY = e.touches[0].clientY;
      lookRef.current.targetYaw = lookRef.current.yaw;
      lookRef.current.yaw -= dx * 0.006;
      lookRef.current.pitch = Math.max(-1.1, Math.min(0.65, lookRef.current.pitch - dy * 0.006));
    };
    const onTouchEndLook = () => {
      lookRef.current.dragging = false;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    renderer.domElement.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    renderer.domElement.addEventListener('touchstart', onTouchStartLook, { passive: true });
    renderer.domElement.addEventListener('touchmove', onTouchMoveLook, { passive: true });
    renderer.domElement.addEventListener('touchend', onTouchEndLook);

    const onResize = () => {
      if (!container) return;
      camera.aspect = container.clientWidth / Math.max(1, container.clientHeight);
      camera.updateProjectionMatrix();
      renderer.setSize(container.clientWidth, container.clientHeight);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    let lastTime = performance.now();
    let lastNetEmit = 0;
    let camRoll = 0;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const nowMs = performance.now();
      const dt = Math.min(0.05, (nowMs - lastTime) / 1000);
      lastTime = nowMs;
      const tSec = nowMs / 1000;

      const flags = stateRef.current?.worldFlags || {};

      // Apply world flags dynamically
      physWorld.gravity.set(0, flags.gravity ?? -18, 0);
      contactMat.friction = flags.iceMode ? 0.02 : 0.4;
      groundMat.color.set(flags.iceMode ? '#bae6fd' : '#4ade80');
      groundMat.roughness = flags.iceMode ? 0.1 : 0.85;

      // Sky color or Disco mode
      if (flags.discoSky) {
        const hue = (tSec * 0.35) % 1;
        const discoCol = new THREE.Color().setHSL(hue, 0.75, 0.55);
        scene.background.copy(discoCol);
        scene.fog.color.copy(discoCol);
      } else {
        const sky = new THREE.Color(flags.skyColor || '#7dd3fc');
        scene.background.lerp(sky, 0.06);
        scene.fog.color.lerp(sky, 0.06);
      }

      // Water rise animation
      const targetWaterY = flags.waterLevel ?? -10;
      waterMesh.position.y += (targetWaterY - waterMesh.position.y) * 0.04;

      // Local player WASD movement
      const k = keysRef.current;
      let moveForward = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) + joyRef.current.dy;
      let moveRight = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + joyRef.current.dx;

      const speed = 10.5;
      const sinY = Math.sin(lookRef.current.yaw);
      const cosY = Math.cos(lookRef.current.yaw);

      if (Math.abs(moveForward) > 0.05 || Math.abs(moveRight) > 0.05) {
        const vx = (-sinY * moveForward + cosY * moveRight) * speed;
        const vz = (-cosY * moveForward - sinY * moveRight) * speed;
        localPlayerBody.velocity.x = vx;
        localPlayerBody.velocity.z = vz;
      }

      // Jump
      const onGround = localPlayerBody.position.y <= 0.85 * (flags.playerScale || 1) + 0.25 || waterMesh.position.y > 0;
      if (jumpQueuedRef.current) {
        jumpQueuedRef.current = false;
        if (onGround) {
          localPlayerBody.velocity.y = 10.5;
        }
      }

      // Buoyancy in water
      if (waterMesh.position.y > -2 && localPlayerBody.position.y < waterMesh.position.y) {
        localPlayerBody.applyForce(new CANNON.Vec3(0, 140, 0), localPlayerBody.position);
      }

      // Update spawned entities physics & behaviors
      entityMap.forEach(({ mesh, body, spec }) => {
        if (spec.flying) {
          const targetY = 6 + Math.sin(tSec * 2 + body.position.x * 0.2) * 2.5;
          body.velocity.y += (targetY - body.position.y) * 0.12;
          body.velocity.x += Math.cos(tSec * 0.8 + body.id) * 0.08;
          body.velocity.z += Math.sin(tSec * 0.8 + body.id) * 0.08;
        }
        if (spec.walking && body.position.y < 3.5) {
          const walkAngle = tSec * 0.6 + body.id;
          body.velocity.x += Math.cos(walkAngle) * 0.12;
          body.velocity.z += Math.sin(walkAngle) * 0.12;
          (mesh.userData.legs || []).forEach((leg, li) => {
            leg.rotation.x = Math.sin(tSec * 7 + li * Math.PI) * 0.45;
          });
        }
        if (spec.bouncy && body.position.y < 1.3 && Math.abs(body.velocity.y) < 1.5) {
          body.velocity.y = 8.5;
        }
        if (waterMesh.position.y > -2 && body.position.y < waterMesh.position.y) {
          body.applyForce(new CANNON.Vec3(0, body.mass * 26, 0), body.position);
        }
      });

      // Step physics
      physWorld.step(1 / 60, dt, 3);

      // Sync Three.js meshes from cannon bodies
      entityMap.forEach(({ mesh, body }) => {
        mesh.position.copy(body.position);
        mesh.quaternion.copy(body.quaternion);
        if (body.position.y < -15 || body.position.y > 90) {
          body.position.set((Math.random() - 0.5) * 15, 12, (Math.random() - 0.5) * 15);
          body.velocity.set(0, 0, 0);
        }
      });

      // Sync local player mesh & camera
      const pScale = flags.playerScale || 1.0;
      myMesh.scale.setScalar(pScale);
      myMesh.position.set(
        localPlayerBody.position.x,
        localPlayerBody.position.y - 0.65,
        localPlayerBody.position.z
      );
      myMesh.rotation.y = lookRef.current.yaw;

      const isMoving =
        Math.hypot(localPlayerBody.velocity.x, localPlayerBody.velocity.z) > 1.2;
      (myMesh.userData.legs || []).forEach((leg, li) => {
        leg.rotation.x = isMoving ? Math.sin(tSec * 10 + li * Math.PI) * 0.55 : 0;
      });

      // Interpolate remote players
      remotePlayers.forEach((rp) => {
        rp.mesh.scale.setScalar(pScale);
        rp.mesh.position.lerp(rp.targetPos, 0.2);
        rp.mesh.rotation.y += (rp.targetRy - rp.mesh.rotation.y) * 0.2;
      });

      // Emit local player position at ~20Hz
      if (nowMs - lastNetEmit > 50) {
        lastNetEmit = nowMs;
        socket.emit('chaos:move', {
          x: myMesh.position.x,
          y: myMesh.position.y,
          z: myMesh.position.z,
          ry: myMesh.rotation.y,
        });
      }

      // 3rd-person smooth follow camera behind player
      const camDist = 6.5 * Math.max(1, pScale * 0.75);
      const camTarget = new THREE.Vector3(
        myMesh.position.x,
        myMesh.position.y + 1.8 * pScale,
        myMesh.position.z
      );
      const cx = camTarget.x + Math.sin(lookRef.current.yaw) * Math.cos(lookRef.current.pitch) * camDist;
      const cy = Math.max(0.8, camTarget.y - Math.sin(lookRef.current.pitch) * camDist);
      const cz = camTarget.z + Math.cos(lookRef.current.yaw) * Math.cos(lookRef.current.pitch) * camDist;

      camera.position.set(cx, cy, cz);
      camera.lookAt(camTarget);

      // Upside-down world camera roll
      const targetRoll = flags.inverted ? Math.PI : 0;
      camRoll += (targetRoll - camRoll) * 0.08;
      camera.rotateZ(camRoll);

      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      renderer.domElement.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      renderer.domElement.removeEventListener('touchstart', onTouchStartLook);
      renderer.domElement.removeEventListener('touchmove', onTouchMoveLook);
      renderer.domElement.removeEventListener('touchend', onTouchEndLook);
      window.removeEventListener('resize', onResize);
      socket.emit('chaos:leave');
      socket.disconnect();
      renderer.dispose();
    };
  }, [username, color]);

  const handleSubmitPrompt = (e) => {
    e.preventDefault();
    if (!promptText.trim()) return;
    socketRef.current?.emit('chaos:prompt', { text: promptText.trim() });
    setPromptText('');
  };

  const handleResetWorld = () => {
    socketRef.current?.emit('chaos:reset');
  };

  const players = worldState?.players || [];
  const turn = worldState?.turn || {};
  const isMyTurn = turn.currentPlayerId && turn.currentPlayerId === myIdRef.current;
  const turnSecs = turn.deadline ? Math.max(0, Math.ceil((turn.deadline - now) / 1000)) : 15;
  const randomSecs = worldState?.nextRandomEventAt
    ? Math.max(0, Math.ceil((worldState.nextRandomEventAt - now) / 1000))
    : 60;
  const events = worldState?.events || [];

  return (
    <div className="fixed inset-0 bg-slate-950 text-white overflow-hidden select-none">
      {/* 3D WebGL Canvas */}
      <div
        ref={mountRef}
        onDoubleClick={() => mountRef.current?.querySelector('canvas')?.requestPointerLock?.()}
        className="absolute inset-0 z-0 cursor-crosshair"
      />

      {/* TOP BAR HUD */}
      <div className="pointer-events-none fixed top-0 inset-x-0 p-3 flex flex-wrap items-center justify-between gap-2 z-20">
        <div className="pointer-events-auto flex items-center gap-2 flex-wrap">
          <button
            onClick={onBack}
            className="px-3 py-1.5 rounded-xl bg-slate-950/85 hover:bg-slate-900 border border-slate-700/80 text-xs font-bold flex items-center gap-1.5 backdrop-blur"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Menü
          </button>

          <div className="px-3 py-1.5 rounded-xl bg-slate-950/85 border border-cyan-500/40 text-xs font-black flex items-center gap-2 backdrop-blur">
            <Clock className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              Sıra:{' '}
              <span className={isMyTurn ? 'text-emerald-400' : 'text-amber-300'}>
                {isMyTurn ? 'SENDE!' : turn.currentPlayerName || '...'}
              </span>
            </span>
            <span className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-white">
              {turnSecs}s
            </span>
          </div>

          <div className="px-3 py-1.5 rounded-xl bg-slate-950/85 border border-purple-500/40 text-xs font-bold flex items-center gap-1.5 backdrop-blur">
            <Zap className="w-3.5 h-3.5 text-purple-400" />
            <span>Rastgele Olay: {randomSecs}s</span>
          </div>

          <div className="px-3 py-1.5 rounded-xl bg-slate-950/85 border border-slate-700 text-xs font-bold flex items-center gap-1.5 backdrop-blur">
            <Users className="w-3.5 h-3.5 text-emerald-400" />
            <span>{players.length} Oyuncu</span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            onClick={handleResetWorld}
            className="px-3 py-1.5 rounded-xl bg-slate-950/85 hover:bg-red-950/80 border border-slate-700 hover:border-red-500/60 text-xs font-bold flex items-center gap-1.5 backdrop-blur transition"
          >
            <RotateCcw className="w-3.5 h-3.5 text-rose-400" /> Dünyayı Sıfırla
          </button>
        </div>
      </div>

      {/* LEFT PANEL: PLAYER LIST */}
      <div className="pointer-events-none fixed left-3 top-16 z-20 hidden sm:block w-48">
        <div className="pointer-events-auto bg-slate-950/75 border border-slate-800/90 rounded-2xl p-3 backdrop-blur-md space-y-1.5">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
            Oyuncular ({players.length})
          </div>
          <div className="space-y-1 max-h-44 overflow-y-auto">
            {players.map((p) => {
              const active = p.socketId === turn.currentPlayerId;
              return (
                <div
                  key={p.socketId}
                  className={`flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-bold ${
                    active ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200' : 'text-slate-300'
                  }`}
                >
                  <span className="truncate">{p.name}</span>
                  {active && <span className="text-[10px] font-black">✏️</span>}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* RIGHT PANEL: EVENT HISTORY */}
      <div className="pointer-events-none fixed right-3 top-16 z-20 w-56 sm:w-64">
        <div className="pointer-events-auto bg-slate-950/75 border border-slate-800/90 rounded-2xl p-3 backdrop-blur-md space-y-1.5">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
            Son Olaylar
          </div>
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {events.map((ev) => (
              <div
                key={ev.id}
                className={`text-[11px] leading-snug px-2.5 py-1.5 rounded-lg border ${
                  ev.type === 'random'
                    ? 'bg-purple-500/15 border-purple-500/30 text-purple-200 font-semibold'
                    : ev.type === 'player'
                    ? 'bg-cyan-500/10 border-cyan-500/25 text-cyan-100'
                    : 'bg-slate-900/80 border-slate-800 text-slate-400'
                }`}
              >
                {ev.text}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* ERROR TOAST */}
      {errorMsg && (
        <div className="fixed top-20 inset-x-0 flex justify-center z-30 px-4 pointer-events-none">
          <div className="bg-red-950/95 border border-red-500 text-red-200 px-4 py-2.5 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-2xl">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        </div>
      )}

      {/* CENTER TURN PROMPT BOX (Only when it's your turn!) */}
      {isMyTurn && (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 sm:bottom-8 flex justify-center z-30 px-4">
          <form
            onSubmit={handleSubmitPrompt}
            className="pointer-events-auto w-full max-w-lg bg-slate-950/92 border-2 border-emerald-400/70 rounded-3xl p-4 shadow-[0_0_50px_rgba(16,185,129,0.3)] backdrop-blur-xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" /> Sıra Sende! Dünyaya Ne Eklensin?
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-xs font-black">
                {turnSecs} sn
              </span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                autoFocus
                maxLength={140}
                value={promptText}
                onFocus={() => {
                  isTypingRef.current = true;
                }}
                onBlur={() => {
                  isTypingRef.current = false;
                }}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder='Örn: "Gökyüzünden dev bir inek düşsün"'
                className="flex-1 px-4 py-3 rounded-2xl bg-slate-900 border border-slate-700 focus:border-emerald-400 outline-none text-sm font-semibold text-white"
              />
              <button
                type="submit"
                className="px-5 py-3 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-400 hover:brightness-110 text-slate-950 font-black text-sm flex items-center gap-1.5 transition shrink-0"
              >
                <Send className="w-4 h-4" /> Gönder
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_IDEAS.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  onClick={() => setPromptText(idea)}
                  className="text-[11px] px-2.5 py-1 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 transition"
                >
                  {idea}
                </button>
              ))}
            </div>
          </form>
        </div>
      )}

      {/* CONTROLS HINT & MOBILE TOUCH CONTROLS */}
      <div className="pointer-events-none fixed bottom-3 left-3 z-20 hidden sm:block">
        <div className="bg-slate-950/75 border border-slate-800 rounded-xl px-3 py-1.5 text-[11px] text-slate-400 backdrop-blur">
          <strong>WASD</strong> Yürü • <strong>Space</strong> Zıpla • <strong>Sürükle / Çift Tık</strong> Kamera{' '}
          {isPointerLocked ? '(ESC çık)' : ''}
        </div>
      </div>

      {/* Mobile Touch Pad + Jump Button */}
      <div className="sm:hidden fixed bottom-4 inset-x-4 flex items-end justify-between z-20 pointer-events-none">
        <div
          className="pointer-events-auto grid grid-cols-3 gap-1 bg-slate-950/70 p-2 rounded-2xl border border-slate-800 backdrop-blur"
          onTouchEnd={() => {
            joyRef.current = { dx: 0, dy: 0 };
          }}
        >
          <div />
          <button
            type="button"
            onTouchStart={() => (joyRef.current.dy = 1)}
            onTouchEnd={() => (joyRef.current.dy = 0)}
            className="w-10 h-10 rounded-xl bg-slate-800/90 active:bg-emerald-500 font-black"
          >
            ▲
          </button>
          <div />
          <button
            type="button"
            onTouchStart={() => (joyRef.current.dx = -1)}
            onTouchEnd={() => (joyRef.current.dx = 0)}
            className="w-10 h-10 rounded-xl bg-slate-800/90 active:bg-emerald-500 font-black"
          >
            ◀
          </button>
          <button
            type="button"
            onTouchStart={() => (joyRef.current.dy = -1)}
            onTouchEnd={() => (joyRef.current.dy = 0)}
            className="w-10 h-10 rounded-xl bg-slate-800/90 active:bg-emerald-500 font-black"
          >
            ▼
          </button>
          <button
            type="button"
            onTouchStart={() => (joyRef.current.dx = 1)}
            onTouchEnd={() => (joyRef.current.dx = 0)}
            className="w-10 h-10 rounded-xl bg-slate-800/90 active:bg-emerald-500 font-black"
          >
            ▶
          </button>
        </div>

        <button
          type="button"
          onTouchStart={() => {
            jumpQueuedRef.current = true;
          }}
          onClick={() => {
            jumpQueuedRef.current = true;
          }}
          className="pointer-events-auto px-5 py-4 rounded-2xl bg-emerald-500/90 active:bg-emerald-400 text-slate-950 font-black text-sm shadow-xl"
        >
          ZIPLA
        </button>
      </div>
    </div>
  );
}
