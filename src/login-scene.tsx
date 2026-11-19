import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

const turn = Math.PI * 2;
const shades = ['#395de1', '#765dfb', '#a479ff', '#e2abff', '#9e97ff', '#4bd7ec', '#4696fd', '#5045d8'];

// Deterministic positions keep the scene still when motion is paused.
function seeded(index: number) {
  const value = Math.sin(index * 92.731 + 128.2) * 18253.953;
  return value - Math.floor(value);
}

interface Point { x: number; y: number; depth: number }

function draw(context: CanvasRenderingContext2D, width: number, height: number, time: number) {
  context.clearRect(0, 0, width, height);
  const scale = Math.min(width * .30, height * .26);
  const cx = width * .52;
  const cy = height * (width < 520 ? .52 : .44);
  const inclination = .58 + Math.sin(time * .38) * .10;
  const tilt = -.33 + Math.sin(time * .24) * .08;
  const cosPitch = Math.cos(inclination);
  const sinPitch = Math.sin(inclination);
  const cosTilt = Math.cos(tilt);
  const sinTilt = Math.sin(tilt);

  function project(angle: number, cross: number, offset = 0): Point {
    const pulse = Math.sin(angle * 3 - time * 1.38);
    const radius = 1 + Math.cos(angle * 2 + time * .45) * .12 + pulse * .10 + (.22 + .07 * pulse) * Math.cos(cross) + offset;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    const y = .23 * Math.sin(cross) + .21 * Math.sin(angle * 2 - time * .64) + .08 * Math.cos(angle * 4 + time * .8);
    const vertical = y * cosPitch + z * sinPitch;
    const depth = z * cosPitch - y * sinPitch;
    const camera = 3.8 / (3.8 - depth);
    return { x: cx + (x * cosTilt - vertical * sinTilt) * scale * camera,
      y: cy + (x * sinTilt + vertical * cosTilt) * scale * camera, depth };
  }

  const glow = context.createRadialGradient(cx, cy, 0, cx, cy, scale * 2.05);
  glow.addColorStop(0, '#362b6a37'); glow.addColorStop(.55, '#25215c22'); glow.addColorStop(1, '#07081400');
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);

  // Low-contrast, projected coordinate lines suggest a track underneath the pulse.
  context.lineWidth = 1;
  context.strokeStyle = '#8a78e71c';
  context.beginPath();
  for (let line = -9; line <= 9; line++) {
    context.moveTo(cx + line * width / 22, height * .58);
    context.lineTo(cx + line * width / 7, height);
  }
  for (let line = 1; line <= 8; line++) {
    const y = height * (.58 + .42 * (line / 8) ** 1.8);
    context.moveTo(0, y); context.lineTo(width, y);
  }
  context.stroke();

  for (let index = 0; index < 135; index++) {
    const x = seeded(index + 22) * width;
    const y = seeded(index + 422) * height * .88;
    const energy = .08 + seeded(index + 882) * .48;
    context.globalAlpha = energy * (.75 + .25 * Math.sin(time * 1.5 + index));
    context.fillStyle = index % 6 === 0 ? '#7deaff' : '#bbb5ff';
    const dot = index % 11 === 0 ? 1.5 : .8;
    context.fillRect(x, y, dot, dot);
  }

  context.globalCompositeOperation = 'lighter';
  const filaments = width < 500 ? 20 : 31;
  for (let line = 0; line < filaments; line++) {
    const cross = (line / filaments) * turn + time * .24;
    for (let span = 0; span < shades.length; span++) {
      const start = span * turn / shades.length;
      const phase = (span + time * .31) % shades.length;
      const midpoint = project(start + .4, cross);
      context.strokeStyle = shades[Math.floor(phase)];
      context.globalAlpha = (.075 + .12 * (line % 4 === 0 ? 1 : .38)) * (.91 + .24 * midpoint.depth);
      context.lineWidth = line % 6 === 0 ? 1.55 : .75;
      context.beginPath();
      for (let step = 0; step <= 15; step++) {
        const point = project(start + step * turn / (shades.length * 15), cross);
        if (step === 0) context.moveTo(point.x, point.y); else context.lineTo(point.x, point.y);
      }
      context.stroke();
    }
  }

  // Narrow waves of light travel through the filaments, like a pulse through a sensor trace.
  for (let spark = 0; spark < 9; spark++) {
    const angle = spark * turn / 9 + time * (spark % 2 ? .71 : .93);
    const cross = spark * 1.37 + time * .36;
    const color = spark % 3 === 0 ? '#6cf6f1' : '#c0a5ff';
    const head = project(angle, cross, .035);
    context.strokeStyle = color;
    for (let trail = 15; trail >= 1; trail--) {
      const a = project(angle - trail * .028, cross, .035);
      const b = project(angle - (trail - 1) * .028, cross, .035);
      context.globalAlpha = (1 - trail / 16) ** 2 * (.55 + .24 * head.depth);
      context.lineWidth = .9 + (16 - trail) / 10;
      context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y); context.stroke();
    }
    const shine = context.createRadialGradient(head.x, head.y, 0, head.x, head.y, 11);
    shine.addColorStop(0, color); shine.addColorStop(1, `${color}00`);
    context.globalAlpha = .73;
    context.fillStyle = shine;
    context.fillRect(head.x - 11, head.y - 11, 22, 22);
    context.fillStyle = '#f1faff';
    context.fillRect(head.x - .9, head.y - .9, 1.8, 1.8);
  }

  context.globalCompositeOperation = 'source-over';
  context.globalAlpha = 1;
}

export function LoginScene() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const elapsed = useRef(1.8);
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const change = () => setPlaying(!preference.matches);
    preference.addEventListener('change', change);
    return () => preference.removeEventListener('change', change);
  }, []);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (!element || !ctx) return;
    let width = 0, height = 0, frame = 0, previous = 0;
    function redraw() { if (ctx && width && height) draw(ctx, width, height, elapsed.current); }
    function size() {
      if (!element || !ctx) return;
      width = element.clientWidth; height = element.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, width < 500 ? 1.35 : 1.65);
      element.width = Math.round(width * ratio); element.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      redraw();
    }
    function animate(now: number) {
      if (!previous || now - previous >= 1000 / 34) {
        elapsed.current += previous ? Math.min((now - previous) / 1000, .06) : 0;
        previous = now;
        redraw();
      }
      frame = requestAnimationFrame(animate);
    }
    function visibility() {
      cancelAnimationFrame(frame); previous = 0;
      if (playing && !document.hidden) frame = requestAnimationFrame(animate);
    }
    const observer = new ResizeObserver(size);
    observer.observe(element); size(); visibility();
    document.addEventListener('visibilitychange', visibility);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); document.removeEventListener('visibilitychange', visibility); };
  }, [playing]);

  return <>
    <canvas ref={canvas} className="entry-canvas" aria-hidden="true" />
    <button className="entry-motion" type="button" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pausar animação' : 'Reproduzir animação'} title={playing ? 'Pausar animação' : 'Reproduzir animação'}>
      {playing ? <Pause size={16} /> : <Play size={16} />}
    </button>
  </>;
}
