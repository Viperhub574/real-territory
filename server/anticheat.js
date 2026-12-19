// Anti-cheat, physical movement verification, and polygon loop-closure geometry
export const CELL_SIZE_DEG = 0.00015;
export const CELL_AREA_M2 = 215;

export function toCell(lat, lng) {
  const latIdx = Math.floor(lat / CELL_SIZE_DEG);
  const lngIdx = Math.floor(lng / CELL_SIZE_DEG);
  return {
    cellId: `${latIdx}:${lngIdx}`,
    latIdx,
    lngIdx,
  };
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Computes approximate area in m² for a [lat, lng] polygon using local equirectangular projection + Shoelace.
 */
export function polygonAreaM2(coords) {
  if (!coords || coords.length < 3) return 0;
  const refLat = coords[0][0];
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos((refLat * Math.PI) / 180);

  let area = 0;
  for (let i = 0; i < coords.length; i++) {
    const j = (i + 1) % coords.length;
    const xi = coords[i][1] * mPerDegLng;
    const yi = coords[i][0] * mPerDegLat;
    const xj = coords[j][1] * mPerDegLng;
    const yj = coords[j][0] * mPerDegLat;
    area += xi * yj - xj * yi;
  }
  return Math.abs(area) / 2;
}

function segmentsIntersect(a1, a2, b1, b2) {
  const ccw = (p1, p2, p3) => (p3[0] - p1[0]) * (p2[1] - p1[1]) > (p2[0] - p1[0]) * (p3[1] - p1[1]);
  return ccw(a1, b1, b2) !== ccw(a2, b1, b2) && ccw(a1, a2, b1) !== ccw(a1, a2, b2);
}

/**
 * Detects if the latest point on `trail` closes a loop with an earlier part of `trail`.
 * Returns the closed loop polygon coordinates or null.
 */
export function detectLoopClosure(trail) {
  if (!trail || trail.length < 6) return null;
  const lastIdx = trail.length - 1;
  const latest = trail[lastIdx];
  const prev = trail[lastIdx - 1];

  // Check earlier points (skipping the last 4 points so adjacent jitter never triggers)
  for (let i = 0; i <= lastIdx - 5; i++) {
    const dist = haversineMeters(latest[0], latest[1], trail[i][0], trail[i][1]);
    if (dist <= 9) {
      const loop = trail.slice(i, lastIdx + 1);
      if (polygonAreaM2(loop) >= 12) return loop;
    }
    if (i < lastIdx - 5 && segmentsIntersect(prev, latest, trail[i], trail[i + 1])) {
      const loop = trail.slice(i + 1, lastIdx + 1);
      if (polygonAreaM2(loop) >= 12) return loop;
    }
  }
  return null;
}

/**
 * Validates whether a GPS + Motion update represents genuine physical walking.
 */
export function validateMovement(prevState, nextPayload) {
  const { lat, lng, accuracy, timestamp, motion } = nextPayload;

  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return { valid: false, reason: 'INVALID_COORDS' };
  }

  if (accuracy != null && accuracy > 75) {
    return { valid: false, reason: 'LOW_GPS_ACCURACY', detail: `Konum doğruluğu düşük (${Math.round(accuracy)}m)` };
  }

  if (!prevState || prevState.lat == null || prevState.lng == null) {
    return { valid: true, distance: 0, speed: 0, detectedSteps: motion?.detectedSteps || 0, sensorAvailable: Boolean(motion?.sensorAvailable), seq: motion?.seq };
  }

  const dtSec = Math.max(0.4, (timestamp - prevState.timestamp) / 1000);
  const dist = haversineMeters(prevState.lat, prevState.lng, lat, lng);
  const speed = dist / dtSec;

  if (speed > 11.5 && dist > 20) {
    return {
      valid: false,
      reason: 'SPEED_VIOLATION',
      detail: `Hız limiti aşıldı (${speed.toFixed(1)} m/s) — GPS sıçraması/araç reddedildi`,
    };
  }

  if (motion?.seq != null && prevState?.lastSeq != null && motion.seq <= prevState.lastSeq) {
    return { valid: false, reason: 'DUPLICATE_PACKET', detail: 'Tekrarlanan sensör paketi reddedildi' };
  }

  const detectedSteps = motion?.sensorAvailable ? (motion?.detectedSteps || 0) : 0;
  if (motion?.isShaking || motion?.isImpact) {
    return { valid: false, reason: 'SHAKE_OR_IMPACT', detail: 'Şiddetli telefon sallama tespit edildi!' };
  }
  if (motion?.isJumping) {
    return { valid: false, reason: 'JUMP_DETECTED', detail: 'Zıplama tespit edildi!' };
  }

  if (dist < 0.5 && detectedSteps <= 0) {
    return { valid: false, reason: 'STATIONARY', detail: 'Sabit duruluyor' };
  }

  // Keep real GPS distance strictly separate from step count
  return {
    valid: true,
    distance: dist >= 0.5 ? dist : 0,
    speed,
    detectedSteps,
    sensorAvailable: Boolean(motion?.sensorAvailable),
    seq: motion?.seq,
  };
}
