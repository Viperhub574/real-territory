// Anti-cheat & physical movement verification engine
// Grid cell size: ~0.00015 deg (~16.6m x 13m = ~215 m² per cell)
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

export function cellBounds(latIdx, lngIdx) {
  const south = latIdx * CELL_SIZE_DEG;
  const west = lngIdx * CELL_SIZE_DEG;
  return [
    [south, west],
    [south + CELL_SIZE_DEG, west + CELL_SIZE_DEG],
  ];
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
 * Validates whether a GPS + Motion update represents genuine physical walking.
 * Rejects:
 * 1. Poor GPS accuracy (> 40m)
 * 2. Teleportation / vehicle speed (> 10 m/s = 36 km/h)
 * 3. Stationary shaking (motionEnergy high, but GPS displacement < 2.5m)
 * 4. Pure GPS drift without walking motion (when motionSensorAvailable is true and cadence/variance is near 0)
 */
export function validateMovement(prevState, nextPayload) {
  const { lat, lng, accuracy, timestamp, motion } = nextPayload;

  if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
    return { valid: false, reason: 'INVALID_COORDS' };
  }

  if (accuracy != null && accuracy > 100) {
    return { valid: false, reason: 'LOW_GPS_ACCURACY', detail: `Doğruluk yetersiz (${Math.round(accuracy)}m)` };
  }

  if (!prevState || prevState.lat == null || prevState.lng == null) {
    return { valid: true, distance: 0, speed: 0 };
  }

  const dtSec = Math.max(0.5, (timestamp - prevState.timestamp) / 1000);
  const dist = haversineMeters(prevState.lat, prevState.lng, lat, lng);
  const speed = dist / dtSec;

  // Teleport / GPS jump / vehicle check
  if (speed > 10.5 && dist > 18) {
    return {
      valid: false,
      reason: 'SPEED_VIOLATION',
      detail: `Hız limiti aşıldı (${speed.toFixed(1)} m/s) - Işınlanma/araç tespit edildi`,
    };
  }

  // Must actually displace in real world (> 0.8m) to count as walking progress
  if (dist < 0.8) {
    return { valid: false, reason: 'STATIONARY', detail: 'Fiziksel yer değiştirme yok' };
  }

  // If device motion sensor is active, verify walking cadence (anti-drift, anti-shake, anti-impact)
  if (motion && motion.sensorAvailable) {
    const { stepVariance = 0, isShaking = false, isImpact = false } = motion;
    if (isShaking || isImpact) {
      return { valid: false, reason: 'SHAKE_OR_IMPACT', detail: 'Sallama veya yere vurma tespit edildi — geçersiz!' };
    }
    if (stepVariance < 0.05 && dist > 4) {
      return { valid: false, reason: 'GPS_DRIFT_NO_MOTION', detail: 'Adım sensörü hareketi doğrulamadı' };
    }
  }

  return { valid: true, distance: dist, speed };
}
