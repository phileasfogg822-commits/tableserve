// Dish3D — interactive 3D dish, built procedurally with Three.js.
// No model files, no network fetch at runtime. Plate/bowl + food shaped per
// dish family (rice mound, grill cubes, curry bowl, drink glass, bread, dessert).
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

function mat(THREE, color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.65, metalness: 0.05, ...opts });
}

function buildDish(THREE, dish, group) {
  const family = dishFamily(dish);
  const plateWhite = mat(THREE, 0xf8f4ec, { roughness: 0.35 });
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.15, 0.14, 48), plateWhite);
  plate.position.y = 0.07; plate.receiveShadow = true; group.add(plate);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.07, 12, 48), plateWhite);
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.14; group.add(rim);

  const add = (mesh, x = 0, y = 0, z = 0) => {
    mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh); return mesh;
  };
  const sphere = (r, color, sx = 1, sy = 1, sz = 1, opts) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 18), mat(THREE, color, opts));
    m.scale.set(sx, sy, sz); return m;
  };
  const box = (w, h, d, color, opts) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(THREE, color, opts));
  const cyl = (rt, rb, h, color, opts, seg = 32) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(THREE, color, opts));

  if (family === 'rice') {
    // Saffron rice mound + garnish
    const mound = sphere(1.05, 0xe8a33d, 1, 0.62, 1); add(mound, 0, 0.45, 0);
    const mound2 = sphere(0.7, 0xf2b84b, 1, 0.6, 1); add(mound2, 0.25, 0.7, 0.15);
    [[-0.5, 0.75, 0.4, 0x2e7d32], [0.45, 0.85, -0.35, 0xc62828], [0, 0.95, 0.45, 0x2e7d32], [-0.2, 0.8, -0.5, 0xf5f5f5]].forEach(([x, y, z, c]) => add(sphere(0.09, c), x, y, z));
    // A few grains scattered on the plate
    for (let i = 0; i < 8; i++) add(sphere(0.05, 0xf2b84b), Math.cos(i * 1.7) * 1.2, 0.18, Math.sin(i * 1.7) * 1.2);
  } else if (family === 'grill') {
    // Char-grilled cubes on the plate + skewer
    const cols = [0xb45309, 0x9a3412, 0xc2703d, 0x7c2d12];
    const spots = [[-0.55, 0, 0.3], [0, 0, 0.55], [0.55, 0, 0.1], [-0.25, 0, -0.5], [0.35, 0, -0.55], [0, 0.45, 0]];
    spots.forEach(([x, , z], i) => {
      const c = add(box(0.52, 0.42, 0.52, cols[i % cols.length]), x, 0.36, z);
      c.rotation.y = i * 0.5;
      add(sphere(0.07, 0x3f1d0b), x + 0.15, 0.58, z + 0.1); // char spots
    });
    const skewer = add(cyl(0.03, 0.03, 2.6, 0x9ca3af, { metalness: 0.6, roughness: 0.3 }, 8), 0, 0.42, 0);
    skewer.rotation.z = Math.PI / 2; skewer.rotation.y = 0.6;
    add(sphere(0.09, 0x2e7d32), -0.85, 0.2, 0.75); // mint leaf
    add(sphere(0.09, 0xc62828), 0.9, 0.2, -0.6); // tomato
  } else if (family === 'curry') {
    // Bowl of curry with a glossy surface + garnish
    const bowl = add(cyl(1.25, 0.75, 0.55, 0x374151, { roughness: 0.4 }, 48), 0, 0.35, 0);
    add(cyl(1.28, 1.28, 0.08, 0x1f2937, {}, 48), 0, 0.62, 0);
    const curry = add(cyl(1.12, 1.12, 0.06, dish.name.toLowerCase().includes('palak') || dish.name.toLowerCase().includes('daal') ? 0x5a7d2a : 0xc2410c, { roughness: 0.25 }, 48), 0, 0.64, 0);
    curry.receiveShadow = false;
    [[-0.4, 0.7, 0.3, 0x7c2d12], [0.35, 0.7, -0.2, 0x92400e], [0, 0.7, 0.5, 0x166534]].forEach(([x, y, z, c]) => add(sphere(0.16, c), x, y, z));
    add(sphere(0.06, 0xf5f5f5), 0.2, 0.72, 0.25); // cream swirl dot
  } else if (family === 'drink') {
    // Glass with drink + lime / straw
    const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.5, 1.5, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0xdbeafe, transparent: true, opacity: 0.35, roughness: 0.1, side: THREE.DoubleSide }));
    add(glass, 0, 0.9, 0);
    const liquidColor = /lime/.test(dish.name.toLowerCase()) ? 0xa3e635 : /mango/.test(dish.name.toLowerCase()) ? 0xf59e0b : /chai/.test(dish.name.toLowerCase()) ? 0x92400e : 0xf472b6;
    add(cyl(0.56, 0.46, 1.15, liquidColor, { roughness: 0.2 }, 32), 0, 0.75, 0);
    add(cyl(0.58, 0.58, 0.06, 0xfde68a, { roughness: 0.2 }, 32), 0, 1.32, 0); // top surface
    const straw = add(cyl(0.05, 0.05, 1.6, 0xf97316, {}, 8), 0.25, 1.5, 0); straw.rotation.z = -0.25;
    const lime = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.09, 10, 24), mat(THREE, 0x84cc16));
    add(lime, -0.55, 1.55, 0); lime.rotation.set(0.4, 0.5, 0);
    // Saucer under the glass
    const saucer = add(cyl(0.95, 0.7, 0.08, 0xffffff, { roughness: 0.35 }, 40), 0, 0.18, 0);
    saucer.receiveShadow = true;
  } else if (family === 'bread') {
    const naan = add(cyl(1.05, 1.05, 0.12, 0xe8c47a, { roughness: 0.8 }, 40), 0, 0.22, 0);
    naan.scale.set(1, 1, 0.85);
    const naan2 = add(cyl(0.9, 0.9, 0.1, 0xdfb264, { roughness: 0.8 }, 40), 0.15, 0.32, 0.1);
    naan2.rotation.y = 0.4; naan2.scale.set(1, 1, 0.85);
    [[-0.3, 0.3, 0.2], [0.3, 0.3, -0.2], [0, 0.3, 0.4]].forEach(([x, y, z]) => add(sphere(0.06, 0x8a5a1e), x, y, z));
    add(box(0.22, 0.14, 0.22, 0xfde68a), 0.35, 0.42, 0.3); // butter
  } else if (family === 'dessert') {
    const bowl = add(cyl(1.0, 0.6, 0.5, 0xf472b6, { roughness: 0.4 }, 40), 0, 0.35, 0);
    const isKulfi = /kulfi/.test(dish.name.toLowerCase());
    if (isKulfi) {
      const stick = add(box(0.12, 0.7, 0.12, 0xd6a35c), 0, 0.9, 0); stick.rotation.z = 0.15;
      add(cyl(0.32, 0.28, 0.9, 0xfef3c7, { roughness: 0.5 }, 24), 0, 0.75, 0);
    } else {
      [[-0.4, 0.65, 0.2, 0x92400e], [0.35, 0.65, -0.1, 0x92400e], [0, 0.65, 0.45, 0xb45309]].forEach(([x, y, z, c]) => add(sphere(0.28, c), x, y, z));
      add(sphere(0.07, 0xf59e0b), 0.1, 0.9, 0.1); // saffron
      add(sphere(0.06, 0x166534), -0.2, 0.88, -0.2); // pistachio
    }
  } else if (family === 'snack') {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.0, 4), mat(THREE, 0xd97706, { roughness: 0.8 }));
    add(cone, -0.35, 0.65, 0.2); cone.rotation.set(0.3, 0.6, -0.5);
    const cone2 = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.95, 4), mat(THREE, 0xb45309, { roughness: 0.8 }));
    add(cone2, 0.45, 0.62, -0.15); cone2.rotation.set(-0.2, 0.3, 0.55);
    add(cyl(0.4, 0.3, 0.25, 0xf5f5f5, { roughness: 0.4 }, 24), 0.75, 0.28, 0.55); // yoghurt pot
    add(sphere(0.08, 0xc62828), 0.75, 0.45, 0.55);
  } else {
    // Generic plated dish — dome mound + garnish
    add(sphere(0.95, 0xd97706, 1, 0.55, 1), 0, 0.4, 0);
    add(sphere(0.1, 0x2e7d32), -0.4, 0.75, 0.3);
    add(sphere(0.1, 0xc62828), 0.4, 0.78, -0.25);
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
    let rotY = 0.6, rotX = 0.15, dist = 4.6, lastInteract = 0, pinchD = 0;
    let tiltGroup, dishGroup, steam = [];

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
        renderer.domElement.style.display = 'block';
        renderer.domElement.style.touchAction = 'none';
        mount.appendChild(renderer.domElement);

        scene = new THREE.Scene();
        camera = new THREE.PerspectiveCamera(38, w / h, 0.1, 100);
        camera.position.set(0, 2.4, dist);
        camera.lookAt(0, 0.55, 0);

        scene.add(new THREE.AmbientLight(0xffffff, 0.85));
        scene.add(new THREE.HemisphereLight(0xfff7ed, 0xe7e5e4, 0.6));
        const sun = new THREE.DirectionalLight(0xffffff, 1.6);
        sun.position.set(3, 6, 4); sun.castShadow = true;
        sun.shadow.mapSize.set(1024, 1024);
        scene.add(sun);
        const warm = new THREE.PointLight(0xffb36b, 12, 12); warm.position.set(-2.5, 2.5, 2); scene.add(warm);

        const shadow = new THREE.Mesh(new THREE.CircleGeometry(2.1, 48), new THREE.ShadowMaterial({ opacity: 0.18 }));
        shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.001; shadow.receiveShadow = true; scene.add(shadow);

        tiltGroup = new THREE.Group(); dishGroup = new THREE.Group();
        tiltGroup.add(dishGroup); scene.add(tiltGroup);
        buildDish(THREE, dish, dishGroup);

        if (hot) {
          const steamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 });
          for (let i = 0; i < 10; i++) {
            const s = new THREE.Mesh(new THREE.SphereGeometry(0.07 + Math.random() * 0.06, 10, 8), steamMat.clone());
            s.position.set((Math.random() - 0.5) * 1.2, 0.9 + Math.random() * 1.2, (Math.random() - 0.5) * 1.2);
            s.userData = { speed: 0.25 + Math.random() * 0.3, phase: Math.random() * Math.PI * 2 };
            steam.push(s); scene.add(s);
          }
        }

        const el = renderer.domElement;
        const onDown = (e) => { pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); el.setPointerCapture(e.pointerId); if (pointers.size === 2) { const p = [...pointers.values()]; pinchD = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); } };
        const onMove = (e) => {
          if (!pointers.has(e.pointerId)) return;
          const prev = pointers.get(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
          lastInteract = performance.now();
          if (pointers.size === 1) { rotY += (e.clientX - prev.x) * 0.008; rotX = Math.max(-0.15, Math.min(0.55, rotX + (e.clientY - prev.y) * 0.004)); }
          else if (pointers.size === 2) { const p = [...pointers.values()]; const d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); if (pinchD) dist = Math.max(2.6, Math.min(7.5, dist * (pinchD / d))); pinchD = d; }
        };
        const onUp = (e) => { pointers.delete(e.pointerId); lastInteract = performance.now(); };
        const onWheel = (e) => { e.preventDefault(); dist = Math.max(2.6, Math.min(7.5, dist + e.deltaY * 0.004)); lastInteract = performance.now(); };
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
          dishGroup.position.y = Math.sin(t * 1.2) * 0.02; // gentle float
          steam.forEach((s) => { s.position.y += s.userData.speed * 0.016; s.position.x += Math.sin(t + s.userData.phase) * 0.002; s.material.opacity = 0.45 * (1 - (s.position.y - 0.9) / 1.6); if (s.position.y > 2.5) { s.position.y = 0.9; s.material.opacity = 0.45; } });
          camera.position.set(Math.sin(rotY * 0.15) * 0.4, 2.4, dist);
          camera.lookAt(0, 0.55, 0);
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
      if (scene) scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; if (Array.isArray(m)) m.forEach((x) => x.dispose?.()); else m?.dispose?.(); });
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
