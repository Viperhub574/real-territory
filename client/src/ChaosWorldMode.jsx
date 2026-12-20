import React, { useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import {
  Engine,
  Scene,
  UniversalCamera,
  HemisphericLight,
  DirectionalLight,
  ShadowGenerator,
  GlowLayer,
  DefaultRenderingPipeline,
  MeshBuilder,
  PBRMaterial,
  StandardMaterial,
  DynamicTexture,
  Vector3,
  Quaternion,
  Color3,
  Color4,
  Mesh,
} from '@babylonjs/core';
import * as CANNON from 'cannon-es';
import {
  ArrowLeft,
  RotateCcw,
  Send,
  Users,
  Sparkles,
  Clock,
  Zap,
  Maximize2,
} from 'lucide-react';
import { buildBabylonEntity, buildBabylonPlayer, attachBabylonAccessory } from './chaosBabylonModels';

function playChaosSound(type) {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (type === 'boom') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(140, now);
      osc.frequency.exponentialRampToValueAtTime(28, now + 0.5);
      gain.gain.setValueAtTime(0.45, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    } else if (type === 'boing') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(180, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.25);
      gain.gain.setValueAtTime(0.25, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    } else if (type === 'music') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(330, now);
      osc.frequency.setValueAtTime(440, now + 0.12);
      osc.frequency.setValueAtTime(554, now + 0.24);
      osc.frequency.setValueAtTime(660, now + 0.36);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(840, now + 0.25);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    }

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.6);
  } catch {}
}

const QUICK_IDEAS = [
  'Bana devasa, pembe bir fil getir',
  'Şapkalı, gözlüklü, dans eden dev bir kurbağa gelsin',
  'Bütün ağaçlar yürümeye başlasın',
  'Herkesin kafasına dev şapkalar gelsin',
  'Dünyanın ortasına ters duran bir gökdelen koy',
  'Yere dokunduğumda zıplayayım',
];

function createSkyDomeTexture(scene, topHex = '#0284c7', horizonHex = '#bae6fd') {
  const tex = new DynamicTexture('skyTex', { width: 64, height: 512 }, scene, false);
  const ctx = tex.getContext();
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.55, horizonHex);
  grad.addColorStop(1, '#e0f2fe');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 512);
  tex.update();
  return tex;
}

function createTurfTexture(scene) {
  const tex = new DynamicTexture('turfTex', { width: 512, height: 512 }, scene, true);
  const ctx = tex.getContext();
  ctx.fillStyle = '#16a34a';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 7000; i++) {
    ctx.fillStyle =
      Math.random() > 0.55
        ? 'rgba(21, 128, 61, 0.42)'
        : Math.random() > 0.3
        ? 'rgba(74, 222, 128, 0.3)'
        : 'rgba(187, 247, 208, 0.18)';
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 7);
  }
  tex.uScale = 34;
  tex.vScale = 34;
  tex.update();
  return tex;
}

export default function ChaosWorldMode({ username = '', color = '#38bdf8', onBack }) {
  const canvasRef = useRef(null);
  const socketRef = useRef(null);

  const [worldState, setWorldState] = useState(null);
  const [promptText, setPromptText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [now, setNow] = useState(Date.now());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [rotatedLandscape, setRotatedLandscape] = useState(false);
  const rotatedRef = useRef(false);
  rotatedRef.current = rotatedLandscape;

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

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event('resize')), 60);
    return () => clearTimeout(t);
  }, [rotatedLandscape]);

  const toggleFullscreenLandscape = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        setIsFullscreen(true);
        if (window.screen?.orientation?.lock) {
          await window.screen.orientation.lock('landscape').catch(() => {});
        }
      } else {
        await document.exitFullscreen();
        setIsFullscreen(false);
      }
    } catch {
      // Ignore if fullscreen blocked
    }
  };

  useEffect(() => {
    const serverUrl =
      window.location.hostname === 'localhost'
        ? 'http://localhost:3001'
        : window.location.origin;

    const socket = io(serverUrl, { transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    const canvas = canvasRef.current;
    if (!canvas) return;

    // 1. BABYLON.JS ENGINE & SCENE
    const engine = new Engine(canvas, true, {
      preserveDrawingBuffer: true,
      stencil: true,
      antialias: true,
    });
    engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 2));

    const scene = new Scene(engine);
    scene.clearColor = new Color4(0.49, 0.83, 0.99, 1);
    scene.fogMode = Scene.FOGMODE_EXP2;
    scene.fogDensity = 0.0085;
    scene.fogColor = new Color3(0.49, 0.83, 0.99);

    // PBR Environment + Post-Processing Pipeline (FXAA + ACES Filmic Tone Mapping + Bloom)
    scene.createDefaultEnvironment({
      createGround: false,
      createSkybox: false,
      environmentIntensity: 0.85,
    });
    new GlowLayer('glow', scene, { blurKernelSize: 32 });

    const camera = new UniversalCamera('cam', new Vector3(0, 4, 10), scene);
    camera.minZ = 0.2;
    camera.maxZ = 400;

    try {
      const pipeline = new DefaultRenderingPipeline('defaultPipeline', true, scene, [camera]);
      pipeline.fxaaEnabled = true;
      pipeline.samples = 4;
      pipeline.bloomEnabled = true;
      pipeline.bloomThreshold = 0.72;
      pipeline.bloomWeight = 0.35;
      pipeline.imageProcessingEnabled = true;
      pipeline.imageProcessing.toneMappingEnabled = true;
      pipeline.imageProcessing.contrast = 1.12;
      pipeline.imageProcessing.exposure = 1.08;
    } catch {}

    // Sky Dome + Glowing Sun + Distant Scenic Mountain Ring
    const skyDomeMat = new StandardMaterial('skyDomeMat', scene);
    skyDomeMat.diffuseTexture = createSkyDomeTexture(scene);
    skyDomeMat.emissiveColor = new Color3(0.95, 0.95, 0.95);
    skyDomeMat.disableLighting = true;
    skyDomeMat.backFaceCulling = false;
    const skyDome = MeshBuilder.CreateSphere('skyDome', { diameter: 320, segments: 24 }, scene);
    skyDome.material = skyDomeMat;
    skyDome.isPickable = false;

    const sunDisc = MeshBuilder.CreateSphere('sunDisc', { diameter: 14 }, scene);
    sunDisc.position.set(60, 75, -90);
    const sunMat = new PBRMaterial('sunMat', scene);
    sunMat.albedoColor = Color3.FromHexString('#fef08a');
    sunMat.emissiveColor = Color3.FromHexString('#fde047');
    sunDisc.material = sunMat;

    // Distant low-poly mountain ring so the horizon looks deep and scenic
    const mtnMat = new PBRMaterial('mtnMat', scene);
    mtnMat.albedoColor = Color3.FromHexString('#334155');
    mtnMat.roughness = 0.92;
    mtnMat.metallic = 0.05;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const dist = 112 + (i % 3) * 12;
      const h = 18 + (i % 4) * 9;
      const mtn = MeshBuilder.CreateCylinder(`mtn-${i}`, { diameterTop: 0, diameterBottom: 28 + (i % 3) * 8, height: h, tessellation: 6 }, scene);
      mtn.position.set(Math.cos(a) * dist, h * 0.45, Math.sin(a) * dist);
      mtn.material = mtnMat;
      mtn.isPickable = false;
    }

    // Lighting + Soft Shadows
    const hemi = new HemisphericLight('hemi', new Vector3(0, 1, 0), scene);
    hemi.intensity = 0.65;

    const sun = new DirectionalLight('sun', new Vector3(-0.55, -0.85, -0.45), scene);
    sun.position = new Vector3(35, 55, 28);
    sun.intensity = 2.1;

    const shadowGen = new ShadowGenerator(2048, sun);
    shadowGen.usePercentageCloserFiltering = true;

    // Lush PBR Ground
    const turfTex = createTurfTexture(scene);
    const groundMat = new PBRMaterial('groundPBR', scene);
    groundMat.albedoTexture = turfTex;
    groundMat.albedoColor = new Color3(1, 1, 1);
    groundMat.metallic = 0.02;
    groundMat.roughness = 0.88;

    const groundMesh = MeshBuilder.CreateGround('ground', { width: 260, height: 260 }, scene);
    groundMesh.material = groundMat;
    groundMesh.receiveShadow = true;

    // Decorative distant clouds
    const cloudMat = new PBRMaterial('cloudMat', scene);
    cloudMat.albedoColor = Color3.White();
    cloudMat.emissiveColor = new Color3(0.35, 0.4, 0.5);
    cloudMat.roughness = 0.9;
    const clouds = [];
    for (let i = 0; i < 16; i++) {
      const c = MeshBuilder.CreateSphere(`cloud-${i}`, { diameterX: 12, diameterY: 3.2, diameterZ: 7 }, scene);
      c.position.set((Math.random() - 0.5) * 180, 26 + Math.random() * 10, (Math.random() - 0.5) * 180);
      c.material = cloudMat;
      clouds.push(c);
    }

    // Reflective Water Ocean
    const waterMat = new PBRMaterial('waterPBR', scene);
    waterMat.albedoColor = Color3.FromHexString('#0284c7');
    waterMat.metallic = 0.35;
    waterMat.roughness = 0.08;
    waterMat.alpha = 0.72;
    const waterMesh = MeshBuilder.CreateGround('water', { width: 260, height: 260 }, scene);
    waterMesh.position.y = -10;
    waterMesh.material = waterMat;

    // 2. CANNON-ES PHYSICS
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

    const localPlayerBody = new CANNON.Body({
      mass: 5,
      material: defaultMat,
      shape: new CANNON.Sphere(0.65),
      position: new CANNON.Vec3(0, 2, 5),
      linearDamping: 0.25,
      angularDamping: 0.9,
    });
    physWorld.addBody(localPlayerBody);

    const entityMap = new Map();
    const remotePlayers = new Map();
    const myPlayer = buildBabylonPlayer(scene, shadowGen, username || 'Sen', color);
    let lastAccSig = '';

    const syncAccessories = (acc) => {
      const sig = JSON.stringify(acc || null);
      if (sig === lastAccSig) return;
      lastAccSig = sig;
      attachBabylonAccessory(scene, shadowGen, myPlayer.accessorySlot, acc);
      remotePlayers.forEach((rp) => {
        attachBabylonAccessory(scene, shadowGen, rp.accessorySlot, acc);
      });
    };

    const syncEntities = (entitiesList) => {
      const incomingIds = new Set(entitiesList.map((e) => e.id));
      entityMap.forEach((obj, id) => {
        if (!incomingIds.has(id)) {
          obj.root.dispose();
          physWorld.removeBody(obj.body);
          entityMap.delete(id);
        }
      });

      entitiesList.forEach((ent) => {
        if (entityMap.has(ent.id)) {
          entityMap.get(ent.id).spec = ent;
          return;
        }
        const built = buildBabylonEntity(scene, shadowGen, ent);
        const [hx, hy, hz] = built.halfExtents;
        const shape =
          built.shape === 'sphere'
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

        built.root.rotationQuaternion = new Quaternion();
        entityMap.set(ent.id, { ...built, body, spec: ent });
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

      const activeIds = new Set((nextState.players || []).map((p) => p.socketId));
      remotePlayers.forEach((rp, sid) => {
        if (!activeIds.has(sid)) {
          rp.root.dispose();
          remotePlayers.delete(sid);
        }
      });
      (nextState.players || []).forEach((p) => {
        if (p.socketId === socket.id) return;
        if (!remotePlayers.has(p.socketId)) {
          const built = buildBabylonPlayer(scene, shadowGen, p.name, p.color);
          built.root.position.set(p.x, p.y, p.z);
          if (nextState.worldFlags?.playerAccessory) {
            attachBabylonAccessory(scene, shadowGen, built.accessorySlot, nextState.worldFlags.playerAccessory);
          }
          remotePlayers.set(p.socketId, {
            ...built,
            targetPos: new Vector3(p.x, p.y, p.z),
            targetRy: p.ry || 0,
          });
        }
      });
      syncAccessories(nextState.worldFlags?.playerAccessory);
    });

    socket.on('chaos:spawn', (newEnts) => {
      if (Array.isArray(newEnts)) {
        syncEntities([...Array.from(entityMap.values()).map((v) => v.spec), ...newEnts]);
      }
    });

    socket.on('chaos:modify', (modEnts) => {
      if (Array.isArray(modEnts)) {
        modEnts.forEach((m) => {
          const obj = entityMap.get(m.id);
          if (obj) {
            obj.spec = m;
          }
        });
      }
    });

    socket.on('chaos:sound', (soundType) => {
      playChaosSound(soundType);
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

    // Inputs (WASD + Space + Pointer Drag Camera Look + Blur Reset)
    const onKeyDown = (e) => {
      if (isTypingRef.current) return;
      keysRef.current[e.code] = true;
      if (e.code === 'Space') jumpQueuedRef.current = true;
    };
    const onKeyUp = (e) => {
      keysRef.current[e.code] = false;
    };
    const clearAllInputs = () => {
      keysRef.current = {};
      joyRef.current = { dx: 0, dy: 0 };
      lookRef.current.dragging = false;
    };

    const onPointerDown = (e) => {
      lookRef.current.dragging = true;
      lookRef.current.lastX = e.clientX;
      lookRef.current.lastY = e.clientY;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}
    };
    const onPointerMove = (e) => {
      if (document.pointerLockElement === canvas) {
        lookRef.current.yaw -= e.movementX * 0.0035;
        lookRef.current.pitch = Math.max(-1.1, Math.min(0.65, lookRef.current.pitch - e.movementY * 0.0035));
      } else if (lookRef.current.dragging) {
        const dx = e.clientX - lookRef.current.lastX;
        const dy = e.clientY - lookRef.current.lastY;
        lookRef.current.lastX = e.clientX;
        lookRef.current.lastY = e.clientY;
        const rx = rotatedRef.current ? dy : dx;
        const ry = rotatedRef.current ? -dx : dy;
        lookRef.current.yaw -= rx * 0.0065;
        lookRef.current.pitch = Math.max(-1.1, Math.min(0.65, lookRef.current.pitch - ry * 0.0055));
      }
    };
    const onPointerUp = (e) => {
      lookRef.current.dragging = false;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {}
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearAllInputs);
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);

    const handleResize = () => {
      engine.resize();
    };
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);

    let lastTime = performance.now();
    let lastNetEmit = 0;

    engine.runRenderLoop(() => {
      const nowMs = performance.now();
      const dt = Math.min(0.05, (nowMs - lastTime) / 1000);
      lastTime = nowMs;
      const tSec = nowMs / 1000;

      const flags = stateRef.current?.worldFlags || {};

      // Sky & Ice Mode
      if (flags.discoSky) {
        const hue = (tSec * 120) % 360;
        const c = Color3.FromHSV(hue, 0.75, 0.85);
        scene.clearColor = new Color4(c.r, c.g, c.b, 1);
        scene.fogColor.copyFrom(c);
        skyDomeMat.emissiveColor.copyFrom(c);
      } else {
        const targetSky = Color3.FromHexString(flags.skyColor || '#7dd3fc');
        scene.fogColor = Color3.Lerp(scene.fogColor, targetSky, 0.05);
        scene.clearColor.set(scene.fogColor.r, scene.fogColor.g, scene.fogColor.b, 1);
        skyDomeMat.emissiveColor.set(
          Math.max(0.2, scene.fogColor.r),
          Math.max(0.2, scene.fogColor.g),
          Math.max(0.25, scene.fogColor.b)
        );
      }

      physWorld.gravity.set(0, flags.gravity ?? -18, 0);
      contactMat.friction = flags.iceMode ? 0.02 : 0.4;
      groundMat.albedoColor = flags.iceMode ? Color3.FromHexString('#bae6fd') : Color3.White();
      groundMat.roughness = flags.iceMode ? 0.08 : 0.88;

      const targetWaterY = flags.waterLevel ?? -10;
      waterMesh.position.y += (targetWaterY - waterMesh.position.y) * 0.04;

      // Drift clouds
      clouds.forEach((c, idx) => {
        c.position.x += 0.015 * (1 + (idx % 3) * 0.4);
        if (c.position.x > 100) c.position.x = -100;
      });

      // Player Movement (Q/E also turns camera; crisp stop on release!)
      const k = keysRef.current;
      if (k.KeyQ) lookRef.current.yaw += 0.04;
      if (k.KeyE) lookRef.current.yaw -= 0.04;

      const moveForward = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) + joyRef.current.dy;
      const moveRight = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + joyRef.current.dx;
      const speed = 11.0;
      const sinY = Math.sin(lookRef.current.yaw);
      const cosY = Math.cos(lookRef.current.yaw);

      if (Math.abs(moveForward) > 0.05 || Math.abs(moveRight) > 0.05) {
        localPlayerBody.velocity.x = (-sinY * moveForward + cosY * moveRight) * speed;
        localPlayerBody.velocity.z = (-cosY * moveForward - sinY * moveRight) * speed;
      } else if (!flags.iceMode) {
        // Stop immediately when key/button is released so player never auto-walks!
        localPlayerBody.velocity.x *= 0.45;
        localPlayerBody.velocity.z *= 0.45;
      }

      const pScale = flags.playerScale || 1.0;
      const onGround = localPlayerBody.position.y <= 0.85 * pScale + 0.25 || waterMesh.position.y > 0;
      if (flags.bouncyFloor && localPlayerBody.position.y <= 0.88 * pScale && localPlayerBody.velocity.y <= 0.5) {
        localPlayerBody.velocity.y = 14.5;
        playChaosSound('boing');
      }
      if (jumpQueuedRef.current) {
        jumpQueuedRef.current = false;
        if (onGround) localPlayerBody.velocity.y = 10.5;
      }

      if (waterMesh.position.y > -2 && localPlayerBody.position.y < waterMesh.position.y) {
        localPlayerBody.applyForce(new CANNON.Vec3(0, 140, 0), localPlayerBody.position);
      }

      entityMap.forEach(({ legs, wings = [], arms = [], body, spec }) => {
        if (spec.flying) {
          const targetY = 6.5 + Math.sin(tSec * 2 + body.position.x * 0.2) * 2.2;
          body.velocity.y += (targetY - body.position.y) * 0.12;
          body.velocity.x += Math.cos(tSec * 0.8 + body.id) * 0.08;
          body.velocity.z += Math.sin(tSec * 0.8 + body.id) * 0.08;
        }
        if (spec.walking && body.position.y < 3.5) {
          const walkAngle = tSec * 0.6 + body.id;
          body.velocity.x += Math.cos(walkAngle) * 0.14;
          body.velocity.z += Math.sin(walkAngle) * 0.14;
          legs.forEach((leg, li) => {
            leg.rotation.x = Math.sin(tSec * 7 + li * Math.PI) * 0.5;
          });
        }
        if (spec.dancing) {
          if (body.position.y < 1.5 && Math.abs(body.velocity.y) < 1.0) {
            body.velocity.y = 5.5;
          }
          body.angularVelocity.y = 3.2;
          arms.forEach((arm, ai) => {
            arm.rotation.z = Math.sin(tSec * 10 + ai * Math.PI) * 0.8;
          });
          legs.forEach((leg, li) => {
            leg.rotation.x = Math.sin(tSec * 10 + li * Math.PI) * 0.45;
          });
        }
        if (wings.length > 0) {
          wings.forEach((w, wi) => {
            w.rotation.z = (wi % 2 === 0 ? 1 : -1) * Math.sin(tSec * 9) * 0.45;
          });
        }
        if (spec.bouncy && body.position.y < 1.3 && Math.abs(body.velocity.y) < 1.5) {
          body.velocity.y = 8.5;
        }
        if (waterMesh.position.y > -2 && body.position.y < waterMesh.position.y) {
          body.applyForce(new CANNON.Vec3(0, body.mass * 26, 0), body.position);
        }
      });

      physWorld.step(1 / 60, dt, 3);

      entityMap.forEach(({ root, body }) => {
        root.position.set(body.position.x, body.position.y, body.position.z);
        root.rotationQuaternion.set(body.quaternion.x, body.quaternion.y, body.quaternion.z, body.quaternion.w);
        if (body.position.y < -15 || body.position.y > 90) {
          body.position.set((Math.random() - 0.5) * 15, 12, (Math.random() - 0.5) * 15);
          body.velocity.set(0, 0, 0);
        }
      });

      myPlayer.root.scaling.setAll(pScale);
      myPlayer.root.position.set(
        localPlayerBody.position.x,
        localPlayerBody.position.y - 0.65,
        localPlayerBody.position.z
      );
      myPlayer.root.rotation.y = lookRef.current.yaw;

      const isMoving = Math.hypot(localPlayerBody.velocity.x, localPlayerBody.velocity.z) > 1.2;
      myPlayer.legs.forEach((leg, li) => {
        leg.rotation.x = isMoving ? Math.sin(tSec * 10 + li * Math.PI) * 0.55 : 0;
      });

      remotePlayers.forEach((rp) => {
        rp.root.scaling.setAll(pScale);
        rp.root.position = Vector3.Lerp(rp.root.position, rp.targetPos, 0.2);
        rp.root.rotation.y += (rp.targetRy - rp.root.rotation.y) * 0.2;
      });

      if (nowMs - lastNetEmit > 50) {
        lastNetEmit = nowMs;
        socket.emit('chaos:move', {
          x: myPlayer.root.position.x,
          y: myPlayer.root.position.y,
          z: myPlayer.root.position.z,
          ry: myPlayer.root.rotation.y,
        });
      }

      // 3rd-person smooth follow camera
      const camDist = 6.8 * Math.max(1, pScale * 0.75);
      const camTarget = new Vector3(
        myPlayer.root.position.x,
        myPlayer.root.position.y + 1.85 * pScale,
        myPlayer.root.position.z
      );
      const cx = camTarget.x + Math.sin(lookRef.current.yaw) * Math.cos(lookRef.current.pitch) * camDist;
      const cy = Math.max(0.8, camTarget.y - Math.sin(lookRef.current.pitch) * camDist);
      const cz = camTarget.z + Math.cos(lookRef.current.yaw) * Math.cos(lookRef.current.pitch) * camDist;

      camera.position.set(cx, cy, cz);
      camera.setTarget(camTarget);
      if (flags.inverted) {
        camera.upVector.set(0, -1, 0);
      } else {
        camera.upVector.set(0, 1, 0);
      }

      scene.render();
    });

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearAllInputs);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      socket.emit('chaos:leave');
      socket.disconnect();
      engine.dispose();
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
    <div
      style={
        rotatedLandscape
          ? {
              width: '100dvh',
              height: '100dvw',
              position: 'fixed',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%) rotate(90deg)',
            }
          : undefined
      }
      className={`${
        rotatedLandscape ? '' : 'fixed inset-0 w-[100dvw] h-[100dvh]'
      } bg-slate-950 text-white overflow-hidden select-none`}
    >
      <canvas
        ref={canvasRef}
        onDoubleClick={() => canvasRef.current?.requestPointerLock?.()}
        className="w-full h-full block outline-none touch-none cursor-crosshair"
      />

      {/* TOP BAR HUD */}
      <div className="pointer-events-none fixed top-0 inset-x-0 p-2.5 sm:p-3 flex flex-wrap items-center justify-between gap-1.5 z-20">
        <div className="pointer-events-auto flex items-center gap-1.5 flex-wrap">
          <button
            onClick={onBack}
            className="px-2.5 py-1.5 rounded-xl bg-slate-950/85 hover:bg-slate-900 border border-slate-700/80 text-xs font-bold flex items-center gap-1 backdrop-blur"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Menü
          </button>

          <div className="px-2.5 py-1.5 rounded-xl bg-slate-950/85 border border-cyan-500/40 text-xs font-black flex items-center gap-1.5 backdrop-blur">
            <Clock className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              <span className={isMyTurn ? 'text-emerald-400' : 'text-amber-300'}>
                {isMyTurn ? 'SENDE!' : turn.currentPlayerName || '...'}
              </span>
            </span>
            <span className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-white">
              {turnSecs}s
            </span>
          </div>

          <div className="px-2.5 py-1.5 rounded-xl bg-slate-950/85 border border-purple-500/40 text-xs font-bold flex items-center gap-1 backdrop-blur">
            <Zap className="w-3.5 h-3.5 text-purple-400" />
            <span>{randomSecs}s</span>
          </div>

          <div className="px-2.5 py-1.5 rounded-xl bg-slate-950/85 border border-slate-700 text-xs font-bold flex items-center gap-1 backdrop-blur">
            <Users className="w-3.5 h-3.5 text-emerald-400" />
            <span>{players.length}</span>
          </div>
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => setRotatedLandscape((v) => !v)}
            className="px-2.5 py-1.5 rounded-xl bg-slate-950/85 hover:bg-slate-900 border border-amber-500/40 text-xs font-bold flex items-center gap-1 backdrop-blur"
          >
            ↻ {rotatedLandscape ? 'Dik Ekran' : 'Yan Çevir'}
          </button>
          <button
            onClick={toggleFullscreenLandscape}
            className="px-2.5 py-1.5 rounded-xl bg-slate-950/85 hover:bg-slate-900 border border-cyan-500/40 text-xs font-bold flex items-center gap-1 backdrop-blur"
          >
            <Maximize2 className="w-3.5 h-3.5 text-cyan-400" /> {isFullscreen ? 'Çık' : 'Tam Ekran'}
          </button>
          <button
            onClick={handleResetWorld}
            className="px-2.5 py-1.5 rounded-xl bg-slate-950/85 hover:bg-red-950/80 border border-slate-700 text-xs font-bold flex items-center gap-1 backdrop-blur"
          >
            <RotateCcw className="w-3.5 h-3.5 text-rose-400" /> Sıfırla
          </button>
        </div>
      </div>

      {/* LEFT PANEL: PLAYER LIST */}
      <div className="pointer-events-none fixed left-3 top-14 z-20 hidden md:block w-44">
        <div className="pointer-events-auto bg-slate-950/75 border border-slate-800/90 rounded-2xl p-2.5 backdrop-blur-md space-y-1">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
            Oyuncular ({players.length})
          </div>
          <div className="space-y-1 max-h-36 overflow-y-auto">
            {players.map((p) => {
              const active = p.socketId === turn.currentPlayerId;
              return (
                <div
                  key={p.socketId}
                  className={`flex items-center justify-between px-2 py-1 rounded-lg text-xs font-bold ${
                    active ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200' : 'text-slate-300'
                  }`}
                >
                  <span className="truncate">{p.name}</span>
                  {active && <span className="text-[10px]">✏️</span>}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* RIGHT PANEL: EVENT HISTORY */}
      <div className="pointer-events-none fixed right-2.5 top-14 z-20 w-44 sm:w-60">
        <div className="pointer-events-auto bg-slate-950/70 border border-slate-800/80 rounded-2xl p-2.5 backdrop-blur-md space-y-1">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
            Son Olaylar
          </div>
          <div className="space-y-1 max-h-32 sm:max-h-44 overflow-y-auto pr-0.5">
            {events.map((ev) => (
              <div
                key={ev.id}
                className={`text-[10px] sm:text-[11px] leading-snug px-2 py-1 rounded-lg border ${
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

      {errorMsg && (
        <div className="fixed top-16 inset-x-0 flex justify-center z-30 px-4 pointer-events-none">
          <div className="bg-red-950/95 border border-red-500 text-red-200 px-4 py-2 rounded-2xl text-xs font-bold shadow-2xl">
            {errorMsg}
          </div>
        </div>
      )}

      {/* CENTER TURN PROMPT BOX */}
      {isMyTurn && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 sm:bottom-6 flex justify-center z-30 px-3">
          <form
            onSubmit={handleSubmitPrompt}
            className="pointer-events-auto w-full max-w-lg bg-slate-950/92 border-2 border-emerald-400/70 rounded-3xl p-3.5 shadow-[0_0_50px_rgba(16,185,129,0.3)] backdrop-blur-xl space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" /> Sıra Sende! Ne Eklensin?
              </span>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-xs font-black">
                {turnSecs} sn
              </span>
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                autoFocus
                value={promptText}
                onFocus={() => {
                  isTypingRef.current = true;
                  keysRef.current = {};
                  joyRef.current = { dx: 0, dy: 0 };
                }}
                onBlur={() => {
                  isTypingRef.current = false;
                }}
                onChange={(e) => setPromptText(e.target.value)}
                placeholder='Her şeyi yazabilirsin...'
                className="flex-1 px-3.5 py-2.5 rounded-2xl bg-slate-900 border border-slate-700 focus:border-emerald-400 outline-none text-sm font-semibold text-white"
              />
              <button
                type="submit"
                className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-emerald-500 to-cyan-400 hover:brightness-110 text-slate-950 font-black text-sm flex items-center gap-1.5 transition shrink-0"
              >
                <Send className="w-4 h-4" /> Gönder
              </button>
            </div>

            <div className="flex flex-wrap gap-1">
              {QUICK_IDEAS.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  onClick={() => setPromptText(idea)}
                  className="text-[10px] px-2 py-0.5 rounded-full bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 transition"
                >
                  {idea}
                </button>
              ))}
            </div>
          </form>
        </div>
      )}

      {/* MOBILE TOUCH CONTROLS (Pointer events so releasing/sliding NEVER causes auto-walk) */}
      <div className="lg:hidden fixed bottom-3 inset-x-3 flex items-end justify-between z-20 pointer-events-none">
        <div
          className="pointer-events-auto grid grid-cols-3 gap-1 bg-slate-950/65 p-1.5 rounded-2xl border border-slate-800 backdrop-blur"
          onPointerUp={() => {
            joyRef.current = { dx: 0, dy: 0 };
          }}
          onPointerCancel={() => {
            joyRef.current = { dx: 0, dy: 0 };
          }}
        >
          <div />
          <button
            type="button"
            onPointerDown={() => (joyRef.current.dy = 1)}
            onPointerUp={() => (joyRef.current.dy = 0)}
            onPointerLeave={() => (joyRef.current.dy = 0)}
            onPointerCancel={() => (joyRef.current.dy = 0)}
            className="w-9 h-9 rounded-xl bg-slate-800/90 active:bg-emerald-500 font-black text-xs touch-none"
          >
            ▲
          </button>
          <div />
          <button
            type="button"
            onPointerDown={() => (joyRef.current.dx = -1)}
            onPointerUp={() => (joyRef.current.dx = 0)}
            onPointerLeave={() => (joyRef.current.dx = 0)}
            onPointerCancel={() => (joyRef.current.dx = 0)}
            className="w-9 h-9 rounded-xl bg-slate-800/90 active:bg-emerald-500 font-black text-xs touch-none"
          >
            ◀
          </button>
          <button
            type="button"
            onPointerDown={() => (joyRef.current.dy = -1)}
            onPointerUp={() => (joyRef.current.dy = 0)}
            onPointerLeave={() => (joyRef.current.dy = 0)}
            onPointerCancel={() => (joyRef.current.dy = 0)}
            className="w-9 h-9 rounded-xl bg-slate-800/90 active:bg-emerald-500 font-black text-xs touch-none"
          >
            ▼
          </button>
          <button
            type="button"
            onPointerDown={() => (joyRef.current.dx = 1)}
            onPointerUp={() => (joyRef.current.dx = 0)}
            onPointerLeave={() => (joyRef.current.dx = 0)}
            onPointerCancel={() => (joyRef.current.dx = 0)}
            className="w-9 h-9 rounded-xl bg-slate-800/90 active:bg-emerald-500 font-black text-xs touch-none"
          >
            ▶
          </button>
        </div>

        <button
          type="button"
          onPointerDown={() => {
            jumpQueuedRef.current = true;
          }}
          className="pointer-events-auto px-4 py-3 rounded-2xl bg-emerald-500/90 active:bg-emerald-400 text-slate-950 font-black text-xs shadow-xl touch-none"
        >
          ZIPLA
        </button>
      </div>
    </div>
  );
}
