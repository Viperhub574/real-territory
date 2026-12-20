// AI Semantic Interpreter Layer for Random World: Chaos
// Separates natural-language intent interpretation from 3D procedural assembly.
// Supports optional LLM (GEMINI_API_KEY / OPENAI_API_KEY) + built-in multi-clause NLP Blueprint Synthesizer.

const COLOR_DICT = [
  { words: ['pembe', 'pink'], hex: '#ec4899' },
  { words: ['kırmızı', 'kirmizi', 'red', 'al'], hex: '#ef4444' },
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

// Compositional 3D Part Recipes (every part is assembled dynamically by Babylon.js)
const RECIPES = {
  elephant: (col) => [
    { shape: 'capsule', pos: [0, 1.25, 0], size: [1.3, 2.2, 1.3], rot: [Math.PI / 2, 0, 0], color: col || '#94a3b8', rough: 0.7 },
    { shape: 'sphere', pos: [0, 1.55, -1.25], size: [1.05, 1.05, 1.05], color: col || '#94a3b8', rough: 0.7 },
    { shape: 'cylinder', pos: [0, 1.1, -1.85], size: [0.28, 1.1, 0.28], rot: [Math.PI / 4, 0, 0], color: col || '#94a3b8', tag: 'arm' },
    { shape: 'box', pos: [-0.72, 1.6, -1.05], size: [0.15, 0.85, 0.75], rot: [0, 0.3, 0], color: col || '#94a3b8' },
    { shape: 'box', pos: [0.72, 1.6, -1.05], size: [0.15, 0.85, 0.75], rot: [0, -0.3, 0], color: col || '#94a3b8' },
    { shape: 'cone', pos: [-0.28, 1.28, -1.78], size: [0.14, 0.65, 0.14], rot: [-Math.PI / 2.2, 0, 0], color: '#fef9c3' },
    { shape: 'cone', pos: [0.28, 1.28, -1.78], size: [0.14, 0.65, 0.14], rot: [-Math.PI / 2.2, 0, 0], color: '#fef9c3' },
    { shape: 'capsule', pos: [-0.45, 0.5, -0.65], size: [0.32, 1.0, 0.32], color: col || '#94a3b8', tag: 'leg' },
    { shape: 'capsule', pos: [0.45, 0.5, -0.65], size: [0.32, 1.0, 0.32], color: col || '#94a3b8', tag: 'leg' },
    { shape: 'capsule', pos: [-0.45, 0.5, 0.65], size: [0.32, 1.0, 0.32], color: col || '#94a3b8', tag: 'leg' },
    { shape: 'capsule', pos: [0.45, 0.5, 0.65], size: [0.32, 1.0, 0.32], color: col || '#94a3b8', tag: 'leg' },
  ],
  frog: (col) => [
    { shape: 'sphere', pos: [0, 0.62, 0], size: [1.15, 0.75, 1.25], color: col || '#22c55e', rough: 0.35 },
    { shape: 'sphere', pos: [-0.32, 1.05, -0.4], size: [0.34, 0.34, 0.34], color: '#ffffff' },
    { shape: 'sphere', pos: [0.32, 1.05, -0.4], size: [0.34, 0.34, 0.34], color: '#ffffff' },
    { shape: 'sphere', pos: [-0.32, 1.08, -0.53], size: [0.15, 0.15, 0.15], color: '#0f172a' },
    { shape: 'sphere', pos: [0.32, 1.08, -0.53], size: [0.15, 0.15, 0.15], color: '#0f172a' },
    { shape: 'capsule', pos: [-0.55, 0.25, 0.3], size: [0.24, 0.7, 0.24], rot: [0.5, 0, 0.3], color: col || '#16a34a', tag: 'leg' },
    { shape: 'capsule', pos: [0.55, 0.25, 0.3], size: [0.24, 0.7, 0.24], rot: [0.5, 0, -0.3], color: col || '#16a34a', tag: 'leg' },
    { shape: 'capsule', pos: [-0.42, 0.28, -0.42], size: [0.18, 0.55, 0.18], color: col || '#16a34a', tag: 'leg' },
    { shape: 'capsule', pos: [0.42, 0.28, -0.42], size: [0.18, 0.55, 0.18], color: col || '#16a34a', tag: 'leg' },
  ],
  island: (col) => [
    { shape: 'cone', pos: [0, 0.85, 0], size: [3.2, 1.7, 3.2], rot: [Math.PI, 0, 0], color: '#78350f', rough: 0.9 },
    { shape: 'cylinder', pos: [0, 1.85, 0], size: [3.4, 0.45, 3.4], color: col || '#22c55e', rough: 0.8 },
    { shape: 'cylinder', pos: [-0.8, 2.55, -0.4], size: [0.3, 1.1, 0.3], color: '#78350f' },
    { shape: 'cone', pos: [-0.8, 3.45, -0.4], size: [1.3, 1.3, 1.3], color: '#15803d' },
    { shape: 'cylinder', pos: [0.9, 2.45, 0.5], size: [0.25, 0.9, 0.25], color: '#78350f' },
    { shape: 'cone', pos: [0.9, 3.2, 0.5], size: [1.0, 1.1, 1.0], color: '#16a34a' },
  ],
  skyscraper: (col) => [
    { shape: 'box', pos: [0, 3.6, 0], size: [2.4, 7.2, 2.4], color: col || '#475569', metal: 0.65, rough: 0.25 },
    { shape: 'box', pos: [0, 3.6, -1.22], size: [1.8, 6.2, 0.08], color: '#bae6fd', emissive: '#38bdf8', metal: 0.9, rough: 0.1 },
    { shape: 'box', pos: [0, 3.6, 1.22], size: [1.8, 6.2, 0.08], color: '#bae6fd', emissive: '#38bdf8', metal: 0.9, rough: 0.1 },
    { shape: 'cylinder', pos: [0, 8.0, 0], size: [0.14, 1.8, 0.14], color: '#ef4444', emissive: '#ef4444' },
  ],
  burger: (col) => [
    { shape: 'cylinder', pos: [0, 0.28, 0], size: [1.5, 0.45, 1.5], color: '#f59e0b', rough: 0.7 },
    { shape: 'cylinder', pos: [0, 0.58, 0], size: [1.62, 0.16, 1.62], color: '#22c55e', rough: 0.5 },
    { shape: 'cylinder', pos: [0, 0.78, 0], size: [1.52, 0.28, 1.52], color: '#78350f', rough: 0.8 },
    { shape: 'box', pos: [0, 0.96, 0], size: [1.45, 0.1, 1.45], rot: [0, 0.4, 0], color: '#facc15', rough: 0.35 },
    { shape: 'sphere', pos: [0, 1.15, 0], size: [1.5, 0.72, 1.5], color: col || '#f59e0b', rough: 0.65 },
  ],
  man: (col) => [
    { shape: 'capsule', pos: [0, 1.15, 0], size: [0.64, 1.05, 0.44], color: col || '#3b82f6' },
    { shape: 'sphere', pos: [0, 1.92, 0], size: [0.56, 0.56, 0.56], color: '#f1c27d' },
    { shape: 'capsule', pos: [-0.44, 1.18, 0], size: [0.2, 0.75, 0.2], color: col || '#3b82f6', tag: 'arm' },
    { shape: 'capsule', pos: [0.44, 1.18, 0], size: [0.2, 0.75, 0.2], color: col || '#3b82f6', tag: 'arm' },
    { shape: 'capsule', pos: [-0.18, 0.38, 0], size: [0.24, 0.76, 0.24], color: '#1e293b', tag: 'leg' },
    { shape: 'capsule', pos: [0.18, 0.38, 0], size: [0.24, 0.76, 0.24], color: '#1e293b', tag: 'leg' },
  ],
  cow: (col) => [
    { shape: 'capsule', pos: [0, 1.05, 0], size: [1.0, 1.8, 1.0], rot: [Math.PI / 2, 0, 0], color: col || '#f8fafc' },
    { shape: 'sphere', pos: [0, 1.12, 0.1], size: [1.06, 0.65, 0.75], color: '#0f172a' },
    { shape: 'sphere', pos: [0, 1.38, -1.05], size: [0.68, 0.68, 0.68], color: col || '#f8fafc' },
    { shape: 'sphere', pos: [0, 1.24, -1.36], size: [0.5, 0.32, 0.34], color: '#f9a8d4' },
    { shape: 'cone', pos: [-0.22, 1.78, -1.0], size: [0.12, 0.32, 0.12], color: '#fef08a' },
    { shape: 'cone', pos: [0.22, 1.78, -1.0], size: [0.12, 0.32, 0.12], color: '#fef08a' },
    { shape: 'capsule', pos: [-0.32, 0.4, -0.55], size: [0.24, 0.8, 0.24], color: col || '#f8fafc', tag: 'leg' },
    { shape: 'capsule', pos: [0.32, 0.4, -0.55], size: [0.24, 0.8, 0.24], color: col || '#f8fafc', tag: 'leg' },
    { shape: 'capsule', pos: [-0.32, 0.4, 0.55], size: [0.24, 0.8, 0.24], color: col || '#f8fafc', tag: 'leg' },
    { shape: 'capsule', pos: [0.32, 0.4, 0.55], size: [0.24, 0.8, 0.24], color: col || '#f8fafc', tag: 'leg' },
  ],
  penguin: (col) => [
    { shape: 'capsule', pos: [0, 0.72, 0], size: [0.84, 1.2, 0.84], color: col || '#0f172a' },
    { shape: 'sphere', pos: [0, 0.68, -0.22], size: [0.65, 0.85, 0.42], color: '#ffffff' },
    { shape: 'sphere', pos: [0, 1.32, 0], size: [0.62, 0.62, 0.62], color: col || '#0f172a' },
    { shape: 'cone', pos: [0, 1.28, -0.38], size: [0.18, 0.32, 0.18], rot: [-Math.PI / 2, 0, 0], color: '#f97316' },
    { shape: 'box', pos: [-0.18, 0.08, -0.1], size: [0.22, 0.12, 0.34], color: '#f97316', tag: 'leg' },
    { shape: 'box', pos: [0.18, 0.08, -0.1], size: [0.22, 0.12, 0.34], color: '#f97316', tag: 'leg' },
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
  tree: (col) => [
    { shape: 'cylinder', pos: [0, 0.62, 0], size: [0.45, 1.25, 0.45], color: '#78350f', rough: 0.85 },
    { shape: 'cone', pos: [0, 1.6, 0], size: [2.1, 1.2, 2.1], color: col || '#15803d' },
    { shape: 'cone', pos: [0, 2.25, 0], size: [1.65, 1.2, 1.65], color: col || '#16a34a' },
    { shape: 'cone', pos: [0, 2.8, 0], size: [1.2, 1.2, 1.2], color: col || '#22c55e' },
  ],
  house: (col) => [
    { shape: 'box', pos: [0, 0.85, 0], size: [2.2, 1.7, 2.2], color: col || '#fbbf24' },
    { shape: 'cone', pos: [0, 2.3, 0], size: [3.1, 1.25, 3.1], rot: [0, Math.PI / 4, 0], color: '#dc2626' },
    { shape: 'box', pos: [-0.55, 1.0, -1.12], size: [0.42, 0.42, 0.1], color: '#fef08a', emissive: '#facc15' },
    { shape: 'box', pos: [0.55, 1.0, -1.12], size: [0.42, 0.42, 0.1], color: '#fef08a', emissive: '#facc15' },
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
  dragon: (col) => [
    { shape: 'capsule', pos: [0, 1.1, 0], size: [0.95, 2.0, 0.95], rot: [Math.PI / 2, 0, 0], color: col || '#16a34a' },
    { shape: 'sphere', pos: [0, 1.75, -1.25], size: [0.75, 0.65, 0.85], color: col || '#16a34a' },
    { shape: 'box', pos: [-1.1, 1.5, 0], size: [1.6, 0.12, 0.9], rot: [0, 0, 0.3], color: '#dc2626', tag: 'wing' },
    { shape: 'box', pos: [1.1, 1.5, 0], size: [1.6, 0.12, 0.9], rot: [0, 0, -0.3], color: '#dc2626', tag: 'wing' },
    { shape: 'capsule', pos: [-0.35, 0.4, -0.5], size: [0.24, 0.8, 0.24], color: col || '#16a34a', tag: 'leg' },
    { shape: 'capsule', pos: [0.35, 0.4, -0.5], size: [0.24, 0.8, 0.24], color: col || '#16a34a', tag: 'leg' },
    { shape: 'capsule', pos: [-0.35, 0.4, 0.5], size: [0.24, 0.8, 0.24], color: col || '#16a34a', tag: 'leg' },
    { shape: 'capsule', pos: [0.35, 0.4, 0.5], size: [0.24, 0.8, 0.24], color: col || '#16a34a', tag: 'leg' },
  ],
  hat: (col) => [
    { shape: 'cylinder', pos: [0, 0.1, 0], size: [1.6, 0.12, 1.6], color: col || '#1e293b' },
    { shape: 'cylinder', pos: [0, 0.6, 0], size: [1.0, 0.9, 1.0], color: col || '#1e293b' },
    { shape: 'cylinder', pos: [0, 0.25, 0], size: [1.04, 0.18, 1.04], color: '#ef4444' },
  ],
};

const NOUN_ALIASES = [
  { key: 'elephant', words: ['fil', 'elephant', 'mamut'] },
  { key: 'frog', words: ['kurbağa', 'kurbaga', 'frog'] },
  { key: 'island', words: ['ada', 'island'] },
  { key: 'skyscraper', words: ['gökdelen', 'gokdelen', 'kule', 'bina', 'skyscraper', 'tower'] },
  { key: 'burger', words: ['hamburger', 'burger'] },
  { key: 'man', words: ['adam', 'insan', 'kadın', 'kadin', 'çocuk', 'cocuk', 'karakter', 'man', 'human', 'person', 'robot', 'uzaylı', 'uzayli'] },
  { key: 'cow', words: ['inek', 'cow', 'boğa', 'boga'] },
  { key: 'penguin', words: ['penguen', 'penguin'] },
  { key: 'car', words: ['araba', 'otomobil', 'taksi', 'kamyon', 'car', 'otobüs'] },
  { key: 'tree', words: ['ağaç', 'agac', 'çam', 'palmiye', 'tree', 'orman'] },
  { key: 'house', words: ['ev', 'villa', 'şato', 'house', 'kulübe'] },
  { key: 'ufo', words: ['ufo', 'uçan daire'] },
  { key: 'rocket', words: ['roket', 'füze', 'rocket'] },
  { key: 'dragon', words: ['ejderha', 'dinozor', 'dino', 'dragon', 'canavar', 'kuş', 'ejder'] },
  { key: 'hat', words: ['şapka', 'sapka', 'taç', 'tac', 'hat', 'crown'] },
];

function extractModifiers(low) {
  let scale = 1.0;
  if (/\b(dev|devasa|kocaman|büyük|buyuk|giant|huge|massive)\b/i.test(low)) scale = 2.9;
  else if (/\b(küçük|kucuk|minik|mini|tiny|small)\b/i.test(low)) scale = 0.5;

  let count = 1;
  if (/\b(bir sürü|bir suru|sürü|suru|ordu|yağmur|yağsın|yagsin|çok|cok|many|lots)\b/i.test(low)) {
    count = 6;
  } else {
    const m = low.match(/\b(\d+)\b/);
    if (m) count = Math.min(8, Math.max(1, parseInt(m[1], 10)));
  }

  let color = null;
  for (const c of COLOR_DICT) {
    if (c.words.some((w) => low.includes(w))) {
      color = c.hex;
      break;
    }
  }

  return {
    scale,
    count,
    color,
    flying: /\b(uç|uc|uçsun|ucsun|uçan|ucan|havada|gökyüzünde|gokyuzunde|fly|flying)\b/i.test(low),
    walking: /\b(yürü|yuru|yürüsün|yurusun|yürüyen|yuruyen|koş|kos|walk|walking)\b/i.test(low),
    dancing: /\b(dans|dance|dancing|oynasın|sallan)\b/i.test(low),
    bouncy: /\b(zıpla|zipla|sek|seksin|bounce|bouncy)\b/i.test(low),
    fromSky: /\b(gökyüzü|gokyuzu|gökten|düşsün|dussun|yağ|yag|fall)\b/i.test(low),
    riseFromWater: /\b(denizden|sudan|yükselsin|yukselsin|çıksın|rise)\b/i.test(low),
    upsideDown: /\b(ters dur|ters|upside down|baş aşağı)\b/i.test(low),
    atCenter: /\b(ortasına|ortasina|merkez|center)\b/i.test(low),
    hasHat: /\b(şapkalı|sapkali|şapka|sapka|hat)\b/i.test(low),
    hasGlasses: /\b(gözlüklü|gozluklu|gözlük|gozluk|glasses)\b/i.test(low),
    hasWings: /\b(kanatlı|kanatli|kanat|wings)\b/i.test(low),
    onEveryoneHead: /\b(herkesin kafas|kafasına|kafasina|everyone.*head)\b/i.test(low),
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
    // Dynamically attach walking legs to anything (like trees, houses, burgers!)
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

  // Physics & World environment rules
  if (low.includes('yer çekim') || low.includes('yerçekim') || low.includes('gravity')) {
    if (/\b(kapan|sıfır|yok|kapansın|off|zero)\b/i.test(low)) {
      worldChanges.push({ key: 'gravity', value: -0.5, durationMs: 25000 });
    } else if (/\b(ters|yukarı|reverse)\b/i.test(low)) {
      worldChanges.push({ key: 'gravity', value: 12, durationMs: 20000 });
    } else {
      worldChanges.push({ key: 'gravity', value: -18 });
    }
  }

  if (/\b(yere dokunduğumda zıpla|zıplayayım|trambolin zemin|yer zıplatsın|bouncy floor)\b/i.test(low)) {
    worldChanges.push({ key: 'bouncyFloor', value: true, durationMs: 30000 });
  }

  if (/\b(ters dön|dünya ters|upside down world)\b/i.test(low)) {
    worldChanges.push({ key: 'inverted', value: true, durationMs: 22000 });
  }

  if (/\b(her yer su|su dol|sel|deniz olsun|okyanus|suyla kaplan|flood)\b/i.test(low)) {
    worldChanges.push({ key: 'waterLevel', value: 1.5 });
  } else if (/\b(su çekil|kurusun)\b/i.test(low)) {
    worldChanges.push({ key: 'waterLevel', value: -10 });
  }

  if (/\b(buz|kaygan|don|ice)\b/i.test(low)) {
    worldChanges.push({ key: 'iceMode', value: true });
  }

  if (/\b(herkes dev|devleş|büyüyelim)\b/i.test(low)) {
    worldChanges.push({ key: 'playerScale', value: 2.5 });
  } else if (/\b(küçülelim|herkes küçük)\b/i.test(low)) {
    worldChanges.push({ key: 'playerScale', value: 0.5 });
  }

  if (/\b(gece|karanlık|night)\b/i.test(low)) {
    worldChanges.push({ key: 'skyColor', value: '#090d1f' });
  } else if (/\b(gündüz|sabah|day)\b/i.test(low)) {
    worldChanges.push({ key: 'skyColor', value: '#7dd3fc' });
  } else if (/\b(disko|gökkuşağı|parti|disco|rainbow)\b/i.test(low)) {
    worldChanges.push({ key: 'discoSky', value: true, durationMs: 25000 });
  } else if (mods.color && (low.includes('gökyüzü') || low.includes('hava') || low.includes('sky'))) {
    worldChanges.push({ key: 'skyColor', value: mods.color });
  }

  // Player head accessories ("Herkesin kafasına dev şapkalar gelsin")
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

  // Check if modifying ALL existing entities of a kind ("Bütün ağaçlar yürümeye başlasın", "Arabalar uçsun")
  let matchedKey = null;
  for (const entry of NOUN_ALIASES) {
    if (entry.words.some((w) => low.includes(w))) {
      matchedKey = entry.key;
      break;
    }
  }

  const isGlobalModify = /\b(bütün|tüm|hepsi|all)\b/i.test(low) || (matchedKey === 'car' && mods.flying);
  if (isGlobalModify && matchedKey && (mods.walking || mods.flying || mods.dancing || mods.bouncy)) {
    targetModifiers.push({
      matchKind: matchedKey,
      walking: mods.walking,
      flying: mods.flying,
      dancing: mods.dancing,
      bouncy: mods.bouncy,
    });
  }

  // Build entity blueprint if any noun OR no pure world-only command
  let entitySpec = null;
  if (!mods.onEveryoneHead && (matchedKey || worldChanges.length === 0)) {
    const palette = ['#ec4899', '#a855f7', '#38bdf8', '#f59e0b', '#22c55e', '#ef4444'];
    const chosenColor = mods.color || palette[Math.floor(Math.random() * palette.length)];

    let parts;
    if (matchedKey && RECIPES[matchedKey]) {
      parts = RECIPES[matchedKey](mods.color).map((p) => ({ ...p, pos: [...p.pos] }));
    } else {
      // Dynamic procedural sculpture for ANY unseen noun/idea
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
Return ONLY valid JSON with:
{
  "entities": [
    {
      "kind": "string",
      "label": "short display label",
      "color": "#hex",
      "scale": 1.0,
      "count": 1,
      "flying": false,
      "walking": false,
      "dancing": false,
      "bouncy": false,
      "fromSky": false,
      "riseFromWater": false,
      "upsideDown": false,
      "atCenter": false,
      "parts": [
        { "shape": "sphere|box|cylinder|cone|capsule|torus|poly", "pos": [x,y,z], "size": [sx,sy,sz], "rot": [rx,ry,rz], "color": "#hex", "emissive": "#hex_optional", "tag": "leg|arm|wing|optional" }
      ]
    }
  ],
  "worldChanges": [
    { "key": "gravity|inverted|waterLevel|iceMode|skyColor|discoSky|playerScale|bouncyFloor|playerAccessory", "value": any, "durationMs": 25000 }
  ],
  "targetModifiers": [
    { "matchKind": "string", "walking": false, "flying": false, "dancing": false, "bouncy": false }
  ],
  "sound": "magic|boom|boing|splash|music"
}`;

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

  // 1. Try external LLM if configured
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

  // 2. Multi-clause local semantic NLP blueprint synthesizer (always succeeds)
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

  return {
    ok: true,
    entities,
    worldChanges,
    targetModifiers,
    sound,
  };
}
