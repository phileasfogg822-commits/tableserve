// Dish3D — interactive 3D dish, built procedurally with Three.js.
// No model files, no network fetch at runtime. Realism comes from
// canvas-generated textures (rice grains, curry oil, grill stripes, naan
// browning, wood grain), displaced/irregular geometry, glossy physical
// materials (clearcoat sauces, matte rice, charred grill), warm key +
// fill lighting with ACES tone mapping, and real plate/bowl/table shapes.
// Drag/swipe to rotate, pinch/scroll to zoom, auto-rotates when idle.
// Falls back to a flat 2D card if WebGL is unavailable.
import { useEffect, useRef, useState } from 'react';

export function dishFamily(dish) {
  const s = `${dish?.name || ''} ${dish?.category || ''}`.toLowerCase();
  if (/lime|lassi|chai|drink|mango|soft|juice|shake|coffee/.test(s)) return 'drink';
  if (/biryani|rice|pulao/.test(s)) return 'rice';
  if (/karahi|butter chicken|daal|dal|palak|curry|makhani|masala|korma/.test(s)) return 'curry';
  if (/naan|roti|bread|paratha|kulcha/.test(s)) return 'bread';
  if (/gulab|rasmalai|kulfi|dessert|kheer|halwa|ice/.test(s)) return 'dessert';
  if (/samosa|chaat|puri|pakora/.test(s)) return 'snack';
  if (/tikka|kebab|boti|wings|chapli|platter|grill|seekh|malai/.test(s)) return 'grill';
  return 'plate';
}

const FAMILY_LABEL = {
  rice: '3D · Rice mound', grill: '3D · Char-grill plate', curry: '3D · Curry bowl',
  drink: '3D · Glass', bread: '3D · Fresh bread', dessert: '3D · Dessert bowl',
  snack: '3D · Snack plate', plate: '3D · Plated dish',
};

// Deterministic pseudo-random from a seed, so the same dish always looks the same.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// --- Canvas textures (all generated locally, no network) ---
function canvasTexture(THREE, size, draw, repeat = 1) {
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 4;
  return t;
}
function speckle(ctx, size, rand, n, colors, rMin, rMax, alpha = 1) {
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = alpha * (0.4 + rand() * 0.6);
    ctx.fillStyle = colors[Math.floor(rand() * colors.length)];
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, rMin + rand() * (rMax - rMin), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function makeTextures(THREE, dish) {
  const rand = rng(hashStr(dish?.name || 'dish'));
  const rice = canvasTexture(THREE, 256, (ctx, s) => {
    ctx.fillStyle = '#e8a83c'; ctx.fillRect(0, 0, s, s);
    // Individual rice grains: short pale-gold capsules at random angles
    const cols = ['#f6c453', '#e89b2e', '#f9d976', '#d98a1f', '#fff3c4', '#f2b84b'];
    for (let i = 0; i < 900; i++) {
      ctx.save();
      ctx.translate(rand() * s, rand() * s);
      ctx.rotate(rand() * Math.PI);
      ctx.fillStyle = cols[Math.floor(rand() * cols.length)];
      ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.ellipse(0, 0, 6 + rand() * 4, 2 + rand() * 1.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // Saffron strands + herb flecks
    for (let i = 0; i < 26; i++) {
      ctx.strokeStyle = i % 3 ? '#c62828' : '#2e7d32';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      const x = rand() * s, y = rand() * s;
      ctx.moveTo(x, y); ctx.lineTo(x + 6 + rand() * 8, y + (rand() - 0.5) * 6); ctx.stroke();
    }
  });
  const curry = canvasTexture(THREE, 256, (ctx, s) => {
    ctx.fillStyle = '#b63a0e'; ctx.fillRect(0, 0, s, s);
    // Glossy oil pools — lighter and darker blobs with soft edges
    for (let i = 0; i < 28; i++) {
      const g = ctx.createRadialGradient(rand() * s, rand() * s, 1, rand() * s, rand() * s, 14 + rand() * 30);
      const light = rand() > 0.5;
      g.addColorStop(0, light ? 'rgba(224,90,26,0.55)' : 'rgba(90,20,4,0.5)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    }
    speckle(ctx, s, rand, 160, ['#7c2d12', '#3f1d0b', '#e05a1a', '#f5f5f5'], 1, 2.5, 0.8);
    // Cream swirl
    ctx.strokeStyle = 'rgba(245,245,245,0.7)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(s * 0.6, s * 0.4, 34, 0.4, 2.6); ctx.stroke();
  });
  const char = canvasTexture(THREE, 256, (ctx, s) => {
    ctx.fillStyle = '#a35a24'; ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, rand, 220, ['#8a4a1c', '#c2703d', '#7c2d12'], 2, 7, 0.7);
    // Dark grill stripes
    ctx.fillStyle = 'rgba(40,14,4,0.85)';
    for (let x = -s; x < s * 2; x += 34) {
      ctx.save(); ctx.translate(x, 0); ctx.rotate(0.5);
      ctx.fillRect(0, -s, 13, s * 3); ctx.restore();
    }
    speckle(ctx, s, rand, 60, ['#1f0d02', '#3f1d0b'], 1, 3, 0.9);
  });
  const naan = canvasTexture(THREE, 256, (ctx, s) => {
    ctx.fillStyle = '#eec27e'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 42; i++) {
      const x = rand() * s, y = rand() * s, r = 5 + rand() * 16;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      g.addColorStop(0, 'rgba(138,90,30,0.75)'); g.addColorStop(1, 'rgba(138,90,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    speckle(ctx, s, rand, 40, ['#5a3a12', '#3f1d0b'], 1, 2, 0.9); // char dots
    speckle(ctx, s, rand, 120, ['#fff8e7'], 1, 2, 0.5); // flour dust
  });
  const wood = canvasTexture(THREE, 512, (ctx, s) => {
    ctx.fillStyle = '#8a5a33'; ctx.fillRect(0, 0, s, s);
    // Planks + wavy grain
    for (let p = 0; p < 5; p++) {
      ctx.fillStyle = `rgba(0,0,0,${0.08 + rand() * 0.08})`;
      ctx.fillRect(0, p * (s / 5), s, 2);
      ctx.fillStyle = ['#96683e', '#7c4f2a', '#9c6f42'][p % 3];
      ctx.fillRect(0, p * (s / 5) + 2, s, s / 5 - 2);
      ctx.strokeStyle = 'rgba(60,35,10,0.35)'; ctx.lineWidth = 1.2;
      for (let gLine = 0; gLine < 7; gLine++) {
        ctx.beginPath();
        const y0 = p * (s / 5) + rand() * (s / 5);
        ctx.moveTo(0, y0);
        for (let x = 0; x <= s; x += 32) ctx.lineTo(x, y0 + Math.sin(x / 60 + gLine) * 3);
        ctx.stroke();
      }
    }
    speckle(ctx, s, rand, 30, ['#5a3a1a'], 3, 8, 0.5); // knots
  });
  const ceramic = canvasTexture(THREE, 256, (ctx, s) => {
    ctx.fillStyle = '#f8f4ec'; ctx.fillRect(0, 0, s, s);
    speckle(ctx, s, rand, 500, ['#e7e0d2', '#fffdf8'], 0.5, 1.5, 0.6);
  });
  const lime = canvasTexture(THREE, 128, (ctx, s) => {
    ctx.fillStyle = '#65a30d'; ctx.beginPath(); ctx.arc(64, 64, 62, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d9f99d'; ctx.beginPath(); ctx.arc(64, 64, 52, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#a3e635'; ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(64, 64);
      ctx.lineTo(64 + Math.cos(a) * 48, 64 + Math.sin(a) * 48); ctx.stroke();
    }
  });
  const syrup = canvasTexture(THREE, 256, (ctx, s) => {
    ctx.fillStyle = '#6b2d0a'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 20; i++) {
      const g = ctx.createRadialGradient(rand() * s, rand() * s, 1, rand() * s, rand() * s, 20 + rand() * 30);
      g.addColorStop(0, 'rgba(180,83,9,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    }
    speckle(ctx, s, rand, 80, ['#92400e', '#3f1d0b'], 1, 3, 0.7);
  });
  const steam = (() => {
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  return { rice, curry, char, naan, wood, ceramic, lime, syrup, steam };
}

function std(THREE, color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.04, ...opts });
}
function gloss(THREE, color, opts = {}) {
  // Glossy physical material — clearcoat reads as wet/oily/syrupy.
  return new THREE.MeshPhysicalMaterial({ color, roughness: 0.18, metalness: 0, clearcoat: 0.9, clearcoatRoughness: 0.25, ...opts });
}

// Push every vertex a little along its direction — turns perfect domes/cubes
// into irregular, hand-made-looking mounds.
function displace(geo, amp, seed) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n = 0.6 * Math.sin(x * 3.1 + seed) + 0.4 * Math.sin(y * 4.7 + seed * 2) + 0.35 * Math.cos(z * 3.7 + seed);
    const len = Math.hypot(x, y, z) || 1;
    const k = 1 + (amp * n) / len;
    pos.setXYZ(i, x * k, y * k, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}

function buildDish(THREE, dish, group, tex) {
  const family = dishFamily(dish);
  const rand = rng(hashStr(dish?.name || 'dish') + 7);
  const ceramicMat = std(THREE, 0xffffff, { roughness: 0.3, map: tex.ceramic });

  // Wooden table + woven placemat under everything
  const table = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.1, 48), std(THREE, 0xffffff, { roughness: 0.75, map: tex.wood }));
  table.position.y = -0.05; table.receiveShadow = true; group.add(table);
  const mat2 = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.05, 0.04, 48), std(THREE, 0xc2703d, { roughness: 0.9 }));
  mat2.position.y = 0.02; mat2.receiveShadow = true; group.add(mat2);

  // Real plate: shallow lathe profile with a rim, not a flat cylinder
  const platePts = [];
  [[0, 0.06], [0.9, 0.06], [1.3, 0.1], [1.5, 0.2], [1.58, 0.28]].forEach(([x, y]) => platePts.push(new THREE.Vector2(x, y)));
  const plate = new THREE.Mesh(new THREE.LatheGeometry(platePts, 56), ceramicMat);
  plate.position.y = 0.04; plate.receiveShadow = true; group.add(plate);

  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh); return mesh;
  };
  const sphere = (r, material, sx = 1, sy = 1, sz = 1) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), material);
    m.scale.set(sx, sy, sz); return m;
  };
  const box = (w, h, d, material) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  const cyl = (rt, rb, h, material, seg = 36) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  // Coriander leaf: a few flattened green leaflets
  const coriander = (x, y, z, s = 1) => {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const leaf = sphere(0.09 * s, std(THREE, i % 2 ? 0x166534 : 0x15803d, { roughness: 0.5 }), 1, 0.25, 0.6);
      leaf.position.set((rand() - 0.5) * 0.14, 0, (rand() - 0.5) * 0.14);
      leaf.rotation.y = rand() * Math.PI;
      g.add(leaf);
    }
    g.position.set(x, y, z); group.add(g); return g;
  };
  const onionRing = (x, y, z, s = 1) => {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13 * s, 0.032 * s, 10, 24), std(THREE, 0xf3e8ff, { roughness: 0.4 }));
    ring.rotation.x = Math.PI / 2 - 0.25; ring.position.set(x, y, z);
    ring.castShadow = true; group.add(ring); return ring;
  };
  const lemonWedge = (x, y, z) => {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.09, 20, 1, false, 0, Math.PI), std(THREE, 0xfacc15, { roughness: 0.45 }));
    w.position.set(x, y, z); w.rotation.set(0.3, rand() * Math.PI, 0.4);
    w.castShadow = true; group.add(w); return w;
  };

  if (family === 'rice') {
    // Irregular saffron-rice mound (displaced sphere + rice-grain texture)
    const moundGeo = displace(new THREE.SphereGeometry(1.05, 48, 32), 0.09, 3);
    const mound = new THREE.Mesh(moundGeo, std(THREE, 0xffffff, { roughness: 0.85, map: tex.rice }));
    mound.scale.set(1, 0.62, 1); add(mound, 0, 0.42, 0);
    // ~70 individual grains sitting on the mound surface
    const grainCols = [0xf6c453, 0xe89b2e, 0xf9d976, 0xfff3c4];
    const grainGeo = new THREE.SphereGeometry(0.07, 8, 6);
    for (let i = 0; i < 70; i++) {
      const phi = rand() * 1.15, theta = rand() * Math.PI * 2;
      const r = 1.02;
      const gx = r * Math.sin(phi) * Math.cos(theta);
      const gy = 0.42 + r * Math.cos(phi) * 0.62;
      const gz = r * Math.sin(phi) * Math.sin(theta);
      const g = new THREE.Mesh(grainGeo, std(THREE, grainCols[i % grainCols.length], { roughness: 0.8 }));
      g.scale.set(1.7, 0.55, 0.55);
      g.position.set(gx, gy + 0.03, gz);
      g.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      g.castShadow = true; group.add(g);
    }
    // Fried onions (thin dark-gold rings), coriander, lemon wedge
    onionRing(-0.45, 0.95, 0.35, 1.1); onionRing(0.4, 0.9, -0.3, 0.9);
    coriander(-0.15, 1.0, 0.45); coriander(0.5, 0.85, 0.3);
    lemonWedge(0.85, 0.32, 0.55);
    // A few loose grains on the plate
    for (let i = 0; i < 10; i++) {
      const g = new THREE.Mesh(grainGeo, std(THREE, 0xf2b84b, { roughness: 0.8 }));
      g.scale.set(1.7, 0.55, 0.55);
      g.position.set(Math.cos(i * 1.7) * 1.3, 0.3, Math.sin(i * 1.7) * 1.3);
      g.rotation.y = i; group.add(g);
    }
  } else if (family === 'grill') {
    // Char-grilled cubes: displaced boxes with grill-stripe texture
    const charMat = std(THREE, 0xffffff, { roughness: 0.7, map: tex.char });
    const spots = [[-0.55, 0.3], [0, 0.55], [0.55, 0.1], [-0.25, -0.5], [0.35, -0.55], [0, 0]];
    spots.forEach(([x, z], i) => {
      const geo = displace(new THREE.BoxGeometry(0.52, 0.42, 0.52, 4, 4, 4), 0.02, i + 1);
      const c = new THREE.Mesh(geo, charMat);
      add(c, x, 0.48, z); c.rotation.y = i * 0.5;
      // Charred blister
      add(sphere(0.06, std(THREE, 0x1f0d02, { roughness: 0.95 })), x + 0.15, 0.7, z + 0.08);
    });
    // Metal skewer through the cubes
    const skewer = add(cyl(0.03, 0.03, 2.7, std(THREE, 0xd1d5db, { metalness: 0.85, roughness: 0.25 }), 10), 0, 0.5, 0);
    skewer.rotation.z = Math.PI / 2; skewer.rotation.y = 0.6;
    onionRing(-0.85, 0.32, 0.75); onionRing(0.9, 0.32, -0.6);
    coriander(-0.7, 0.32, -0.7); lemonWedge(0.95, 0.32, 0.5);
    add(sphere(0.14, gloss(THREE, 0x991b1b, { roughness: 0.3 })), -0.95, 0.36, -0.35); // tomato wedge
  } else if (family === 'curry') {
    // Real bowl (lathe) + glossy curry surface with oil sheen
    const bowlPts = [[0, 0.05], [0.55, 0.05], [0.85, 0.14], [1.12, 0.38], [1.22, 0.58]].map(([x, y]) => new THREE.Vector2(x, y));
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 56), std(THREE, 0x1f2937, { roughness: 0.35 }));
    add(bowl, 0, 0.04, 0);
    const green = /palak|daal|dal/.test(dish.name.toLowerCase());
    const currySurf = new THREE.Mesh(new THREE.CircleGeometry(1.1, 48), gloss(THREE, 0xffffff, { map: tex.curry, roughness: 0.15 }));
    currySurf.rotation.x = -Math.PI / 2; currySurf.position.y = 0.58; group.add(currySurf);
    // Chicken / paneer chunks poking through the sauce
    const chunkMat = std(THREE, 0xffffff, { roughness: 0.6, map: tex.char });
    [[-0.4, 0.3], [0.35, -0.2], [0, 0.5]].forEach(([x, z], i) => {
      const geo = displace(new THREE.SphereGeometry(0.2, 20, 14), 0.03, i + 5);
      add(new THREE.Mesh(geo, chunkMat), x, 0.6, z).scale.set(1, 0.6, 1);
    });
    coriander(0.2, 0.62, 0.25); coriander(-0.5, 0.62, -0.35);
    // Cream swirl ring
    const swirl = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.035, 8, 32, Math.PI * 1.4), std(THREE, 0xf5f5f5, { roughness: 0.3 }));
    swirl.rotation.x = Math.PI / 2; swirl.position.set(0.1, 0.6, -0.1); group.add(swirl);
    void green; // palak/daal use the same glossy curry surface; tint comes from the dish colour
  } else if (family === 'drink') {
    // Glass: physical material with transmission, liquid, ice, lime wheel, straw
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, transparent: true, opacity: 0.28, roughness: 0.05,
      metalness: 0, transmission: 0.85, thickness: 0.15, ior: 1.45, clearcoat: 1,
    });
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.5, 1.5, 40, 1, true), glassMat);
    add(glass, 0, 0.95, 0);
    const glassBase = add(cyl(0.52, 0.5, 0.06, glassMat, 40), 0, 0.22, 0);
    glassBase.material = glassMat;
    const liquidColor = /lime/.test(dish.name.toLowerCase()) ? 0xa3e635 : /mango/.test(dish.name.toLowerCase()) ? 0xf59e0b : /chai/.test(dish.name.toLowerCase()) ? 0x92400e : 0xf472b6;
    add(cyl(0.56, 0.46, 1.15, gloss(THREE, liquidColor, { roughness: 0.1 }), 40), 0, 0.8, 0);
    add(cyl(0.57, 0.57, 0.05, gloss(THREE, 0xfde68a, { roughness: 0.15 }), 40), 0, 1.36, 0);
    // Ice cubes (clear, faceted)
    const iceMat = new THREE.MeshPhysicalMaterial({ color: 0xe0f2fe, transparent: true, opacity: 0.55, roughness: 0.1, transmission: 0.6, thickness: 0.4 });
    [[-0.2, 1.25, 0.15], [0.22, 1.28, -0.1]].forEach(([x, y, z], i) => {
      const ice = box(0.22, 0.22, 0.22, iceMat);
      add(ice, x, y, z); ice.rotation.set(i, i * 0.7, 0.4);
    });
    // Condensation droplets on the outside of the glass
    for (let i = 0; i < 14; i++) {
      const a = rand() * Math.PI * 2;
      const drop = sphere(0.02 + rand() * 0.02, std(THREE, 0xffffff, { roughness: 0.05 }), 1, 1.4, 1);
      drop.position.set(Math.cos(a) * 0.6, 0.5 + rand() * 0.9, Math.sin(a) * 0.6);
      group.add(drop);
    }
    const straw = add(cyl(0.05, 0.05, 1.7, std(THREE, 0xf97316, { roughness: 0.3 }), 10), 0.25, 1.55, 0);
    straw.rotation.z = -0.25;
    // Lime wheel on the rim, with a real segmented-lime texture
    const lime = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.07, 28), std(THREE, 0xffffff, { roughness: 0.4, map: tex.lime }));
    add(lime, -0.58, 1.62, 0); lime.rotation.set(0.5, 0.4, 0.2);
    const saucerPts = [[0, 0.06], [0.7, 0.06], [0.95, 0.14]].map(([x, y]) => new THREE.Vector2(x, y));
    const saucer = new THREE.Mesh(new THREE.LatheGeometry(saucerPts, 48), ceramicMat);
    saucer.position.y = 0.04; saucer.receiveShadow = true; group.add(saucer);
  } else if (family === 'bread') {
    // Naan: displaced discs with browning texture, stacked, butter on top
    const naanMat = std(THREE, 0xffffff, { roughness: 0.85, map: tex.naan });
    const n1geo = displace(new THREE.CylinderGeometry(1.05, 1.05, 0.12, 40), 0.02, 2);
    const n1 = new THREE.Mesh(n1geo, naanMat); add(n1, 0, 0.3, 0); n1.scale.set(1, 1, 0.85);
    const n2geo = displace(new THREE.CylinderGeometry(0.9, 0.9, 0.1, 40), 0.02, 4);
    const n2 = new THREE.Mesh(n2geo, naanMat); add(n2, 0.15, 0.4, 0.1); n2.rotation.y = 0.4; n2.scale.set(1, 1, 0.85);
    // Melting butter cube, glossy
    const butter = add(box(0.22, 0.14, 0.22, gloss(THREE, 0xfde68a, { roughness: 0.2 })), 0.35, 0.5, 0.3);
    butter.rotation.y = 0.5;
    coriander(-0.3, 0.48, -0.25);
  } else if (family === 'dessert') {
    const bowlPts = [[0, 0.05], [0.5, 0.05], [0.8, 0.14], [1.02, 0.36], [1.08, 0.5]].map(([x, y]) => new THREE.Vector2(x, y));
    const bowl = new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 48), std(THREE, 0xf472b6, { roughness: 0.35 }));
    add(bowl, 0, 0.04, 0);
    const isKulfi = /kulfi/.test(dish.name.toLowerCase());
    if (isKulfi) {
      const kulfi = add(cyl(0.32, 0.26, 0.95, std(THREE, 0xfef3c7, { roughness: 0.45 }), 28), 0, 0.85, 0);
      kulfi.rotation.z = 0.12;
      add(box(0.12, 0.7, 0.12, std(THREE, 0xd6a35c, { roughness: 0.6 })), 0.12, 1.15, 0).rotation.z = 0.15;
      add(sphere(0.05, std(THREE, 0x166534, { roughness: 0.5 })), -0.15, 1.05, 0.2);
    } else {
      // Gulab jamun / rasmalai: glossy syrup-coated spheres in a syrup pool
      const pool = new THREE.Mesh(new THREE.CircleGeometry(0.92, 40), gloss(THREE, 0xffffff, { map: tex.syrup, roughness: 0.12 }));
      pool.rotation.x = -Math.PI / 2; pool.position.y = 0.48; group.add(pool);
      const jamunMat = gloss(THREE, 0xffffff, { map: tex.syrup, roughness: 0.15 });
      [[-0.4, 0.2], [0.35, -0.1], [0, 0.45]].forEach(([x, z], i) => {
        const geo = displace(new THREE.SphereGeometry(0.28, 28, 20), 0.015, i + 9);
        add(new THREE.Mesh(geo, jamunMat), x, 0.68, z).scale.set(1, 0.85, 1);
      });
      // Pistachio slivers + saffron strands
      [[0.1, 0.9, 0.1], [-0.2, 0.88, -0.2]].forEach(([x, y, z]) => {
        const p = add(box(0.14, 0.02, 0.04, std(THREE, 0x166534, { roughness: 0.5 })), x, y, z);
        p.rotation.y = rand() * Math.PI;
      });
    }
  } else if (family === 'snack') {
    // Samosa: displaced pyramid cones with golden, blistered texture
    const samosaMat = std(THREE, 0xffffff, { roughness: 0.8, map: tex.naan });
    const c1geo = displace(new THREE.ConeGeometry(0.55, 1.0, 4), 0.03, 6);
    const c1 = new THREE.Mesh(c1geo, samosaMat); add(c1, -0.35, 0.75, 0.2); c1.rotation.set(0.3, 0.6, -0.5);
    const c2geo = displace(new THREE.ConeGeometry(0.5, 0.95, 4), 0.03, 8);
    const c2 = new THREE.Mesh(c2geo, samosaMat); add(c2, 0.45, 0.72, -0.15); c2.rotation.set(-0.2, 0.3, 0.55);
    // Chaat bowl: chickpeas, yoghurt swirl, tamarind drizzle, sev strands
    add(cyl(0.42, 0.32, 0.28, std(THREE, 0xf5f5f5, { roughness: 0.35 }), 28), 0.78, 0.36, 0.55);
    for (let i = 0; i < 8; i++) {
      add(sphere(0.06, std(THREE, 0xd97706, { roughness: 0.6 })), 0.55 + rand() * 0.45, 0.52, 0.35 + rand() * 0.4);
    }
    const drizzle = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.025, 8, 28, Math.PI * 1.5), gloss(THREE, 0x7c2d12, { roughness: 0.2 }));
    drizzle.rotation.x = Math.PI / 2; drizzle.position.set(0.78, 0.52, 0.55); group.add(drizzle);
    coriander(0.78, 0.54, 0.55, 0.8);
  } else {
    // Generic plated dish — irregular mound, sauce drizzle, garnish
    const moundGeo = displace(new THREE.SphereGeometry(0.95, 40, 28), 0.07, 11);
    const mound = new THREE.Mesh(moundGeo, gloss(THREE, 0xd97706, { roughness: 0.35 }));
    mound.scale.set(1, 0.55, 1); add(mound, 0, 0.48, 0);
    const drizzle = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.03, 8, 32, Math.PI * 1.6), gloss(THREE, 0x7c2d12, { roughness: 0.2 }));
    drizzle.rotation.x = Math.PI / 2; drizzle.position.set(0, 0.85, 0); group.add(drizzle);
    coriander(-0.4, 0.85, 0.3); lemonWedge(0.6, 0.32, 0.5);
  }
  return family;
}

export default function Dish3D({ dish }) {
  const mountRef = useRef(null);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const family = dishFamily(dish);
  const hot = /hot|medium/.test((dish?.spice || '').toLowerCase()) && family !== 'drink' && family !== 'dessert';

  useEffect(() => {
    let cancelled = false, raf = 0, renderer, scene, camera, ro;
    const mount = mountRef.current;
    if (!mount) return;
    const pointers = new Map();
    let rotY = 0.6, rotX = 0.15, dist = 4.9, lastInteract = 0, pinchD = 0;
    let tiltGroup, dishGroup, steamSprites = [];

    (async () => {
      try {
        if (!window.WebGLRenderingContext) throw new Error('WebGL is not available in this browser.');
        const THREE = await import('three');
        if (cancelled) return;
        const w = mount.clientWidth || 320, h = mount.clientHeight || 320;
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;
        renderer.domElement.style.display = 'block';
        renderer.domElement.style.touchAction = 'none';
        mount.appendChild(renderer.domElement);

        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(36, w / h, 0.1, 100);
        camera.position.set(0, 2.6, dist);
        camera.lookAt(0, 0.5, 0);

        // Warm key light (with soft shadows) + cool fill + warm rim + hemisphere
        scene.add(new THREE.HemisphereLight(0xfff7ed, 0x8a7a68, 0.55));
        const sun = new THREE.DirectionalLight(0xfff1dd, 2.4);
        sun.position.set(3.5, 6, 4); sun.castShadow = true;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.camera.left = -3.5; sun.shadow.camera.right = 3.5;
        sun.shadow.camera.top = 3.5; sun.shadow.camera.bottom = -3.5;
        sun.shadow.camera.far = 20; sun.shadow.bias = -0.0004;
        scene.add(sun);
        const fill = new THREE.DirectionalLight(0xdbeafe, 0.55);
        fill.position.set(-4, 2.5, 1.5); scene.add(fill);
        const rim = new THREE.PointLight(0xffb36b, 18, 14); rim.position.set(-2.5, 2.5, -2.5); scene.add(rim);
        const warm = new THREE.PointLight(0xffc07a, 8, 10); warm.position.set(2, 1.5, 2.5); scene.add(warm);

        tiltGroup = new THREE.Group(); dishGroup = new THREE.Group();
        tiltGroup.add(dishGroup); scene.add(tiltGroup);
        const tex = makeTextures(THREE, dish);
        buildDish(THREE, dish, dishGroup, tex);

        if (hot) {
          // Soft steam: camera-facing sprites with a radial-gradient texture
          const steamMat = new THREE.SpriteMaterial({ map: tex.steam, transparent: true, opacity: 0.4, depthWrite: false });
          for (let i = 0; i < 9; i++) {
            const s = new THREE.Sprite(steamMat.clone());
            const sc = 0.35 + Math.random() * 0.3;
            s.scale.set(sc, sc * 1.6, 1);
            s.position.set((Math.random() - 0.5) * 1.1, 1.0 + Math.random() * 1.1, (Math.random() - 0.5) * 1.1);
            s.userData = { speed: 0.3 + Math.random() * 0.35, phase: Math.random() * Math.PI * 2, base: sc };
            steamSprites.push(s); scene.add(s);
          }
        }

        const el = renderer.domElement;
        const onDown = (e) => { pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId); if (pointers.size === 2) { const p = [...pointers.values()]; pinchD = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); } };
        const onMove = (e) => {
          if (!pointers.has(e.pointerId)) return;
          const prev = pointers.get(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          lastInteract = performance.now();
          if (pointers.size === 1) { rotY += (e.clientX - prev.x) * 0.008; rotX = Math.max(-0.15, Math.min(0.55, rotX + (e.clientY - prev.y) * 0.004)); }
          else if (pointers.size === 2) { const p = [...pointers.values()]; const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); if (pinchD) dist = Math.max(2.8, Math.min(8, dist * (pinchD / d))); pinchD = d; }
        };
        const onUp = (e) => { pointers.delete(e.pointerId); lastInteract = performance.now(); };
        const onWheel = (e) => { e.preventDefault(); dist = Math.max(2.8, Math.min(8, dist + e.deltaY * 0.004)); lastInteract = performance.now(); };
        el.addEventListener('pointerdown', onDown); el.addEventListener('pointermove', onMove);
        el.addEventListener('pointerup', onUp); el.addEventListener('pointercancel', onUp);
        el.addEventListener('wheel', onWheel, { passive: false });

        ro = new ResizeObserver(() => {
          const nw = mount.clientWidth || 320, nh = mount.clientHeight || 320;
          camera.aspect = nw / nh; camera.updateProjectionMatrix(); renderer.setSize(nw, nh);
        });
        ro.observe(mount);

        const clock = new THREE.Clock();
        const tick = () => {
          if (cancelled) return;
          raf = requestAnimationFrame(tick);
          const t = clock.getElapsedTime();
          if (performance.now() - lastInteract > 2500) rotY += 0.006; // auto-rotate when idle
          tiltGroup.rotation.y = rotY; tiltGroup.rotation.x = rotX * 0.4;
          dishGroup.position.y = Math.sin(t * 1.2) * 0.015; // gentle float
          steamSprites.forEach((s) => {
            s.position.y += s.userData.speed * 0.016;
            s.position.x += Math.sin(t + s.userData.phase) * 0.002;
            const fade = 1 - (s.position.y - 1.0) / 1.6;
            s.material.opacity = 0.42 * Math.max(0, fade);
            const grow = 1 + (s.position.y - 1.0) * 0.35;
            s.scale.set(s.userData.base * grow, s.userData.base * 1.6 * grow, 1);
            if (s.position.y > 2.6) { s.position.y = 1.0; s.material.opacity = 0.42; }
          });
          camera.position.set(Math.sin(rotY * 0.15) * 0.4, 2.6, dist);
          camera.lookAt(0, 0.5, 0);
          renderer.render(scene, camera);
        };
        tick();
        setReady(true);
      } catch (err) {
        if (!cancelled) setError(err?.message || '3D could not start on this device.');
      }
    })();

    return () => {
      cancelled = true; cancelAnimationFrame(raf); ro?.disconnect();
      if (renderer) { renderer.dispose(); renderer.domElement?.parentNode?.removeChild(renderer.domElement); }
      if (scene) scene.traverse((o) => {
        o.geometry?.dispose?.();
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => { if (!m) return; m.map?.dispose?.(); m.dispose?.(); });
      });
    };
    // Rebuild when the dish changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dish?.id]);

  if (error) {
    return (
      <div className="dish3d-fallback">
        <div className="dish3d-emoji">{dish?.emoji || '🍽️'}</div>
        <p><b>3D view is not available on this device/browser</b><br />{error}<br />Showing the dish in 2D instead — you can still add it to your cart below.</p>
      </div>
    );
  }
  return (
    <div className="dish3d-wrap">
      <div ref={mountRef} className="dish3d-canvas" aria-label={`Interactive 3D view of ${dish?.name}`} />
      {!ready && <p className="muted dish3d-loading">Loading 3D dish…</p>}
      {ready && <p className="dish3d-hint">👆 Drag to rotate · Pinch / scroll to zoom · Auto-rotates when idle · {FAMILY_LABEL[family]}{hot ? ' · steaming hot' : ''}</p>}
    </div>
  );
}
