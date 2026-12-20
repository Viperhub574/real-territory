// AI Semantic Interpreter Layer for Random World: Chaos
// Turkish-safe matching + 50+ multi-part 3D recipes + optional LLM interpretation.

const COLOR_DICT = [
  { words: ['pembe', 'pink'], hex: '#ec4899' },
  { words: ['kırmızı', 'kirmizi', 'red'], hex: '#ef4444' },
  { words: ['mavi', 'blue', 'lacivert', 'turkuaz'], hex: '#38bdf8' },
  { words: ['yeşil', 'yesil', 'green', 'zümrüt'], hex: '#22c55e' },
  { words: ['sarı', 'sari', 'yellow'], hex: '#facc15' },
  { words: ['altın', 'altin', 'gold'], hex: '#f59e0b' },
  { words: ['mor', 'purple', 'lila', 'eflatun'], hex: '#a855f7' },
  { words: ['turuncu', 'orange'], hex: '#f97316' },
  { words: ['siyah', 'black', 'karanlık', 'kara'], hex: '#1e293b' },
  { words: ['beyaz', 'white', 'kar'], hex: '#f8fafc' },
  { words: ['gri', 'gray', 'gümüş', 'metal'], hex: '#94a3b8' },
  { words: ['kahverengi', 'kahve', 'brown'], hex: '#92400e' },
];

function hasWord(low, list) {
  return list.some((w) => low.includes(w));
}

const fourLegs = (col, x = 0.32, z = 0.52, h = 0.75, r = 0.22) => [
  { shape: 'capsule', pos: [-x, h * 0.5, -z], size: [r, h, r], color: col, tag: 'leg' },
  { shape: 'capsule', pos: [x, h * 0.5, -z], size: [r, h, r], color: col, tag: 'leg' },
  { shape: 'capsule', pos: [-x, h * 0.5, z], size: [r, h, r], color: col, tag: 'leg' },
  { shape: 'capsule', pos: [x, h * 0.5, z], size: [r, h, r], color: col, tag: 'leg' },
];

const RECIPES = {
  elephant: (col) => [
    { shape: 'capsule', pos: [0, 1.25, 0], size: [1.3, 2.2, 1.3], rot: [Math.PI / 2, 0, 0], color: col || '#94a3b8' },
    { shape: 'sphere', pos: [0, 1.55, -1.25], size: [1.05, 1.05, 1.05], color: col || '#94a3b8' },
    { shape: 'cylinder', pos: [0, 1.1, -1.85], size: [0.28, 1.1, 0.28], rot: [Math.PI / 4, 0, 0], color: col || '#94a3b8', tag: 'arm' },
    { shape: 'box', pos: [-0.72, 1.6, -1.05], size: [0.15, 0.85, 0.75], rot: [0, 0.3, 0], color: col || '#94a3b8' },
    { shape: 'box', pos: [0.72, 1.6, -1.05], size: [0.15, 0.85, 0.75], rot: [0, -0.3, 0], color: col || '#94a3b8' },
    { shape: 'cone', pos: [-0.28, 1.28, -1.78], size: [0.14, 0.65, 0.14], rot: [-Math.PI / 2.2, 0, 0], color: '#fef9c3' },
    { shape: 'cone', pos: [0.28, 1.28, -1.78], size: [0.14, 0.65, 0.14], rot: [-Math.PI / 2.2, 0, 0], color: '#fef9c3' },
    ...fourLegs(col || '#94a3b8', 0.45, 0.65, 1.0, 0.32),
  ],
  dog: (col) => [
    { shape: 'capsule', pos: [0, 0.82, 0], size: [0.75, 1.45, 0.75], rot: [Math.PI / 2, 0, 0], color: col || '#b45309' },
    { shape: 'sphere', pos: [0, 1.15, -0.82], size: [0.58, 0.56, 0.62], color: col || '#b45309' },
    { shape: 'box', pos: [0, 1.04, -1.14], size: [0.26, 0.22, 0.28], color: '#78350f' },
    { shape: 'box', pos: [-0.28, 1.28, -0.78], size: [0.12, 0.34, 0.2], rot: [0, 0, 0.25], color: '#451a03' },
    { shape: 'box', pos: [0.28, 1.28, -0.78], size: [0.12, 0.34, 0.2], rot: [0, 0, -0.25], color: '#451a03' },
    { shape: 'cylinder', pos: [0, 1.05, 0.75], size: [0.1, 0.5, 0.1], rot: [-0.6, 0, 0], color: col || '#b45309' },
    ...fourLegs(col || '#b45309', 0.24, 0.45, 0.65, 0.18),
  ],
  cat: (col) => [
    { shape: 'capsule', pos: [0, 0.68, 0], size: [0.56, 1.2, 0.56], rot: [Math.PI / 2, 0, 0], color: col || '#f97316' },
    { shape: 'sphere', pos: [0, 0.98, -0.66], size: [0.48, 0.46, 0.48], color: col || '#f97316' },
    { shape: 'cone', pos: [-0.17, 1.28, -0.66], size: [0.16, 0.24, 0.16], color: col || '#f97316' },
    { shape: 'cone', pos: [0.17, 1.28, -0.66], size: [0.16, 0.24, 0.16], color: col || '#f97316' },
    { shape: 'cylinder', pos: [0, 0.96, 0.68], size: [0.08, 0.65, 0.08], rot: [-0.5, 0, 0], color: col || '#f97316' },
    ...fourLegs(col || '#f97316', 0.18, 0.38, 0.52, 0.14),
  ],
  horse: (col) => [
    { shape: 'capsule', pos: [0, 1.25, 0], size: [0.9, 1.9, 0.9], rot: [Math.PI / 2, 0, 0], color: col || '#78350f' },
    { shape: 'cylinder', pos: [0, 1.85, -0.85], size: [0.35, 0.9, 0.45], rot: [0.45, 0, 0], color: col || '#78350f' },
    { shape: 'box', pos: [0, 2.2, -1.25], size: [0.38, 0.42, 0.78], rot: [0.3, 0, 0], color: col || '#78350f' },
    ...fourLegs(col || '#78350f', 0.28, 0.6, 1.1, 0.18),
  ],
  rabbit: (col) => [
    { shape: 'sphere', pos: [0, 0.55, 0], size: [0.65, 0.62, 0.8], color: col || '#f8fafc' },
    { shape: 'sphere', pos: [0, 0.96, -0.35], size: [0.45, 0.42, 0.45], color: col || '#f8fafc' },
    { shape: 'capsule', pos: [-0.14, 1.38, -0.32], size: [0.12, 0.55, 0.12], color: '#f9a8d4' },
    { shape: 'capsule', pos: [0.14, 1.38, -0.32], size: [0.12, 0.55, 0.12], color: '#f9a8d4' },
    ...fourLegs(col || '#f8fafc', 0.2, 0.28, 0.35, 0.14),
  ],
  spider: (col) => {
    const c = col || '#0f172a';
    const parts = [
      { shape: 'sphere', pos: [0, 0.55, 0.35], size: [0.85, 0.68, 0.95], color: c },
      { shape: 'sphere', pos: [0, 0.55, -0.35], size: [0.55, 0.48, 0.55], color: c },
      { shape: 'sphere', pos: [-0.14, 0.65, -0.6], size: [0.12, 0.12, 0.12], color: '#ef4444', emissive: '#ef4444' },
      { shape: 'sphere', pos: [0.14, 0.65, -0.6], size: [0.12, 0.12, 0.12], color: '#ef4444', emissive: '#ef4444' },
    ];
    [-0.45, -0.15, 0.15, 0.45].forEach((z) => {
      parts.push({ shape: 'cylinder', pos: [-0.75, 0.35, z], size: [0.08, 1.1, 0.08], rot: [0, 0, 0.95], color: c, tag: 'leg' });
      parts.push({ shape: 'cylinder', pos: [0.75, 0.35, z], size: [0.08, 1.1, 0.08], rot: [0, 0, -0.95], color: c, tag: 'leg' });
    });
    return parts;
  },
  octopus: (col) => {
    const c = col || '#a855f7';
    const parts = [
      { shape: 'sphere', pos: [0, 1.05, 0], size: [1.15, 1.25, 1.15], color: c },
      { shape: 'sphere', pos: [-0.25, 1.0, -0.52], size: [0.22, 0.22, 0.15], color: '#ffffff' },
      { shape: 'sphere', pos: [0.25, 1.0, -0.52], size: [0.22, 0.22, 0.15], color: '#ffffff' },
    ];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      parts.push({
        shape: 'capsule',
        pos: [Math.cos(a) * 0.72, 0.35, Math.sin(a) * 0.72],
        size: [0.18, 0.85, 0.18],
        rot: [Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5],
        color: c,
        tag: 'leg',
      });
    }
    return parts;
  },
  shark: (col) => [
    { shape: 'capsule', pos: [0, 0.85, 0], size: [0.85, 2.3, 0.85], rot: [Math.PI / 2, 0, 0], color: col || '#64748b' },
    { shape: 'cone', pos: [0, 1.4, 0], size: [0.15, 0.65, 0.55], rot: [-0.25, 0, 0], color: col || '#475569' },
    { shape: 'cone', pos: [0, 0.95, 1.2], size: [0.15, 0.75, 0.6], rot: [Math.PI / 2, 0, 0], color: col || '#64748b' },
    { shape: 'box', pos: [-0.6, 0.72, -0.2], size: [0.75, 0.08, 0.38], rot: [0, 0.35, -0.2], color: col || '#64748b', tag: 'wing' },
    { shape: 'box', pos: [0.6, 0.72, -0.2], size: [0.75, 0.08, 0.38], rot: [0, -0.35, 0.2], color: col || '#64748b', tag: 'wing' },
  ],
  bird: (col) => [
    { shape: 'sphere', pos: [0, 0.8, 0], size: [0.65, 0.55, 0.95], color: col || '#facc15' },
    { shape: 'sphere', pos: [0, 1.12, -0.45], size: [0.42, 0.42, 0.42], color: col || '#facc15' },
    { shape: 'cone', pos: [0, 1.1, -0.72], size: [0.14, 0.28, 0.14], rot: [-Math.PI / 2, 0, 0], color: '#f97316' },
    { shape: 'box', pos: [-0.72, 0.88, 0], size: [0.95, 0.08, 0.45], color: col || '#eab308', tag: 'wing' },
    { shape: 'box', pos: [0.72, 0.88, 0], size: [0.95, 0.08, 0.45], color: col || '#eab308', tag: 'wing' },
  ],
  frog: (col) => [
    { shape: 'sphere', pos: [0, 0.62, 0], size: [1.15, 0.75, 1.25], color: col || '#22c55e' },
    { shape: 'sphere', pos: [-0.32, 1.05, -0.4], size: [0.34, 0.34, 0.34], color: '#ffffff' },
    { shape: 'sphere', pos: [0.32, 1.05, -0.4], size: [0.34, 0.34, 0.34], color: '#ffffff' },
    { shape: 'sphere', pos: [-0.32, 1.08, -0.53], size: [0.15, 0.15, 0.15], color: '#0f172a' },
    { shape: 'sphere', pos: [0.32, 1.08, -0.53], size: [0.15, 0.15, 0.15], color: '#0f172a' },
    ...fourLegs(col || '#16a34a', 0.48, 0.38, 0.55, 0.2),
  ],
  cow: (col) => [
    { shape: 'capsule', pos: [0, 1.05, 0], size: [1.0, 1.8, 1.0], rot: [Math.PI / 2, 0, 0], color: col || '#f8fafc' },
    { shape: 'sphere', pos: [0, 1.12, 0.1], size: [1.06, 0.65, 0.75], color: '#0f172a' },
    { shape: 'sphere', pos: [0, 1.38, -1.05], size: [0.68, 0.68, 0.68], color: col || '#f8fafc' },
    { shape: 'sphere', pos: [0, 1.24, -1.36], size: [0.5, 0.32, 0.34], color: '#f9a8d4' },
    { shape: 'cone', pos: [-0.22, 1.78, -1.0], size: [0.12, 0.32, 0.12], color: '#fef08a' },
    { shape: 'cone', pos: [0.22, 1.78, -1.0], size: [0.12, 0.32, 0.12], color: '#fef08a' },
    ...fourLegs(col || '#f8fafc', 0.32, 0.55, 0.8, 0.24),
  ],
  penguin: (col) => [
    { shape: 'capsule', pos: [0, 0.72, 0], size: [0.84, 1.2, 0.84], color: col || '#0f172a' },
    { shape: 'sphere', pos: [0, 0.68, -0.22], size: [0.65, 0.85, 0.42], color: '#ffffff' },
    { shape: 'sphere', pos: [0, 1.32, 0], size: [0.62, 0.62, 0.62], color: col || '#0f172a' },
    { shape: 'cone', pos: [0, 1.28, -0.38], size: [0.18, 0.32, 0.18], rot: [-Math.PI / 2, 0, 0], color: '#f97316' },
    { shape: 'box', pos: [-0.18, 0.08, -0.1], size: [0.22, 0.12, 0.34], color: '#f97316', tag: 'leg' },
    { shape: 'box', pos: [0.18, 0.08, -0.1], size: [0.22, 0.12, 0.34], color: '#f97316', tag: 'leg' },
  ],
  dragon: (col) => [
    { shape: 'capsule', pos: [0, 1.1, 0], size: [0.95, 2.0, 0.95], rot: [Math.PI / 2, 0, 0], color: col || '#16a34a' },
    { shape: 'sphere', pos: [0, 1.75, -1.25], size: [0.75, 0.65, 0.85], color: col || '#16a34a' },
    { shape: 'box', pos: [-1.1, 1.5, 0], size: [1.6, 0.12, 0.9], rot: [0, 0, 0.3], color: '#dc2626', tag: 'wing' },
    { shape: 'box', pos: [1.1, 1.5, 0], size: [1.6, 0.12, 0.9], rot: [0, 0, -0.3], color: '#dc2626', tag: 'wing' },
    ...fourLegs(col || '#16a34a', 0.35, 0.5, 0.8, 0.24),
  ],
  man: (col) => [
    { shape: 'capsule', pos: [0, 1.15, 0], size: [0.64, 1.05, 0.44], color: col || '#3b82f6' },
    { shape: 'sphere', pos: [0, 1.92, 0], size: [0.56, 0.56, 0.56], color: '#f1c27d' },
    { shape: 'capsule', pos: [-0.44, 1.18, 0], size: [0.2, 0.75, 0.2], color: col || '#3b82f6', tag: 'arm' },
    { shape: 'capsule', pos: [0.44, 1.18, 0], size: [0.2, 0.75, 0.2], color: col || '#3b82f6', tag: 'arm' },
    { shape: 'capsule', pos: [-0.18, 0.38, 0], size: [0.24, 0.76, 0.24], color: '#1e293b', tag: 'leg' },
    { shape: 'capsule', pos: [0.18, 0.38, 0], size: [0.24, 0.76, 0.24], color: '#1e293b', tag: 'leg' },
  ],
  robot: (col) => [
    { shape: 'box', pos: [0, 1.15, 0], size: [0.85, 1.05, 0.55], color: col || '#64748b', metal: 0.85, rough: 0.2 },
    { shape: 'box', pos: [0, 1.95, 0], size: [0.62, 0.55, 0.55], color: '#94a3b8', metal: 0.85, rough: 0.2 },
    { shape: 'box', pos: [0, 1.98, -0.29], size: [0.44, 0.14, 0.05], color: '#38bdf8', emissive: '#38bdf8' },
    { shape: 'box', pos: [-0.58, 1.18, 0], size: [0.22, 0.8, 0.22], color: '#475569', tag: 'arm' },
    { shape: 'box', pos: [0.58, 1.18, 0], size: [0.22, 0.8, 0.22], color: '#475569', tag: 'arm' },
    { shape: 'box', pos: [-0.22, 0.38, 0], size: [0.25, 0.76, 0.25], color: '#334155', tag: 'leg' },
    { shape: 'box', pos: [0.22, 0.38, 0], size: [0.25, 0.76, 0.25], color: '#334155', tag: 'leg' },
  ],
  car: (col) => [
    { shape: 'box', pos: [0, 0.55, 0], size: [1.55, 0.55, 2.9], color: col || '#ef4444', metal: 0.82, rough: 0.18 },
    { shape: 'box', pos: [0, 1.02, 0.1], size: [1.28, 0.52, 1.45], color: '#bae6fd', metal: 0.9, rough: 0.08 },
    { shape: 'sphere', pos: [-0.5, 0.58, -1.45], size: [0.2, 0.2, 0.2], color: '#fef08a', emissive: '#fde047' },
    { shape: 'sphere', pos: [0.5, 0.58, -1.45], size: [0.2, 0.2, 0.2], color: '#fef08a', emissive: '#fde047' },
    { shape: 'cylinder', pos: [-0.78, 0.32, -0.92], size: [0.64, 0.24, 0.64], rot: [0, 0, Math.PI / 2], color: '#0f172a' },
    { shape: 'cylinder', pos: [0.78, 0.32, -0.92], size: [0.64, 0.24, 0.64], rot: [0, 0, Math.PI / 2], color: '#0f172a' },
    { shape: 'cylinder', pos: [-0.78, 0.32, 0.92], size: [0.64, 0.24, 0.64], rot: [0, 0, Math.PI / 2], color: '#0f172a' },
    { shape: 'cylinder', pos: [0.78, 0.32, 0.92], size: [0.64, 0.24, 0.64], rot: [0, 0, Math.PI / 2], color: '#0f172a' },
  ],
  tank: (col) => [
    { shape: 'box', pos: [0, 0.52, 0], size: [2.2, 0.72, 3.2], color: col || '#3f6212', metal: 0.5, rough: 0.5 },
    { shape: 'cylinder', pos: [0, 1.1, 0.1], size: [1.3, 0.55, 1.3], color: col || '#365314', metal: 0.5 },
    { shape: 'cylinder', pos: [0, 1.15, -1.3], size: [0.2, 2.2, 0.2], rot: [Math.PI / 2, 0, 0], color: '#1e293b', metal: 0.8 },
    { shape: 'box', pos: [-1.15, 0.32, 0], size: [0.35, 0.6, 3.3], color: '#0f172a' },
    { shape: 'box', pos: [1.15, 0.32, 0], size: [0.35, 0.6, 3.3], color: '#0f172a' },
  ],
  plane: (col) => [
    { shape: 'capsule', pos: [0, 0.85, 0], size: [0.75, 2.8, 0.75], rot: [Math.PI / 2, 0, 0], color: col || '#f8fafc', metal: 0.5 },
    { shape: 'box', pos: [0, 0.88, -0.15], size: [3.4, 0.12, 0.85], color: '#38bdf8' },
    { shape: 'box', pos: [0, 1.25, 1.15], size: [0.12, 0.7, 0.5], color: '#ef4444' },
    { shape: 'box', pos: [0, 0.9, 1.15], size: [1.2, 0.1, 0.4], color: '#ef4444' },
  ],
  boat: (col) => [
    { shape: 'box', pos: [0, 0.45, 0], size: [1.6, 0.7, 3.4], color: col || '#92400e' },
    { shape: 'cylinder', pos: [0, 1.65, 0], size: [0.12, 2.2, 0.12], color: '#78350f' },
    { shape: 'box', pos: [0, 1.85, -0.2], size: [1.3, 1.4, 0.08], color: '#ffffff' },
  ],
  train: (col) => [
    { shape: 'box', pos: [0, 0.9, 0], size: [1.6, 1.2, 3.2], color: col || '#dc2626', metal: 0.5 },
    { shape: 'box', pos: [0, 1.75, 0.7], size: [1.5, 0.9, 1.2], color: '#1e293b' },
    { shape: 'cylinder', pos: [0, 1.7, -1.0], size: [0.35, 0.7, 0.35], color: '#0f172a' },
    { shape: 'sphere', pos: [0, 0.95, -1.62], size: [0.35, 0.35, 0.15], color: '#facc15', emissive: '#facc15' },
  ],
  ufo: (col) => [
    { shape: 'sphere', pos: [0, 0.8, 0], size: [2.8, 0.55, 2.8], color: '#94a3b8', metal: 0.9, rough: 0.15 },
    { shape: 'sphere', pos: [0, 1.05, 0], size: [1.3, 1.1, 1.3], color: col || '#38bdf8', emissive: col || '#38bdf8' },
  ],
  rocket: (col) => [
    { shape: 'cylinder', pos: [0, 1.0, 0], size: [0.8, 1.85, 0.8], color: '#ffffff' },
    { shape: 'cone', pos: [0, 2.25, 0], size: [0.82, 0.7, 0.82], color: col || '#f43f5e' },
    { shape: 'cone', pos: [0, -0.2, 0], size: [0.55, 0.65, 0.55], rot: [Math.PI, 0, 0], color: '#f97316', emissive: '#fb923c' },
  ],
  island: (col) => [
    { shape: 'cone', pos: [0, 0.85, 0], size: [3.2, 1.7, 3.2], rot: [Math.PI, 0, 0], color: '#78350f', rough: 0.9 },
    { shape: 'cylinder', pos: [0, 1.85, 0], size: [3.4, 0.45, 3.4], color: col || '#22c55e', rough: 0.8 },
    { shape: 'cylinder', pos: [-0.8, 2.55, -0.4], size: [0.3, 1.1, 0.3], color: '#78350f' },
    { shape: 'cone', pos: [-0.8, 3.45, -0.4], size: [1.3, 1.3, 1.3], color: '#15803d' },
  ],
  skyscraper: (col) => [
    { shape: 'box', pos: [0, 3.6, 0], size: [2.4, 7.2, 2.4], color: col || '#475569', metal: 0.65, rough: 0.25 },
    { shape: 'box', pos: [0, 3.6, -1.22], size: [1.8, 6.2, 0.08], color: '#bae6fd', emissive: '#38bdf8', metal: 0.9, rough: 0.1 },
    { shape: 'box', pos: [0, 3.6, 1.22], size: [1.8, 6.2, 0.08], color: '#bae6fd', emissive: '#38bdf8', metal: 0.9, rough: 0.1 },
    { shape: 'cylinder', pos: [0, 8.0, 0], size: [0.14, 1.8, 0.14], color: '#ef4444', emissive: '#ef4444' },
  ],
  house: (col) => [
    { shape: 'box', pos: [0, 0.85, 0], size: [2.2, 1.7, 2.2], color: col || '#fbbf24' },
    { shape: 'cone', pos: [0, 2.3, 0], size: [3.1, 1.25, 3.1], rot: [0, Math.PI / 4, 0], color: '#dc2626' },
    { shape: 'box', pos: [-0.55, 1.0, -1.12], size: [0.42, 0.42, 0.1], color: '#fef08a', emissive: '#facc15' },
    { shape: 'box', pos: [0.55, 1.0, -1.12], size: [0.42, 0.42, 0.1], color: '#fef08a', emissive: '#facc15' },
  ],
  castle: (col) => [
    { shape: 'box', pos: [0, 1.3, 0], size: [3.0, 2.6, 3.0], color: col || '#94a3b8' },
    { shape: 'cylinder', pos: [-1.5, 1.8, -1.5], size: [0.8, 3.6, 0.8], color: col || '#64748b' },
    { shape: 'cylinder', pos: [1.5, 1.8, -1.5], size: [0.8, 3.6, 0.8], color: col || '#64748b' },
    { shape: 'cylinder', pos: [-1.5, 1.8, 1.5], size: [0.8, 3.6, 0.8], color: col || '#64748b' },
    { shape: 'cylinder', pos: [1.5, 1.8, 1.5], size: [0.8, 3.6, 0.8], color: col || '#64748b' },
    { shape: 'cone', pos: [-1.5, 3.9, -1.5], size: [1.0, 0.9, 1.0], color: '#dc2626' },
    { shape: 'cone', pos: [1.5, 3.9, -1.5], size: [1.0, 0.9, 1.0], color: '#dc2626' },
    { shape: 'cone', pos: [-1.5, 3.9, 1.5], size: [1.0, 0.9, 1.0], color: '#dc2626' },
    { shape: 'cone', pos: [1.5, 3.9, 1.5], size: [1.0, 0.9, 1.0], color: '#dc2626' },
  ],
  tree: (col) => [
    { shape: 'cylinder', pos: [0, 0.62, 0], size: [0.45, 1.25, 0.45], color: '#78350f', rough: 0.85 },
    { shape: 'cone', pos: [0, 1.6, 0], size: [2.1, 1.2, 2.1], color: col || '#15803d' },
    { shape: 'cone', pos: [0, 2.25, 0], size: [1.65, 1.2, 1.65], color: col || '#16a34a' },
    { shape: 'cone', pos: [0, 2.8, 0], size: [1.2, 1.2, 1.2], color: col || '#22c55e' },
  ],
  volcano: (col) => [
    { shape: 'cone', pos: [0, 1.6, 0], size: [4.2, 3.2, 4.2], color: col || '#57534e', rough: 0.95 },
    { shape: 'cylinder', pos: [0, 3.15, 0], size: [1.1, 0.25, 1.1], color: '#f97316', emissive: '#ef4444' },
  ],
  burger: (col) => [
    { shape: 'cylinder', pos: [0, 0.28, 0], size: [1.5, 0.45, 1.5], color: '#f59e0b' },
    { shape: 'cylinder', pos: [0, 0.58, 0], size: [1.62, 0.16, 1.62], color: '#22c55e' },
    { shape: 'cylinder', pos: [0, 0.78, 0], size: [1.52, 0.28, 1.52], color: '#78350f' },
    { shape: 'box', pos: [0, 0.96, 0], size: [1.45, 0.1, 1.45], rot: [0, 0.4, 0], color: '#facc15' },
    { shape: 'sphere', pos: [0, 1.15, 0], size: [1.5, 0.72, 1.5], color: col || '#f59e0b' },
  ],
  pizza: (col) => [
    { shape: 'cylinder', pos: [0, 0.18, 0], size: [2.2, 0.22, 2.2], color: '#f59e0b' },
    { shape: 'cylinder', pos: [0, 0.31, 0], size: [1.95, 0.08, 1.95], color: col || '#facc15' },
    { shape: 'cylinder', pos: [-0.45, 0.37, 0.2], size: [0.35, 0.05, 0.35], color: '#dc2626' },
    { shape: 'cylinder', pos: [0.4, 0.37, -0.35], size: [0.35, 0.05, 0.35], color: '#dc2626' },
    { shape: 'cylinder', pos: [0.1, 0.37, 0.5], size: [0.35, 0.05, 0.35], color: '#dc2626' },
  ],
  cake: (col) => [
    { shape: 'cylinder', pos: [0, 0.45, 0], size: [1.8, 0.85, 1.8], color: col || '#f472b6' },
    { shape: 'cylinder', pos: [0, 1.05, 0], size: [1.3, 0.55, 1.3], color: '#ffffff' },
    { shape: 'cylinder', pos: [0, 1.5, 0], size: [0.12, 0.45, 0.12], color: '#38bdf8' },
    { shape: 'sphere', pos: [0, 1.8, 0], size: [0.18, 0.22, 0.18], color: '#facc15', emissive: '#f97316' },
  ],
  apple: (col) => [
    { shape: 'sphere', pos: [0, 0.65, 0], size: [1.1, 1.0, 1.1], color: col || '#dc2626' },
    { shape: 'cylinder', pos: [0, 1.25, 0], size: [0.1, 0.3, 0.1], color: '#78350f' },
    { shape: 'box', pos: [0.18, 1.32, 0], size: [0.3, 0.08, 0.18], rot: [0, 0, 0.3], color: '#22c55e' },
  ],
  banana: (col) => [
    { shape: 'capsule', pos: [0, 0.75, 0], size: [0.35, 1.5, 0.35], rot: [0, 0, 0.6], color: col || '#facc15' },
  ],
  table: (col) => [
    { shape: 'box', pos: [0, 1.0, 0], size: [2.2, 0.15, 1.4], color: col || '#92400e' },
    ...fourLegs(col || '#78350f', 0.9, 0.55, 0.95, 0.14),
  ],
  chair: (col) => [
    { shape: 'box', pos: [0, 0.65, 0], size: [0.9, 0.14, 0.9], color: col || '#7c3aed' },
    { shape: 'box', pos: [0, 1.2, 0.4], size: [0.9, 1.0, 0.14], color: col || '#7c3aed' },
    ...fourLegs('#334155', 0.36, 0.36, 0.65, 0.1),
  ],
  bed: (col) => [
    { shape: 'box', pos: [0, 0.45, 0], size: [1.8, 0.45, 2.8], color: '#78350f' },
    { shape: 'box', pos: [0, 0.78, 0], size: [1.65, 0.32, 2.6], color: col || '#ef4444' },
    { shape: 'box', pos: [0, 1.0, -1.0], size: [1.3, 0.22, 0.55], color: '#ffffff' },
  ],
  sword: (col) => [
    { shape: 'box', pos: [0, 1.35, 0], size: [0.2, 1.9, 0.08], color: col || '#e2e8f0', metal: 0.9, rough: 0.15 },
    { shape: 'box', pos: [0, 0.45, 0], size: [0.75, 0.14, 0.16], color: '#f59e0b', metal: 0.8 },
    { shape: 'cylinder', pos: [0, 0.2, 0], size: [0.14, 0.42, 0.14], color: '#451a03' },
  ],
  ball: (col) => [
    { shape: 'sphere', pos: [0, 0.85, 0], size: [1.7, 1.7, 1.7], color: col || '#f97316' },
    { shape: 'torus', pos: [0, 0.85, 0], size: [1.72, 0.12, 1.72], color: '#ffffff' },
  ],
  snowman: () => [
    { shape: 'sphere', pos: [0, 0.45, 0], size: [0.95, 0.95, 0.95], color: '#ffffff' },
    { shape: 'sphere', pos: [0, 1.05, 0], size: [0.72, 0.72, 0.72], color: '#ffffff' },
    { shape: 'sphere', pos: [0, 1.52, 0], size: [0.52, 0.52, 0.52], color: '#ffffff' },
    { shape: 'cone', pos: [0, 1.52, -0.35], size: [0.12, 0.3, 0.12], rot: [-Math.PI / 2, 0, 0], color: '#f97316' },
  ],
  toilet: () => [
    { shape: 'cylinder', pos: [0, 0.35, 0], size: [0.85, 0.6, 0.7], color: '#ffffff' },
    { shape: 'box', pos: [0, 0.8, 0.32], size: [0.65, 0.78, 0.28], color: '#f8fafc' },
  ],
  trampoline: (col) => [
    { shape: 'cylinder', pos: [0, 0.32, 0], size: [2.8, 0.22, 2.8], color: col || '#06b6d4' },
    { shape: 'torus', pos: [0, 0.38, 0], size: [2.85, 0.2, 2.85], rot: [Math.PI / 2, 0, 0], color: '#0f172a' },
  ],
  hat: (col) => [
    { shape: 'cylinder', pos: [0, 0.1, 0], size: [1.6, 0.12, 1.6], color: col || '#1e293b' },
    { shape: 'cylinder', pos: [0, 0.6, 0], size: [1.0, 0.9, 1.0], color: col || '#1e293b' },
    { shape: 'cylinder', pos: [0, 0.25, 0], size: [1.04, 0.18, 1.04], color: '#ef4444' },
  ],
  sun: (col) => [
    { shape: 'sphere', pos: [0, 1.4, 0], size: [2.2, 2.2, 2.2], color: col || '#facc15', emissive: '#f59e0b' },
  ],
  moon: (col) => [
    { shape: 'sphere', pos: [0, 1.4, 0], size: [2.0, 2.0, 2.0], color: col || '#e2e8f0', emissive: '#94a3b8' },
  ],
};

const NOUN_ALIASES = [
  { key: 'elephant', words: ['fil', 'elephant', 'mamut'] },
  { key: 'dog', words: ['köpek', 'kopek', 'kurt', 'dog', 'wolf'] },
  { key: 'cat', words: ['kedi', 'cat', 'pisicik'] },
  { key: 'horse', words: ['at ', 'atlar', 'eşek', 'horse', 'pony'] },
  { key: 'rabbit', words: ['tavşan', 'tavsan', 'rabbit', 'bunny'] },
  { key: 'spider', words: ['örümcek', 'orumcek', 'spider'] },
  { key: 'octopus', words: ['ahtapot', 'octopus'] },
  { key: 'shark', words: ['köpekbalığı', 'kopekbaligi', 'balık', 'balik', 'shark', 'fish', 'balina'] },
  { key: 'bird', words: ['kuş', 'kus', 'kartal', 'ördek', 'ordek', 'tavuk', 'bird', 'duck'] },
  { key: 'frog', words: ['kurbağa', 'kurbaga', 'frog'] },
  { key: 'cow', words: ['inek', 'boğa', 'boga', 'öküz', 'cow'] },
  { key: 'penguin', words: ['penguen', 'penguin'] },
  { key: 'dragon', words: ['ejderha', 'dinozor', 'dino', 'dragon', 'canavar', 'ejder'] },
  { key: 'robot', words: ['robot', 'cyborg'] },
  { key: 'man', words: ['adam', 'insan', 'kadın', 'kadin', 'çocuk', 'cocuk', 'karakter', 'zombi', 'zombie', 'man', 'person', 'uzaylı', 'uzayli'] },
  { key: 'tank', words: ['tank'] },
  { key: 'car', words: ['araba', 'otomobil', 'taksi', 'kamyon', 'otobüs', 'car', 'traktör'] },
  { key: 'plane', words: ['uçak', 'ucak', 'helikopter', 'jet', 'plane'] },
  { key: 'boat', words: ['gemi', 'tekne', 'yat', 'kayık', 'boat', 'ship'] },
  { key: 'train', words: ['tren', 'lokomotif', 'train'] },
  { key: 'ufo', words: ['ufo', 'uçan daire'] },
  { key: 'rocket', words: ['roket', 'füze', 'rocket'] },
  { key: 'island', words: ['ada', 'island'] },
  { key: 'skyscraper', words: ['gökdelen', 'gokdelen', 'kule', 'bina', 'skyscraper', 'tower'] },
  { key: 'castle', words: ['kale', 'şato', 'sato', 'saray', 'castle'] },
  { key: 'house', words: ['ev', 'villa', 'house', 'kulübe'] },
  { key: 'tree', words: ['ağaç', 'agac', 'çam', 'palmiye', 'tree', 'orman'] },
  { key: 'volcano', words: ['volkan', 'yanardağ', 'volcano'] },
  { key: 'burger', words: ['hamburger', 'burger'] },
  { key: 'pizza', words: ['pizza'] },
  { key: 'cake', words: ['pasta', 'kek', 'cake'] },
  { key: 'apple', words: ['elma', 'apple'] },
  { key: 'banana', words: ['muz', 'banana'] },
  { key: 'table', words: ['masa', 'table'] },
  { key: 'chair', words: ['koltuk', 'sandalye', 'taht', 'chair'] },
  { key: 'bed', words: ['yatak', 'bed'] },
  { key: 'sword', words: ['kılıç', 'kilic', 'balta', 'sword'] },
  { key: 'ball', words: ['top', 'küre', 'ball', 'futbol'] },
  { key: 'snowman', words: ['kardan adam', 'snowman'] },
  { key: 'toilet', words: ['tuvalet', 'klozet', 'toilet'] },
  { key: 'trampoline', words: ['trambolin', 'trampoline'] },
  { key: 'hat', words: ['şapka', 'sapka', 'taç', 'tac', 'hat', 'crown'] },
  { key: 'sun', words: ['güneş', 'gunes', 'sun'] },
  { key: 'moon', words: ['ay ', 'dolunay', 'moon'] },
];

function extractModifiers(low) {
  let scale = 1.0;
  if (hasWord(low, ['devasa', 'kocaman', 'dev ', 'dev,', 'büyük', 'buyuk', 'giant', 'huge', 'massive']) || low.startsWith('dev ')) {
    scale = 2.9;
  } else if (hasWord(low, ['küçük', 'kucuk', 'minik', 'mini', 'cüce', 'tiny', 'small'])) {
    scale = 0.5;
  }

  let count = 1;
  if (hasWord(low, ['bir sürü', 'bir suru', 'sürü', 'suru', 'ordu', 'yağmur', 'yağsın', 'yagsin', 'çok', 'cok', 'many', 'lots'])) {
    count = 6;
  } else {
    const m = low.match(/(\d+)/);
    if (m) count = Math.min(8, Math.max(1, parseInt(m[1], 10)));
  }

  let color = null;
  for (const c of COLOR_DICT) {
    if (hasWord(low, c.words)) {
      color = c.hex;
      break;
    }
  }

  return {
    scale,
    count,
    color,
    flying: hasWord(low, ['uç', 'ucsun', 'uçan', 'ucan', 'havada', 'gökyüzünde', 'gokyuzunde', 'fly']),
    walking: hasWord(low, ['yürü', 'yuru', 'yürüsün', 'yürüyen', 'koş', 'kos', 'walk']),
    dancing: hasWord(low, ['dans', 'dance', 'oynasın', 'oynasin']),
    bouncy: hasWord(low, ['zıpla', 'zipla', 'seksin', 'bounce']),
    fromSky: hasWord(low, ['gökyüzü', 'gokyuzu', 'gökten', 'düşsün', 'dussun', 'yağ', 'fall']),
    riseFromWater: hasWord(low, ['denizden', 'sudan', 'yükselsin', 'yukselsin', 'çıksın', 'rise']),
    upsideDown: hasWord(low, ['ters dur', 'ters', 'upside down', 'baş aşağı']),
    atCenter: hasWord(low, ['ortasına', 'ortasina', 'merkez', 'center']),
    hasHat: hasWord(low, ['şapkalı', 'sapkali', 'şapka', 'sapka', 'hat']),
    hasGlasses: hasWord(low, ['gözlüklü', 'gozluklu', 'gözlük', 'gozluk', 'glasses']),
    hasWings: hasWord(low, ['kanatlı', 'kanatli', 'kanat', 'wings']),
    onEveryoneHead: hasWord(low, ['herkesin kafas', 'kafasına', 'kafasina', 'everyone head']),
  };
}

function addAccessoriesToParts(parts, mods, topY) {
  if (mods.hasHat) {
    parts.push({ shape: 'cylinder', pos: [0, topY + 0.12, -0.15], size: [0.9, 0.08, 0.9], color: '#1e293b' });
    parts.push({ shape: 'cylinder', pos: [0, topY + 0.42, -0.15], size: [0.58, 0.55, 0.58], color: '#1e293b' });
    parts.push({ shape: 'cylinder', pos: [0, topY + 0.2, -0.15], size: [0.6, 0.12, 0.6], color: '#ef4444' });
  }
  if (mods.hasGlasses) {
    parts.push({ shape: 'box', pos: [-0.22, topY - 0.15, -0.58], size: [0.28, 0.18, 0.08], color: '#020617', metal: 0.9, rough: 0.1 });
    parts.push({ shape: 'box', pos: [0.22, topY - 0.15, -0.58], size: [0.28, 0.18, 0.08], color: '#020617', metal: 0.9, rough: 0.1 });
    parts.push({ shape: 'box', pos: [0, topY - 0.14, -0.58], size: [0.2, 0.05, 0.05], color: '#94a3b8' });
  }
  if (mods.hasWings) {
    parts.push({ shape: 'box', pos: [-0.95, topY * 0.65, 0], size: [1.2, 0.1, 0.7], rot: [0, 0, 0.25], color: '#f8fafc', tag: 'wing' });
    parts.push({ shape: 'box', pos: [0.95, topY * 0.65, 0], size: [1.2, 0.1, 0.7], rot: [0, 0, -0.25], color: '#f8fafc', tag: 'wing' });
  }
  if (mods.walking && !parts.some((p) => p.tag === 'leg')) {
    parts.forEach((p) => {
      p.pos[1] += 0.85;
    });
    [
      [-0.45, -0.4],
      [0.45, -0.4],
      [-0.45, 0.4],
      [0.45, 0.4],
    ].forEach(([lx, lz]) => {
      parts.push({ shape: 'capsule', pos: [lx, 0.45, lz], size: [0.22, 0.9, 0.22], color: '#78350f', tag: 'leg' });
    });
  }
}

function buildDynamicBlueprint(clauseText) {
  const low = clauseText.toLocaleLowerCase('tr-TR');
  const mods = extractModifiers(low);

  const worldChanges = [];
  const targetModifiers = [];

  if (low.includes('yer çekim') || low.includes('yerçekim') || low.includes('gravity')) {
    if (hasWord(low, ['kapan', 'sıfır', 'sifir', 'yok', 'off', 'zero'])) {
      worldChanges.push({ key: 'gravity', value: -0.5, durationMs: 25000 });
    } else if (hasWord(low, ['ters', 'yukarı', 'reverse'])) {
      worldChanges.push({ key: 'gravity', value: 12, durationMs: 20000 });
    } else {
      worldChanges.push({ key: 'gravity', value: -18 });
    }
  }

  if (hasWord(low, ['yere dokunduğumda zıpla', 'zıplayayım', 'ziplayayim', 'trambolin zemin', 'bouncy floor'])) {
    worldChanges.push({ key: 'bouncyFloor', value: true, durationMs: 30000 });
  }

  if (hasWord(low, ['ters dön', 'dünya ters', 'upside down world'])) {
    worldChanges.push({ key: 'inverted', value: true, durationMs: 22000 });
  }

  if (hasWord(low, ['her yer su', 'su dol', 'sel ', 'deniz olsun', 'okyanus', 'suyla kaplan', 'flood'])) {
    worldChanges.push({ key: 'waterLevel', value: 1.5 });
  } else if (hasWord(low, ['su çekil', 'kurusun'])) {
    worldChanges.push({ key: 'waterLevel', value: -10 });
  }

  if (hasWord(low, ['buz', 'kaygan', 'don ', 'ice'])) {
    worldChanges.push({ key: 'iceMode', value: true });
  }

  if (hasWord(low, ['herkes dev', 'devleş', 'büyüyelim'])) {
    worldChanges.push({ key: 'playerScale', value: 2.5 });
  } else if (hasWord(low, ['küçülelim', 'herkes küçük'])) {
    worldChanges.push({ key: 'playerScale', value: 0.5 });
  }

  if (hasWord(low, ['gece', 'karanlık', 'night'])) {
    worldChanges.push({ key: 'skyColor', value: '#090d1f' });
  } else if (hasWord(low, ['gündüz', 'sabah', 'day'])) {
    worldChanges.push({ key: 'skyColor', value: '#7dd3fc' });
  } else if (hasWord(low, ['disko', 'gökkuşağı', 'parti', 'disco', 'rainbow'])) {
    worldChanges.push({ key: 'discoSky', value: true, durationMs: 25000 });
  } else if (mods.color && hasWord(low, ['gökyüzü', 'hava', 'sky'])) {
    worldChanges.push({ key: 'skyColor', value: mods.color });
  }

  if (mods.onEveryoneHead) {
    worldChanges.push({
      key: 'playerAccessory',
      value: {
        kind: mods.hasGlasses ? 'glasses' : 'hat',
        color: mods.color || '#a855f7',
        scale: mods.scale > 1 ? 2.2 : 1.2,
      },
    });
  }

  let matchedKey = null;
  for (const entry of NOUN_ALIASES) {
    if (hasWord(low, entry.words)) {
      matchedKey = entry.key;
      break;
    }
  }

  const isGlobalModify = hasWord(low, ['bütün', 'tüm', 'hepsi', 'all']) || (matchedKey === 'car' && mods.flying);
  if (isGlobalModify && matchedKey && (mods.walking || mods.flying || mods.dancing || mods.bouncy)) {
    targetModifiers.push({
      matchKind: matchedKey,
      walking: mods.walking,
      flying: mods.flying,
      dancing: mods.dancing,
      bouncy: mods.bouncy,
    });
  }

  let entitySpec = null;
  if (!mods.onEveryoneHead && (matchedKey || worldChanges.length === 0)) {
    const palette = ['#ec4899', '#a855f7', '#38bdf8', '#f59e0b', '#22c55e', '#ef4444'];
    const chosenColor = mods.color || palette[Math.floor(Math.random() * palette.length)];

    let parts;
    if (matchedKey && RECIPES[matchedKey]) {
      parts = RECIPES[matchedKey](mods.color).map((p) => ({ ...p, pos: [...p.pos] }));
    } else {
      parts = [
        { shape: 'poly', pos: [0, 0.95, 0], size: [1.3, 1.3, 1.3], color: chosenColor, emissive: chosenColor, metal: 0.35, rough: 0.25 },
        { shape: 'torus', pos: [0, 0.95, 0], size: [1.9, 0.16, 1.9], rot: [Math.PI / 3, 0, 0], color: '#ffffff', emissive: '#38bdf8', metal: 0.9, rough: 0.1 },
      ];
    }

    const maxY = parts.reduce((m, p) => Math.max(m, p.pos[1] + (p.size?.[1] || 1) * 0.5), 1.5);
    addAccessoriesToParts(parts, mods, maxY);

    entitySpec = {
      kind: matchedKey || 'custom',
      label: clauseText.trim().slice(0, 42),
      color: chosenColor,
      scale: mods.scale,
      count: mods.count,
      mass: 4 * mods.scale,
      flying: mods.flying,
      walking: mods.walking,
      dancing: mods.dancing,
      bouncy: mods.bouncy,
      fromSky: mods.fromSky,
      riseFromWater: mods.riseFromWater,
      upsideDown: mods.upsideDown,
      atCenter: mods.atCenter,
      parts,
    };
  }

  let sound = 'magic';
  if (mods.bouncy) sound = 'boing';
  else if (mods.dancing) sound = 'music';
  else if (mods.fromSky || mods.scale >= 2.5) sound = 'boom';
  else if (mods.riseFromWater || worldChanges.some((w) => w.key === 'waterLevel')) sound = 'splash';

  return { entitySpec, worldChanges, targetModifiers, sound };
}

async function tryLLMInterpret(text) {
  const geminiKey = process.env.GEMINI_API_KEY;
  const openaiKey = process.env.OPENAI_API_KEY;
  if (!geminiKey && !openaiKey) return null;

  const systemInstruction = `You are a 3D sandbox game action interpreter. Convert the player's Turkish or English imagination prompt into JSON.
Return ONLY valid JSON with entities (kind, label, color, scale, count, flying, walking, dancing, bouncy, fromSky, riseFromWater, upsideDown, atCenter, parts: [{shape,pos,size,rot,color,emissive,tag}]), worldChanges, targetModifiers, and sound.`;

  try {
    if (geminiKey) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${systemInstruction}\n\nPrompt: "${text}"` }] }],
            generationConfig: { responseMimeType: 'application/json' },
          }),
        }
      );
      const data = await res.json();
      const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (raw) return JSON.parse(raw);
    }

    if (openaiKey) {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${openaiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: text },
          ],
        }),
      });
      const data = await res.json();
      const raw = data?.choices?.[0]?.message?.content;
      if (raw) return JSON.parse(raw);
    }
  } catch {
    return null;
  }
  return null;
}

export async function interpretChaosPrompt(rawText) {
  const text = (rawText || '').trim();
  if (!text) return { ok: false, error: 'Bir şeyler yaz!' };

  const llm = await tryLLMInterpret(text);
  if (llm && (Array.isArray(llm.entities) || Array.isArray(llm.worldChanges))) {
    return {
      ok: true,
      entities: (llm.entities || []).map((e) => ({
        ...e,
        scale: Math.min(4.5, Math.max(0.3, Number(e.scale) || 1)),
        count: Math.min(10, Math.max(1, Number(e.count) || 1)),
        mass: 4 * (Number(e.scale) || 1),
      })),
      worldChanges: llm.worldChanges || [],
      targetModifiers: llm.targetModifiers || [],
      sound: llm.sound || 'magic',
    };
  }

  const clauses = text
    .split(/\s*(?:,|\bve\b|\band\b|\bsonra\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  const entities = [];
  const worldChanges = [];
  const targetModifiers = [];
  let sound = 'magic';

  for (const c of clauses.length > 0 ? clauses : [text]) {
    const res = buildDynamicBlueprint(c);
    if (res.entitySpec) entities.push(res.entitySpec);
    worldChanges.push(...res.worldChanges);
    targetModifiers.push(...res.targetModifiers);
    if (res.sound !== 'magic') sound = res.sound;
  }

  return { ok: true, entities, worldChanges, targetModifiers, sound };
}
