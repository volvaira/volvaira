'use client';
import { useEffect, useRef } from 'react';

// The hero object: a procedural orbital station wheel (three.js). 6 spokes, a rim of 36 dark-titanium segments,
// signal-orange running lights on the inner edge, segments lighting up in turn. Slow constant rotation; the camera
// moves toward the rim as the hero scrolls away. Loaded lazily after the hero text has painted; the poster
// (/media/hero.jpg, CSS background) stays for reduced motion, no WebGL, or until the first frame renders.
// Rendering pauses while the hero is off-screen or the tab is hidden.
export function HeroWheel() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const probe = document.createElement('canvas');
    if (!(probe.getContext('webgl2') || probe.getContext('webgl'))) return;

    let disposed = false;
    let cleanup = () => {};
    const start = async () => {
      const THREE = await import('three');
      if (disposed) return;
      const W = () => el.clientWidth || window.innerWidth;
      const H = () => el.clientHeight || window.innerHeight;
      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.setSize(W(), H());
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      renderer.setClearColor(0x05070a, 1);
      el.appendChild(renderer.domElement);
      renderer.domElement.setAttribute('aria-hidden', 'true');

      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog(0x05070a, 30, 90);
      const camera = new THREE.PerspectiveCamera(32, W() / H(), 0.1, 400);

      // light: one hard cold sun from the upper left, a dim fill, orange practicals near the rim
      scene.add(new THREE.HemisphereLight(0x9fb4d6, 0x050608, 0.35));
      const sun = new THREE.DirectionalLight(0xe8f0ff, 3.2);
      sun.position.set(-18, 16, 10);
      scene.add(sun);
      const glow = new THREE.PointLight(0xff5a1f, 18, 22, 1.6);
      scene.add(glow);

      const wheel = new THREE.Group();
      const spin = new THREE.Group();
      wheel.add(spin);
      scene.add(wheel);

      const titanium = new THREE.MeshStandardMaterial({ color: 0x4a4f57, metalness: 0.72, roughness: 0.42 });
      const darkTi = new THREE.MeshStandardMaterial({ color: 0x2a2e34, metalness: 0.6, roughness: 0.55 });

      const R = 5, N = 36, radial = 0.62, depth = 0.95;
      const segArc = (2 * Math.PI * R) / N;
      const seg = new THREE.InstancedMesh(new THREE.BoxGeometry(segArc * 0.955, radial, depth), titanium, N);
      const strip = new THREE.InstancedMesh(new THREE.BoxGeometry(segArc * 0.9, 0.05, depth * 0.36), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), N);
      const tick = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, radial * 0.82, 0.03), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), N);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1), pos = new THREE.Vector3(), zAxis = new THREE.Vector3(0, 0, 1);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        q.setFromAxisAngle(zAxis, a - Math.PI / 2);
        pos.set(Math.cos(a) * R, Math.sin(a) * R, 0);
        seg.setMatrixAt(i, m.compose(pos, q, s1));
        pos.set(Math.cos(a) * (R - radial / 2 - 0.03), Math.sin(a) * (R - radial / 2 - 0.03), 0);
        strip.setMatrixAt(i, m.compose(pos, q, s1));
        pos.set(Math.cos(a) * R, Math.sin(a) * R, depth / 2 + 0.016);
        tick.setMatrixAt(i, m.compose(pos, q, s1));
      }
      const off = new THREE.Color(0x000000);
      for (let i = 0; i < N; i++) { strip.setColorAt(i, off); tick.setColorAt(i, off); }
      spin.add(seg, strip, tick);

      // inner and outer lips of the rim
      const lip = new THREE.TorusGeometry(R - radial / 2, 0.07, 8, 144);
      const lipIn = new THREE.Mesh(lip, darkTi); lipIn.position.z = depth / 2; spin.add(lipIn);
      const lipIn2 = lipIn.clone(); lipIn2.position.z = -depth / 2; spin.add(lipIn2);
      const outer = new THREE.TorusGeometry(R + radial / 2, 0.06, 8, 144);
      const o1 = new THREE.Mesh(outer, darkTi); o1.position.z = depth / 2; spin.add(o1);
      const o2 = o1.clone(); o2.position.z = -depth / 2; spin.add(o2);
      // continuous orange running light along the inner edge
      const run = new THREE.Mesh(new THREE.TorusGeometry(R - radial / 2 - 0.1, 0.022, 6, 200), new THREE.MeshBasicMaterial({ color: 0xff5a1f, toneMapped: false }));
      run.position.z = depth * 0.22;
      spin.add(run);

      // six spokes and the hub
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
        const len = R - radial / 2 - 0.9;
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, 0.3), titanium);
        spoke.position.set(Math.cos(a) * (0.9 + len / 2), Math.sin(a) * (0.9 + len / 2), 0);
        spoke.rotation.z = a;
        spin.add(spoke);
        const rib = new THREE.Mesh(new THREE.BoxGeometry(len * 0.92, 0.05, 0.36), darkTi);
        rib.position.copy(spoke.position); rib.rotation.z = a; spin.add(rib);
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 1.1, 48), titanium);
      hub.rotation.x = Math.PI / 2; spin.add(hub);
      const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, 0.4, 48), darkTi);
      hubCap.rotation.x = Math.PI / 2; hubCap.position.z = 0.72; spin.add(hubCap);
      const hubRing = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.05, 8, 64), new THREE.MeshBasicMaterial({ color: 0xff5a1f, toneMapped: false }));
      hubRing.position.z = 0.56; spin.add(hubRing);

      // a dark planet below with a thin cold terminator, and sparse stars
      const planet = new THREE.Mesh(new THREE.SphereGeometry(60, 64, 48), new THREE.MeshStandardMaterial({ color: 0x0c1a2c, roughness: 0.95, metalness: 0 }));
      planet.position.set(-6, -67, -26);
      scene.add(planet);
      const starGeo = new THREE.BufferGeometry();
      const sp = new Float32Array(900 * 3);
      for (let i = 0; i < 900; i++) {
        const u = Math.random() * Math.PI * 2, v = Math.acos(2 * Math.random() - 1), r = 150;
        sp[i * 3] = r * Math.sin(v) * Math.cos(u); sp[i * 3 + 1] = Math.abs(r * Math.cos(v)) * 0.9 + 5; sp[i * 3 + 2] = -Math.abs(r * Math.sin(v) * Math.sin(u));
      }
      starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
      scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xbfcbe0, size: 0.35, sizeAttenuation: true, transparent: true, opacity: 0.55, fog: false })));

      // layout: wheel to the right on wide screens, upper centre on phones
      let wideView = true;
      const layout = () => {
        const w = W(), h = H();
        renderer.setSize(w, h);
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        const wide = w / h > 1.05;
        wideView = wide;
        wheel.position.set(wide ? 4.6 : 0, wide ? 0.2 : 3.2, 0);
        wheel.rotation.set(-0.12, wide ? -0.62 : -0.42, 0.05);
        glow.position.set(wheel.position.x - 2, wheel.position.y + 1, 3);
      };
      layout();
      const ro = new ResizeObserver(layout);
      ro.observe(el);

      // scroll: dolly toward the rim while the hero leaves the screen
      let progress = 0;
      const onScroll = () => { progress = Math.min(1, Math.max(0, window.scrollY / Math.max(1, H()))); };
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });

      const orange = new THREE.Color(0xff5a1f), tmp = new THREE.Color();
      const strikes = [4, 13, 22, 31];
      let visible = true, raf = 0, last = performance.now(), t = 0, first = true;
      const frame = (now: number) => {
        raf = 0;
        if (!visible || document.hidden) return;
        const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
        spin.rotation.z -= dt * 0.06;
        const head = (t * 4) % N;
        for (let i = 0; i < N; i++) {
          let d = (head - i + N) % N; // segments behind the head fade out
          let k = d < 6 ? 1 - d / 6 : 0;
          if (strikes.includes(i)) k = Math.max(k, 0.85);
          tmp.copy(orange).multiplyScalar(0.06 + k * 1.5);
          strip.setColorAt(i, tmp);
          tmp.copy(orange).multiplyScalar(strikes.includes(i) ? 1.4 : k * 0.9);
          tick.setColorAt(i, tmp);
        }
        strip.instanceColor!.needsUpdate = true;
        tick.instanceColor!.needsUpdate = true;
        const e = progress * progress * (3 - 2 * progress);
        camera.position.set(-0.5 + e * (wheel.position.x + 1.5), 0.6 + e * 0.8, (wideView ? 21 : 24) - e * 10);
        camera.lookAt(wheel.position.x * (0.35 + e * 0.5), wheel.position.y * 0.4, 0);
        renderer.render(scene, camera);
        if (first) { first = false; el.dataset.ready = 'true'; }
        raf = requestAnimationFrame(frame);
      };
      const kick = () => { if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
      const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); });
      io.observe(el);
      document.addEventListener('visibilitychange', kick);
      kick();

      cleanup = () => {
        cancelAnimationFrame(raf);
        io.disconnect(); ro.disconnect();
        window.removeEventListener('scroll', onScroll);
        document.removeEventListener('visibilitychange', kick);
        scene.traverse((o) => {
          const mesh = o as unknown as { geometry?: { dispose(): void }; material?: { dispose(): void } | { dispose(): void }[] };
          mesh.geometry?.dispose();
          const mat = mesh.material;
          if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose();
        });
        renderer.dispose();
        renderer.domElement.remove();
        delete el.dataset.ready;
      };
    };

    // after the hero text is painted and the main thread is idle
    const go = () => { if (!disposed) start().catch(() => { /* poster stays */ }); };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const id = w.requestIdleCallback ? w.requestIdleCallback(go, { timeout: 1200 }) : window.setTimeout(go, 400);
    return () => { disposed = true; if (!w.requestIdleCallback) clearTimeout(id); cleanup(); };
  }, []);

  return <div ref={host} className="hero__bg" />;
}
