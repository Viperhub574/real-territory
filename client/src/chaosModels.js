import * as THREE from 'three';

function stdMat(color, roughness = 0.55, metalness = 0.1, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}

export function buildPlayerMesh(name, colorHex) {
  const group = new THREE.Group();
  const color = new THREE.Color(colorHex || '#38bdf8');

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.9, 0.42), stdMat(color));
  torso.position.y = 1.15;
  torso.castShadow = true;
  group.add(torso);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), stdMat(0xf1c27d));
  head.position.y = 1.88;
  head.castShadow = true;
  group.add(head);

  [-0.12, 0.12].forEach((ex) => {
    const eye = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.05), stdMat(0x0f172a));
    eye.position.set(ex, 1.92, -0.25);
    group.add(eye);
  });

  const legs = [];
  [-0.18, 0.18].forEach((lx) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.7, 0.28), stdMat(0x1e293b));
    leg.position.set(lx, 0.35, 0);
    leg.castShadow = true;
    group.add(leg);
    legs.push(leg);
  });

  [-0.48, 0.48].forEach((ax) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.75, 0.24), stdMat(color));
    arm.position.set(ax, 1.15, 0);
    arm.castShadow = true;
    group.add(arm);
    legs.push(arm);
  });

  // Nameplate
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.beginPath();
  ctx.roundRect(8, 8, 240, 48, 16);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name || 'Oyuncu', 128, 34);

  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true })
  );
  sprite.position.y = 2.5;
  sprite.scale.set(2.0, 0.5, 1);
  group.add(sprite);

  group.userData.legs = legs;
  return group;
}

export function buildChaosModel(entity) {
  const group = new THREE.Group();
  const s = entity.scale || 1;
  const col = new THREE.Color(entity.color || '#f8fafc');
  const legs = [];
  let shape = 'box';
  let halfExtents = [0.7, 0.7, 0.7];

  switch (entity.kind) {
    case 'cow': {
      const body = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.9, 1.7), stdMat(col));
      body.position.y = 1.05;
      body.castShadow = true;
      group.add(body);

      // Black spots
      const spot = new THREE.Mesh(new THREE.BoxGeometry(1.14, 0.45, 0.65), stdMat(0x1e293b));
      spot.position.set(0, 1.15, 0.15);
      group.add(spot);

      const head = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.6, 0.65), stdMat(col));
      head.position.set(0, 1.35, -1.05);
      head.castShadow = true;
      group.add(head);

      const snout = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.28, 0.2), stdMat(0xf9a8d4));
      snout.position.set(0, 1.2, -1.4);
      group.add(snout);

      [-0.26, 0.26].forEach((hx) => {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.3, 6), stdMat(0xfef08a));
        horn.position.set(hx, 1.75, -1.0);
        group.add(horn);
      });

      [
        [-0.35, -0.55],
        [0.35, -0.55],
        [-0.35, 0.55],
        [0.35, 0.55],
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.75, 0.24), stdMat(col));
        leg.position.set(lx, 0.38, lz);
        leg.castShadow = true;
        group.add(leg);
        legs.push(leg);
      });
      halfExtents = [0.7, 0.85, 1.0];
      break;
    }

    case 'penguin': {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.95, 12), stdMat(col));
      body.position.y = 0.65;
      body.castShadow = true;
      group.add(body);

      const belly = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.72, 0.22), stdMat(0xf8fafc));
      belly.position.set(0, 0.62, -0.28);
      group.add(belly);

      const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 12), stdMat(col));
      head.position.set(0, 1.25, 0);
      head.castShadow = true;
      group.add(head);

      const beak = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.28, 6), stdMat(0xf97316));
      beak.rotation.x = -Math.PI / 2;
      beak.position.set(0, 1.22, -0.38);
      group.add(beak);

      [-0.18, 0.18].forEach((fx) => {
        const foot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.32), stdMat(0xf97316));
        foot.position.set(fx, 0.08, -0.08);
        group.add(foot);
        legs.push(foot);
      });
      halfExtents = [0.45, 0.75, 0.45];
      break;
    }

    case 'car': {
      const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.55, 2.8), stdMat(col, 0.25, 0.6));
      chassis.position.y = 0.55;
      chassis.castShadow = true;
      group.add(chassis);

      const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.52, 1.4), stdMat(0xbae6fd, 0.15, 0.4));
      cabin.position.set(0, 1.05, 0.1);
      cabin.castShadow = true;
      group.add(cabin);

      [
        [-0.78, -0.9],
        [0.78, -0.9],
        [-0.78, 0.9],
        [0.78, 0.9],
      ].forEach(([wx, wz]) => {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.22, 14), stdMat(0x0f172a, 0.8));
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(wx, 0.32, wz);
        wheel.castShadow = true;
        group.add(wheel);
      });
      halfExtents = [0.85, 0.65, 1.45];
      break;
    }

    case 'house': {
      const baseY = entity.walking ? 1.1 : 0;
      const walls = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.7, 2.2), stdMat(col));
      walls.position.y = baseY + 0.85;
      walls.castShadow = true;
      group.add(walls);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(1.85, 1.2, 4), stdMat(0xdc2626));
      roof.rotation.y = Math.PI / 4;
      roof.position.y = baseY + 2.3;
      roof.castShadow = true;
      group.add(roof);

      const door = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.95, 0.1), stdMat(0x451a03));
      door.position.set(0, baseY + 0.48, -1.12);
      group.add(door);

      if (entity.walking) {
        [
          [-0.7, -0.7],
          [0.7, -0.7],
          [-0.7, 0.7],
          [0.7, 0.7],
        ].forEach(([lx, lz]) => {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.15, 0.3), stdMat(0x78350f));
          leg.position.set(lx, 0.58, lz);
          leg.castShadow = true;
          group.add(leg);
          legs.push(leg);
        });
      }
      halfExtents = [1.15, entity.walking ? 1.65 : 1.35, 1.15];
      break;
    }

    case 'ball': {
      shape = 'sphere';
      const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.85, 24, 24), stdMat(col, 0.3, 0.2));
      sphere.position.y = 0.85;
      sphere.castShadow = true;
      group.add(sphere);

      const band = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.06, 8, 24), stdMat(0xffffff));
      band.position.y = 0.85;
      group.add(band);
      halfExtents = [0.85, 0.85, 0.85];
      break;
    }

    case 'ufo': {
      const saucer = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 0.9, 0.35, 20), stdMat(0x94a3b8, 0.2, 0.85));
      saucer.position.y = 0.8;
      saucer.castShadow = true;
      group.add(saucer);
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.65, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), stdMat(col, 0.1, 0.3, { emissive: col, emissiveIntensity: 0.4 }));
      dome.position.y = 0.92;
      group.add(dome);
      halfExtents = [1.3, 0.65, 1.3];
      break;
    }

    case 'rocket': {
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.42, 1.8, 16), stdMat(0xf8fafc, 0.3, 0.4));
      body.position.y = 1.0;
      body.castShadow = true;
      group.add(body);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.39, 0.65, 16), stdMat(col));
      nose.position.y = 2.22;
      group.add(nose);
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.6, 10), new THREE.MeshBasicMaterial({ color: 0xf97316 }));
      flame.rotation.x = Math.PI;
      flame.position.y = -0.15;
      group.add(flame);
      halfExtents = [0.5, 1.25, 0.5];
      break;
    }

    case 'plane': {
      const fuse = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 2.4), stdMat(col, 0.3, 0.5));
      fuse.position.y = 0.7;
      fuse.castShadow = true;
      group.add(fuse);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.1, 0.75), stdMat(0x38bdf8, 0.3, 0.5));
      wing.position.set(0, 0.75, -0.2);
      wing.castShadow = true;
      group.add(wing);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.55, 0.45), stdMat(0xef4444));
      tail.position.set(0, 1.05, 1.0);
      group.add(tail);
      halfExtents = [1.4, 0.5, 1.2];
      break;
    }

    case 'tree': {
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.3, 1.2, 10), stdMat(0x78350f));
      trunk.position.y = 0.6;
      trunk.castShadow = true;
      group.add(trunk);
      const crown = new THREE.Mesh(new THREE.ConeGeometry(1.05, 1.9, 10), stdMat(col));
      crown.position.y = 1.95;
      crown.castShadow = true;
      group.add(crown);
      halfExtents = [0.85, 1.4, 0.85];
      break;
    }

    case 'snowman': {
      [0.45, 0.98, 1.42].forEach((y, idx) => {
        const r = 0.45 - idx * 0.1;
        const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 14), stdMat(0xffffff));
        ball.position.y = y;
        ball.castShadow = true;
        group.add(ball);
      });
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.25, 6), stdMat(0xf97316));
      nose.rotation.x = -Math.PI / 2;
      nose.position.set(0, 1.42, -0.35);
      group.add(nose);
      halfExtents = [0.48, 0.85, 0.48];
      break;
    }

    case 'dino':
    case 'robot':
    case 'alien':
    case 'cat':
    case 'dog':
    case 'duck':
    case 'sheep': {
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.85, 1.2), stdMat(col));
      body.position.y = 0.95;
      body.castShadow = true;
      group.add(body);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.62), stdMat(col));
      head.position.set(0, 1.55, -0.55);
      head.castShadow = true;
      group.add(head);
      [-0.14, 0.14].forEach((ex) => {
        const eye = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.08), stdMat(0x0f172a));
        eye.position.set(ex, 1.62, -0.88);
        group.add(eye);
      });
      [
        [-0.28, -0.38],
        [0.28, -0.38],
        [-0.28, 0.38],
        [0.28, 0.38],
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.58, 0.22), stdMat(col));
        leg.position.set(lx, 0.29, lz);
        leg.castShadow = true;
        group.add(leg);
        legs.push(leg);
      });
      halfExtents = [0.6, 0.9, 0.8];
      break;
    }

    case 'meteor': {
      shape = 'sphere';
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95, 1), stdMat(col, 0.9, 0.1));
      rock.position.y = 0.95;
      rock.castShadow = true;
      group.add(rock);
      halfExtents = [0.95, 0.95, 0.95];
      break;
    }

    case 'diamond': {
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.85, 0), stdMat(col, 0.1, 0.8, { emissive: col, emissiveIntensity: 0.35 }));
      gem.position.y = 0.9;
      gem.castShadow = true;
      group.add(gem);
      halfExtents = [0.75, 0.85, 0.75];
      break;
    }

    case 'trampoline': {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.22, 24), stdMat(col));
      pad.position.y = 0.35;
      pad.castShadow = true;
      group.add(pad);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(1.5, 0.12, 10, 24), stdMat(0x0f172a));
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.4;
      group.add(rim);
      halfExtents = [1.5, 0.35, 1.5];
      break;
    }

    case 'toilet': {
      const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.32, 0.6, 16), stdMat(0xffffff));
      bowl.position.y = 0.35;
      bowl.castShadow = true;
      group.add(bowl);
      const tank = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.75, 0.28), stdMat(0xf8fafc));
      tank.position.set(0, 0.8, 0.32);
      tank.castShadow = true;
      group.add(tank);
      halfExtents = [0.45, 0.6, 0.5];
      break;
    }

    case 'custom': {
      const core = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.75, 0),
        stdMat(col, 0.25, 0.4, { emissive: col, emissiveIntensity: 0.35 })
      );
      core.position.y = entity.walking ? 1.25 : 0.85;
      core.castShadow = true;
      group.add(core);

      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.95, 0.08, 8, 24),
        stdMat(0xffffff, 0.2, 0.8)
      );
      ring.position.y = core.position.y;
      ring.rotation.x = Math.PI / 3;
      group.add(ring);

      if (entity.walking) {
        [
          [-0.35, -0.35],
          [0.35, -0.35],
          [-0.35, 0.35],
          [0.35, 0.35],
        ].forEach(([lx, lz]) => {
          const leg = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.7, 0.22), stdMat(col));
          leg.position.set(lx, 0.35, lz);
          leg.castShadow = true;
          group.add(leg);
          legs.push(leg);
        });
      }

      // Floating label with whatever the user typed
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      ctx.beginPath();
      ctx.roundRect(12, 16, 488, 96, 22);
      ctx.fill();
      ctx.strokeStyle = entity.color || '#38bdf8';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 32px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(entity.label || 'Kaos', 256, 66);

      const labelSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true })
      );
      labelSprite.position.y = core.position.y + 1.35;
      labelSprite.scale.set(2.8, 0.7, 1);
      group.add(labelSprite);

      halfExtents = [0.85, entity.walking ? 1.1 : 0.85, 0.85];
      break;
    }

    default: {
      // Pizza, burger, cake, box, table, chair, etc. -> stylized 3D prop
      const mesh = new THREE.Mesh(
        entity.kind === 'pizza' || entity.kind === 'cake' || entity.kind === 'burger'
          ? new THREE.CylinderGeometry(0.75, 0.75, 0.45, 16)
          : new THREE.BoxGeometry(1.1, 1.1, 1.1),
        stdMat(col)
      );
      mesh.position.y = 0.55;
      mesh.castShadow = true;
      group.add(mesh);
      halfExtents = [0.65, 0.55, 0.65];
      break;
    }
  }

  group.scale.setScalar(s);
  group.userData.legs = legs;
  group.userData.shape = shape;
  group.userData.halfExtents = halfExtents.map((v) => v * s);
  return group;
}
