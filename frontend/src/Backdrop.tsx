import { useEffect, useRef } from "react";

// Pactwatch NOC backdrop, hand rolled in canvas 2D.
// A drifting network graph (nodes joined by faint lines) over a slow ECG-style
// uptime line that crosses the bottom of the frame. Blue signal + green uptime,
// occasional red breach dip. Visible first frame, ResizeObserver driven,
// prefers-reduced-motion renders a single static frame, cleans up on unmount.

interface Node {
  x: number; // 0..1 base
  y: number; // 0..1 base
  ax: number; // drift amplitude
  ay: number;
  sp: number; // drift speed
  ph: number; // phase
  r: number; // radius px
  hot: boolean; // green vs blue accent
}

const SIGNAL = "91, 140, 255"; // --primary
const UPTIME = "67, 224, 160"; // --up
const BREACH = "255, 92, 122"; // --breach

function makeNodes(count: number): Node[] {
  const nodes: Node[] = [];
  for (let i = 0; i < count; i++) {
    // deterministic-ish spread so the first frame always looks intentional
    const gx = (i % 5) / 4;
    const gy = Math.floor(i / 5) / Math.max(1, Math.ceil(count / 5) - 1 || 1);
    nodes.push({
      x: 0.06 + gx * 0.88 + (Math.random() - 0.5) * 0.08,
      y: 0.08 + gy * 0.7 + (Math.random() - 0.5) * 0.08,
      ax: 0.015 + Math.random() * 0.03,
      ay: 0.02 + Math.random() * 0.035,
      sp: 0.12 + Math.random() * 0.28,
      ph: Math.random() * Math.PI * 2,
      r: 1.4 + Math.random() * 2.2,
      hot: Math.random() > 0.7,
    });
  }
  return nodes;
}

export function Backdrop({ className }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 0;
    let height = 0;
    let raf = 0;
    const nodes = makeNodes(26);

    function resize() {
      const parent = canvas!.parentElement;
      const rect = parent ? parent.getBoundingClientRect() : { width: 1440, height: 900 };
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      canvas!.width = Math.floor(width * dpr);
      canvas!.height = Math.floor(height * dpr);
      canvas!.style.width = width + "px";
      canvas!.style.height = height + "px";
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // ECG / uptime waveform sample at horizontal position x (px) and time t.
    function wave(xNorm: number, t: number): number {
      // base gentle sine ripple
      let v = Math.sin(xNorm * 9 + t * 1.4) * 0.18 + Math.sin(xNorm * 23 - t * 0.7) * 0.06;
      // a travelling heartbeat spike
      const beatPos = (t * 0.13) % 1.25 - 0.1;
      const d = xNorm - beatPos;
      if (Math.abs(d) < 0.05) {
        // sharp upstroke then a breach dip just after
        v += Math.exp(-(d * d) / 0.00025) * 0.9;
        v -= Math.exp(-((d - 0.03) * (d - 0.03)) / 0.0002) * 1.15;
      }
      return v;
    }

    function draw(t: number) {
      const time = t * 0.001;

      // base wash
      const base = ctx!.createLinearGradient(0, 0, width, height);
      base.addColorStop(0, "#0b0f17");
      base.addColorStop(1, "#070a11");
      ctx!.fillStyle = base;
      ctx!.fillRect(0, 0, width, height);

      // soft radial glow top-left (signal) and right (uptime)
      const g1 = ctx!.createRadialGradient(width * 0.18, height * 0.12, 0, width * 0.18, height * 0.12, Math.max(width, height) * 0.6);
      g1.addColorStop(0, `rgba(${SIGNAL}, 0.10)`);
      g1.addColorStop(1, `rgba(${SIGNAL}, 0)`);
      ctx!.fillStyle = g1;
      ctx!.fillRect(0, 0, width, height);
      const g2 = ctx!.createRadialGradient(width * 0.86, height * 0.3, 0, width * 0.86, height * 0.3, Math.max(width, height) * 0.55);
      g2.addColorStop(0, `rgba(${UPTIME}, 0.07)`);
      g2.addColorStop(1, `rgba(${UPTIME}, 0)`);
      ctx!.fillStyle = g2;
      ctx!.fillRect(0, 0, width, height);

      // compute node positions
      const pts = nodes.map((n) => {
        const cx = (n.x + Math.cos(time * n.sp + n.ph) * n.ax) * width;
        const cy = (n.y + Math.sin(time * n.sp * 1.15 + n.ph) * n.ay) * height;
        return { cx, cy, hot: n.hot, r: n.r };
      });

      // links between near nodes
      const maxDist = Math.min(width, height) * 0.26;
      ctx!.lineWidth = 1;
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const dx = pts[i].cx - pts[j].cx;
          const dy = pts[i].cy - pts[j].cy;
          const dist = Math.hypot(dx, dy);
          if (dist < maxDist) {
            const a = (1 - dist / maxDist) * 0.22;
            ctx!.strokeStyle = `rgba(${SIGNAL}, ${a.toFixed(3)})`;
            ctx!.beginPath();
            ctx!.moveTo(pts[i].cx, pts[i].cy);
            ctx!.lineTo(pts[j].cx, pts[j].cy);
            ctx!.stroke();
          }
        }
      }

      // nodes
      for (const p of pts) {
        const col = p.hot ? UPTIME : SIGNAL;
        const halo = ctx!.createRadialGradient(p.cx, p.cy, 0, p.cx, p.cy, p.r * 6);
        halo.addColorStop(0, `rgba(${col}, 0.5)`);
        halo.addColorStop(1, `rgba(${col}, 0)`);
        ctx!.fillStyle = halo;
        ctx!.beginPath();
        ctx!.arc(p.cx, p.cy, p.r * 6, 0, Math.PI * 2);
        ctx!.fill();
        ctx!.fillStyle = `rgba(${col}, 0.9)`;
        ctx!.beginPath();
        ctx!.arc(p.cx, p.cy, p.r, 0, Math.PI * 2);
        ctx!.fill();
      }

      // ECG uptime line across the bottom band
      const baseY = height * 0.82;
      const amp = Math.min(height * 0.16, 120);
      const step = Math.max(2, Math.floor(width / 320));
      // grid baseline
      ctx!.strokeStyle = `rgba(${UPTIME}, 0.12)`;
      ctx!.lineWidth = 1;
      ctx!.beginPath();
      ctx!.moveTo(0, baseY);
      ctx!.lineTo(width, baseY);
      ctx!.stroke();

      // the trace
      ctx!.lineWidth = 2;
      ctx!.lineJoin = "round";
      ctx!.beginPath();
      let breachX = -1;
      let breachY = 0;
      for (let px = 0; px <= width; px += step) {
        const xNorm = px / width;
        const v = wave(xNorm, time);
        const y = baseY - v * amp;
        if (px === 0) ctx!.moveTo(px, y);
        else ctx!.lineTo(px, y);
        if (v < -0.6 && breachX < 0) {
          breachX = px;
          breachY = y;
        }
      }
      ctx!.strokeStyle = `rgba(${UPTIME}, 0.65)`;
      ctx!.shadowColor = `rgba(${UPTIME}, 0.55)`;
      ctx!.shadowBlur = 8;
      ctx!.stroke();
      ctx!.shadowBlur = 0;

      // mark the breach dip in red
      if (breachX >= 0) {
        ctx!.fillStyle = `rgba(${BREACH}, 0.9)`;
        ctx!.beginPath();
        ctx!.arc(breachX, breachY, 3, 0, Math.PI * 2);
        ctx!.fill();
      }
    }

    resize();
    draw(0); // visible first frame

    if (!reduced) {
      const loop = (t: number) => {
        draw(t);
        raf = window.requestAnimationFrame(loop);
      };
      raf = window.requestAnimationFrame(loop);
    }

    let ro: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        resize();
        if (reduced) draw(0);
      });
      if (canvas.parentElement) ro.observe(canvas.parentElement);
    }

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      if (ro) ro.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}
