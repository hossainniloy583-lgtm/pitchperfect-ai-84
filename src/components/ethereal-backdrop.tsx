import { useEffect, useRef } from "react";

const motes = Array.from({ length: 34 }, (_, i) => ({
  left: (i * 37.3) % 100,
  top: (i * 61.7) % 100,
  size: 2 + ((i * 7) % 4),
  delay: (i * 0.73) % 9,
  duration: 9 + ((i * 3) % 8),
}));

const stars = Array.from({ length: 60 }, (_, i) => ({
  left: (i * 53.1) % 100,
  top: (i * 29.9) % 100,
  size: 1 + ((i * 5) % 3),
  delay: (i * 0.41) % 6,
  duration: 2.5 + ((i * 7) % 5),
}));

/** Fixed dreamlike backdrop: drifting aurora clouds, light motes, soft grain; follows the cursor gently. */
export function EtherealBackdrop() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        ref.current?.style.setProperty("--mx", `${(e.clientX / window.innerWidth - 0.5) * 40}px`);
        ref.current?.style.setProperty("--my", `${(e.clientY / window.innerHeight - 0.5) * 40}px`);
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div ref={ref} className="ethereal" aria-hidden>
      <div className="ethereal-grid" />
      {stars.map((s, i) => (
        <span key={`s${i}`} className="ethereal-star" style={{ left: `${s.left}%`, top: `${s.top}%`, width: s.size, height: s.size, animationDelay: `${s.delay}s`, animationDuration: `${s.duration}s` }} />
      ))}
      <div className="ethereal-orb ethereal-orb-a" />
      <div className="ethereal-orb ethereal-orb-b" />
      <div className="ethereal-orb ethereal-orb-c" />
      <div className="ethereal-orb ethereal-orb-d" />
      <div className="ethereal-rays" />
      {motes.map((m, i) => (
        <span
          key={i}
          className="ethereal-mote"
          style={{ left: `${m.left}%`, top: `${m.top}%`, width: m.size, height: m.size, animationDelay: `${m.delay}s`, animationDuration: `${m.duration}s` }}
        />
      ))}
      <div className="ethereal-grain" />
    </div>
  );
}
