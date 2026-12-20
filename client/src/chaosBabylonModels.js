import {
  MeshBuilder,
  TransformNode,
  PBRMaterial,
  Color3,
  DynamicTexture,
  StandardMaterial,
  Mesh,
} from '@babylonjs/core';

function pbr(scene, name, hexOrColor, metallic = 0.08, roughness = 0.45, emissiveHex = null) {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = typeof hexOrColor === 'string' ? Color3.FromHexString(hexOrColor) : hexOrColor;
  mat.metallic = metallic;
  mat.roughness = roughness;
  if (emissiveHex) {
    mat.emissiveColor = typeof emissiveHex === 'string' ? Color3.FromHexString(emissiveHex) : emissiveHex;
  }
  return mat;
}

function makeLabelPlane(scene, text, borderHex = '#38bdf8', width = 2.4, height = 0.6) {
  const tex = new DynamicTexture(`lbl-${Math.random()}`, { width: 512, height: 128 }, scene, true);
  tex.hasAlpha = true;
  const ctx = tex.getContext();
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(10, 15, 32, 0.88)';
  ctx.beginPath();
  ctx.roundRect(12, 14, 488, 100, 26);
  ctx.fill();
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText((text || '').slice(0, 28), 256, 66);
  tex.update();

  const mat = new StandardMaterial(`lblMat-${Math.random()}`, scene);
  mat.diffuseTexture = tex;
  mat.useAlphaFromDiffuseTexture = true;
  mat.emissiveColor = new Color3(1, 1, 1);
  mat.disableLighting = true;

  const plane = MeshBuilder.CreatePlane(`lblPlane-${Math.random()}`, { width, height }, scene);
  plane.material = mat;
  plane.billboardMode = Mesh.BILLBOARDMODE_ALL;
  return plane;
}

export function buildBabylonPlayer(scene, shadowGen, name, colorHex) {
  const root = new TransformNode(`player-${Math.random()}`, scene);
  const bodyMat = pbr(scene, 'pBody', colorHex || '#38bdf8', 0.15, 0.35);
  const skinMat = pbr(scene, 'pSkin', '#f1c27d', 0.02, 0.6);
  const pantsMat = pbr(scene, 'pPants', '#1e293b', 0.05, 0.7);
  const eyeMat = pbr(scene, 'pEye', '#0f172a', 0.1, 0.2);

  const torso = MeshBuilder.CreateCapsule('torso', { radius: 0.32, height: 1.05 }, scene);
  torso.position.y = 1.15;
  torso.material = bodyMat;
  shadowGen.addShadowCaster(torso);
  torso.parent = root;

  const head = MeshBuilder.CreateSphere('head', { diameter: 0.56, segments: 20 }, scene);
  head.position.y = 1.92;
  head.material = skinMat;
  shadowGen.addShadowCaster(head);
  head.parent = root;

  [-0.1, 0.1].forEach((ex) => {
    const eye = MeshBuilder.CreateSphere('eye', { diameter: 0.09 }, scene);
    eye.position.set(ex, 1.96, -0.24);
    eye.material = eyeMat;
    eye.parent = root;
  });

  const legs = [];
  [-0.16, 0.16].forEach((lx) => {
    const leg = MeshBuilder.CreateCapsule('leg', { radius: 0.13, height: 0.75 }, scene);
    leg.position.set(lx, 0.38, 0);
    leg.material = pantsMat;
    shadowGen.addShadowCaster(leg);
    leg.parent = root;
    legs.push(leg);
  });

  [-0.44, 0.44].forEach((ax) => {
    const arm = MeshBuilder.CreateCapsule('arm', { radius: 0.1, height: 0.75 }, scene);
    arm.position.set(ax, 1.15, 0);
    arm.material = bodyMat;
    shadowGen.addShadowCaster(arm);
    arm.parent = root;
    legs.push(arm);
  });

  const label = makeLabelPlane(scene, name || 'Oyuncu', colorHex || '#38bdf8', 2.0, 0.5);
  label.position.y = 2.6;
  label.parent = root;

  const accessorySlot = new TransformNode('accSlot', scene);
  accessorySlot.position.y = 2.15;
  accessorySlot.parent = root;

  return { root, legs, accessorySlot };
}

export function attachBabylonAccessory(scene, shadowGen, accessorySlot, accessory) {
  accessorySlot.getChildMeshes().forEach((m) => m.dispose());
  if (!accessory) return;

  const s = accessory.scale || 1.2;
  const col = accessory.color || '#a855f7';
  const mat = pbr(scene, `accMat-${Math.random()}`, col, 0.25, 0.35);

  if (accessory.kind === 'glasses') {
    [-0.18, 0.18].forEach((gx) => {
      const lens = MeshBuilder.CreateBox('accLens', { width: 0.25, height: 0.15, depth: 0.08 }, scene);
      lens.position.set(gx, -0.22, -0.28);
      lens.material = pbr(scene, 'glMat', '#020617', 0.9, 0.1);
      lens.parent = accessorySlot;
    });
  } else {
    const brim = MeshBuilder.CreateCylinder('accBrim', { diameter: 1.15 * s, height: 0.09 * s }, scene);
    brim.position.y = 0.05 * s;
    brim.material = mat;
    shadowGen.addShadowCaster(brim);
    brim.parent = accessorySlot;

    const top = MeshBuilder.CreateCylinder('accTop', { diameter: 0.72 * s, height: 0.65 * s }, scene);
    top.position.y = 0.4 * s;
    top.material = mat;
    shadowGen.addShadowCaster(top);
    top.parent = accessorySlot;

    const band = MeshBuilder.CreateCylinder('accBand', { diameter: 0.75 * s, height: 0.14 * s }, scene);
    band.position.y = 0.16 * s;
    band.material = pbr(scene, 'bandMat', '#facc15', 0.5, 0.2, '#eab308');
    band.parent = accessorySlot;
  }
}

export function buildBabylonEntity(scene, shadowGen, entity) {
  const root = new TransformNode(`ent-${entity.id}`, scene);
  const s = entity.scale || 1;
  const colHex = entity.color || '#f8fafc';
  const mainMat = pbr(scene, `m-${entity.id}`, colHex, 0.15, 0.4);
  const darkMat = pbr(scene, `d-${entity.id}`, '#0f172a', 0.2, 0.5);
  const whiteMat = pbr(scene, `w-${entity.id}`, '#ffffff', 0.05, 0.45);
  const legs = [];
  let shape = 'box';
  let halfExtents = [0.7, 0.7, 0.7];

  const add = (mesh) => {
    shadowGen.addShadowCaster(mesh);
    mesh.receiveShadow = true;
    mesh.parent = root;
    return mesh;
  };

  // Dynamic AI Blueprint Part Assembler
  if (Array.isArray(entity.parts) && entity.parts.length > 0) {
    const inner = new TransformNode(`inner-${entity.id}`, scene);
    inner.parent = root;

    let maxX = 0.6;
    let maxY = 1.2;
    let maxZ = 0.6;
    const wings = [];
    const arms = [];

    entity.parts.forEach((p, idx) => {
      const [sx, sy, sz] = p.size || [1, 1, 1];
      const [px, py, pz] = p.pos || [0, 0.5, 0];
      const [rx, ry, rz] = p.rot || [0, 0, 0];
      const mat = pbr(
        scene,
        `bp-${entity.id}-${idx}`,
        p.color || colHex,
        p.metal ?? 0.15,
        p.rough ?? 0.4,
        p.emissive || null
      );

      let mesh;
      if (p.shape === 'sphere') {
        mesh = MeshBuilder.CreateSphere(`p-${idx}`, { diameterX: sx, diameterY: sy, diameterZ: sz, segments: 20 }, scene);
      } else if (p.shape === 'capsule') {
        mesh = MeshBuilder.CreateCapsule(`p-${idx}`, { radius: sx * 0.5, height: Math.max(sx, sy) }, scene);
      } else if (p.shape === 'cylinder') {
        mesh = MeshBuilder.CreateCylinder(`p-${idx}`, { diameterTop: sx, diameterBottom: sz, height: sy, tessellation: 18 }, scene);
      } else if (p.shape === 'cone') {
        mesh = MeshBuilder.CreateCylinder(`p-${idx}`, { diameterTop: 0, diameterBottom: sx, height: sy, tessellation: 16 }, scene);
      } else if (p.shape === 'torus') {
        mesh = MeshBuilder.CreateTorus(`p-${idx}`, { diameter: sx, thickness: sy, tessellation: 28 }, scene);
      } else if (p.shape === 'poly') {
        mesh = MeshBuilder.CreatePolyhedron(`p-${idx}`, { type: 1, size: sx * 0.55 }, scene);
      } else {
        mesh = MeshBuilder.CreateBox(`p-${idx}`, { width: sx, height: sy, depth: sz }, scene);
      }

      mesh.position.set(px, py, pz);
      mesh.rotation.set(rx, ry, rz);
      mesh.material = mat;
      shadowGen.addShadowCaster(mesh);
      mesh.receiveShadow = true;
      mesh.parent = inner;

      if (p.tag === 'leg') legs.push(mesh);
      if (p.tag === 'wing') wings.push(mesh);
      if (p.tag === 'arm') arms.push(mesh);

      maxX = Math.max(maxX, Math.abs(px) + sx * 0.5);
      maxY = Math.max(maxY, py + sy * 0.5);
      maxZ = Math.max(maxZ, Math.abs(pz) + sz * 0.5);
    });

    if (entity.upsideDown) {
      inner.rotation.z = Math.PI;
      inner.position.y = maxY;
    }

    if (entity.kind === 'custom' && entity.label) {
      const lbl = makeLabelPlane(scene, entity.label, colHex, 2.7, 0.65);
      lbl.position.y = maxY + 0.9;
      lbl.parent = root;
    }

    root.scaling.setAll(s);
    return {
      root,
      legs,
      wings,
      arms,
      shape: 'box',
      halfExtents: [Math.min(2.5, maxX) * s, Math.min(4.0, maxY * 0.5) * s, Math.min(2.5, maxZ) * s],
    };
  }

  switch (entity.kind) {
    case 'cow': {
      const body = add(MeshBuilder.CreateCapsule('cowBody', { radius: 0.52, height: 1.85 }, scene));
      body.rotation.x = Math.PI / 2;
      body.position.y = 1.05;
      body.material = mainMat;

      const spot = add(MeshBuilder.CreateSphere('spot', { diameterX: 1.08, diameterY: 0.65, diameterZ: 0.75 }, scene));
      spot.position.set(0, 1.12, 0.1);
      spot.material = darkMat;

      const head = add(MeshBuilder.CreateSphere('cowHead', { diameter: 0.68, segments: 18 }, scene));
      head.position.set(0, 1.38, -1.05);
      head.material = mainMat;

      const snout = add(MeshBuilder.CreateSphere('snout', { diameterX: 0.52, diameterY: 0.34, diameterZ: 0.36 }, scene));
      snout.position.set(0, 1.24, -1.36);
      snout.material = pbr(scene, 'snoutMat', '#f9a8d4', 0.05, 0.5);

      [-0.22, 0.22].forEach((hx) => {
        const horn = add(MeshBuilder.CreateCylinder('horn', { diameterTop: 0.02, diameterBottom: 0.12, height: 0.32 }, scene));
        horn.position.set(hx, 1.78, -1.0);
        horn.material = pbr(scene, 'hornMat', '#fef08a', 0.2, 0.3);
      });

      [
        [-0.32, -0.55],
        [0.32, -0.55],
        [-0.32, 0.55],
        [0.32, 0.55],
      ].forEach(([lx, lz]) => {
        const leg = add(MeshBuilder.CreateCapsule('leg', { radius: 0.13, height: 0.8 }, scene));
        leg.position.set(lx, 0.4, lz);
        leg.material = mainMat;
        legs.push(leg);
      });
      halfExtents = [0.65, 0.85, 1.05];
      break;
    }

    case 'penguin': {
      const body = add(MeshBuilder.CreateCapsule('pengBody', { radius: 0.42, height: 1.2 }, scene));
      body.position.y = 0.72;
      body.material = mainMat;

      const belly = add(MeshBuilder.CreateSphere('belly', { diameterX: 0.65, diameterY: 0.85, diameterZ: 0.42 }, scene));
      belly.position.set(0, 0.68, -0.22);
      belly.material = whiteMat;

      const head = add(MeshBuilder.CreateSphere('pengHead', { diameter: 0.62 }, scene));
      head.position.set(0, 1.32, 0);
      head.material = mainMat;

      const beak = add(MeshBuilder.CreateCylinder('beak', { diameterTop: 0.02, diameterBottom: 0.18, height: 0.32 }, scene));
      beak.rotation.x = -Math.PI / 2;
      beak.position.set(0, 1.28, -0.38);
      beak.material = pbr(scene, 'beakMat', '#f97316', 0.1, 0.4);

      [-0.18, 0.18].forEach((fx) => {
        const foot = add(MeshBuilder.CreateBox('foot', { width: 0.22, height: 0.12, depth: 0.34 }, scene));
        foot.position.set(fx, 0.08, -0.1);
        foot.material = pbr(scene, 'footMat', '#f97316', 0.1, 0.4);
        legs.push(foot);
      });
      halfExtents = [0.46, 0.78, 0.46];
      break;
    }

    case 'car': {
      const carPaint = pbr(scene, `car-${entity.id}`, colHex, 0.82, 0.18);
      const glassMat = pbr(scene, `glass-${entity.id}`, '#bae6fd', 0.9, 0.08);
      const lightMat = pbr(scene, `hl-${entity.id}`, '#fef08a', 0.1, 0.2, '#fde047');

      const body = add(MeshBuilder.CreateBox('chassis', { width: 1.55, height: 0.55, depth: 2.9 }, scene));
      body.position.y = 0.55;
      body.material = carPaint;

      const cabin = add(MeshBuilder.CreateBox('cabin', { width: 1.28, height: 0.52, depth: 1.45 }, scene));
      cabin.position.set(0, 1.02, 0.1);
      cabin.material = glassMat;

      [-0.5, 0.5].forEach((hx) => {
        const hl = add(MeshBuilder.CreateSphere('hl', { diameter: 0.2 }, scene));
        hl.position.set(hx, 0.58, -1.45);
        hl.material = lightMat;
      });

      [
        [-0.78, -0.92],
        [0.78, -0.92],
        [-0.78, 0.92],
        [0.78, 0.92],
      ].forEach(([wx, wz]) => {
        const wheel = add(MeshBuilder.CreateCylinder('wheel', { diameter: 0.64, height: 0.24, tessellation: 20 }, scene));
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 0.32, wz);
        wheel.material = darkMat;
      });
      halfExtents = [0.85, 0.65, 1.5];
      break;
    }

    case 'house': {
      const baseY = entity.walking ? 1.1 : 0;
      const walls = add(MeshBuilder.CreateBox('walls', { width: 2.2, height: 1.7, depth: 2.2 }, scene));
      walls.position.y = baseY + 0.85;
      walls.material = mainMat;

      const roof = add(MeshBuilder.CreateCylinder('roof', { diameterTop: 0, diameterBottom: 3.1, height: 1.25, tessellation: 4 }, scene));
      roof.rotation.y = Math.PI / 4;
      roof.position.y = baseY + 2.3;
      roof.material = pbr(scene, 'roofMat', '#dc2626', 0.1, 0.5);

      const winMat = pbr(scene, 'winMat', '#fef08a', 0.1, 0.2, '#facc15');
      [-0.55, 0.55].forEach((wx) => {
        const w = add(MeshBuilder.CreateBox('win', { width: 0.42, height: 0.42, depth: 0.1 }, scene));
        w.position.set(wx, baseY + 1.0, -1.12);
        w.material = winMat;
      });

      if (entity.walking) {
        [
          [-0.7, -0.7],
          [0.7, -0.7],
          [-0.7, 0.7],
          [0.7, 0.7],
        ].forEach(([lx, lz]) => {
          const leg = add(MeshBuilder.CreateCapsule('leg', { radius: 0.18, height: 1.2 }, scene));
          leg.position.set(lx, 0.6, lz);
          leg.material = pbr(scene, 'hLeg', '#78350f', 0.05, 0.7);
          legs.push(leg);
        });
      }
      halfExtents = [1.15, entity.walking ? 1.65 : 1.35, 1.15];
      break;
    }

    case 'ball': {
      shape = 'sphere';
      const ball = add(MeshBuilder.CreateSphere('ball', { diameter: 1.7, segments: 28 }, scene));
      ball.position.y = 0.85;
      ball.material = pbr(scene, `ball-${entity.id}`, colHex, 0.35, 0.2);

      const ring = add(MeshBuilder.CreateTorus('ring', { diameter: 1.72, thickness: 0.1, tessellation: 32 }, scene));
      ring.position.y = 0.85;
      ring.material = whiteMat;
      halfExtents = [0.85, 0.85, 0.85];
      break;
    }

    case 'ufo': {
      const saucer = add(MeshBuilder.CreateSphere('saucer', { diameterX: 2.8, diameterY: 0.55, diameterZ: 2.8, segments: 24 }, scene));
      saucer.position.y = 0.8;
      saucer.material = pbr(scene, 'ufoMetal', '#94a3b8', 0.9, 0.15);

      const dome = add(MeshBuilder.CreateSphere('dome', { diameter: 1.3, segments: 20 }, scene));
      dome.position.y = 1.05;
      dome.material = pbr(scene, `ufoDome-${entity.id}`, colHex, 0.2, 0.1, colHex);
      halfExtents = [1.35, 0.7, 1.35];
      break;
    }

    case 'rocket': {
      const body = add(MeshBuilder.CreateCylinder('rBody', { diameter: 0.8, height: 1.85, tessellation: 20 }, scene));
      body.position.y = 1.0;
      body.material = whiteMat;

      const nose = add(MeshBuilder.CreateCylinder('rNose', { diameterTop: 0, diameterBottom: 0.82, height: 0.7, tessellation: 20 }, scene));
      nose.position.y = 2.25;
      nose.material = mainMat;

      const flame = add(MeshBuilder.CreateCylinder('rFlame', { diameterTop: 0.55, diameterBottom: 0, height: 0.65 }, scene));
      flame.position.y = -0.2;
      flame.material = pbr(scene, 'flame', '#f97316', 0, 0.5, '#fb923c');
      halfExtents = [0.5, 1.3, 0.5];
      break;
    }

    case 'tree': {
      const trunk = add(MeshBuilder.CreateCylinder('trunk', { diameterTop: 0.35, diameterBottom: 0.52, height: 1.25 }, scene));
      trunk.position.y = 0.62;
      trunk.material = pbr(scene, 'bark', '#78350f', 0.05, 0.85);

      [1.6, 2.25, 2.8].forEach((cy, idx) => {
        const cone = add(MeshBuilder.CreateCylinder('crown', { diameterTop: 0, diameterBottom: 2.1 - idx * 0.45, height: 1.2, tessellation: 14 }, scene));
        cone.position.y = cy;
        cone.material = mainMat;
      });
      halfExtents = [0.9, 1.5, 0.9];
      break;
    }

    case 'custom': {
      const crystal = add(MeshBuilder.CreatePolyhedron('poly', { type: 1, size: 0.85 }, scene));
      crystal.position.y = entity.walking ? 1.25 : 0.95;
      crystal.material = pbr(scene, `cust-${entity.id}`, colHex, 0.4, 0.2, colHex);

      const ring = add(MeshBuilder.CreateTorus('cRing', { diameter: 2.1, thickness: 0.1, tessellation: 32 }, scene));
      ring.position.y = crystal.position.y;
      ring.rotation.x = Math.PI / 3;
      ring.material = pbr(scene, 'ringMat', '#ffffff', 0.9, 0.1, '#38bdf8');

      if (entity.walking) {
        [
          [-0.35, -0.35],
          [0.35, -0.35],
          [-0.35, 0.35],
          [0.35, 0.35],
        ].forEach(([lx, lz]) => {
          const leg = add(MeshBuilder.CreateCapsule('leg', { radius: 0.12, height: 0.72 }, scene));
          leg.position.set(lx, 0.36, lz);
          leg.material = mainMat;
          legs.push(leg);
        });
      }

      const lbl = makeLabelPlane(scene, entity.label || 'Kaos', colHex, 2.7, 0.68);
      lbl.position.y = crystal.position.y + 1.4;
      lbl.parent = root;
      halfExtents = [0.9, entity.walking ? 1.15 : 0.9, 0.9];
      break;
    }

    default: {
      const sphereOrBox = add(
        entity.kind === 'meteor' || entity.kind === 'diamond' || entity.kind === 'apple'
          ? MeshBuilder.CreatePolyhedron('gem', { type: 2, size: 0.8 }, scene)
          : MeshBuilder.CreateBox('prop', { width: 1.2, height: 1.1, depth: 1.2 }, scene)
      );
      sphereOrBox.position.y = 0.75;
      sphereOrBox.material = mainMat;

      const lbl = makeLabelPlane(scene, entity.label || entity.kind, colHex, 2.0, 0.5);
      lbl.position.y = 1.9;
      lbl.parent = root;
      halfExtents = [0.75, 0.75, 0.75];
      break;
    }
  }

  root.scaling.setAll(s);
  return { root, legs, shape, halfExtents: halfExtents.map((v) => v * s) };
}
