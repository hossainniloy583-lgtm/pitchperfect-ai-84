import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";

/** Site-wide inertial smooth scrolling + scroll-reveal observer. */
export function SmoothScroll() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let lenis: { raf: (t: number) => void; destroy: () => void; scrollTo: (t: Element | number, o?: object) => void } | null = null;
    let frame = 0;
    let cancelled = false;

    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.("a[href^='#']") as HTMLAnchorElement | null;
      if (!a || !lenis) return;
      const el = document.querySelector(a.getAttribute("href") || "");
      if (!el) return;
      e.preventDefault();
      lenis.scrollTo(el, { offset: -72 });
    };

    import("lenis").then(({ default: Lenis }) => {
      if (cancelled) return;
      document.documentElement.classList.add("lenis-on");
      lenis = new Lenis({ duration: 1.15, easing: (t: number) => 1 - Math.pow(1 - t, 4), smoothWheel: true }) as never;
      const loop = (t: number) => {
        lenis?.raf(t);
        frame = requestAnimationFrame(loop);
      };
      frame = requestAnimationFrame(loop);
      document.addEventListener("click", onClick);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      document.removeEventListener("click", onClick);
      document.documentElement.classList.remove("lenis-on");
      lenis?.destroy();
    };
  }, []);

  // Reveal-on-scroll: content stays visible until JS is ready (no blank SSR paint)
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const vh = window.innerHeight;
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) { e.target.setAttribute("data-shown", ""); observer.unobserve(e.target); }
      }),
      { threshold: 0.05, rootMargin: "0px 0px -24px 0px" },
    );
    let retry = 0;
    const scan = () => document.querySelectorAll("[data-reveal]:not([data-shown])").forEach((el) => {
      // Only touch nodes React has already hydrated, otherwise it reports a mismatch
      if (!Object.keys(el).some((k) => k.startsWith("__reactFiber"))) { if (!retry) retry = window.setTimeout(() => { retry = 0; scan(); }, 150); return; }
      if (el.getBoundingClientRect().top < vh) el.setAttribute("data-shown", "");
      else observer.observe(el);
    });
    const mo = new MutationObserver(scan);
    // Wait until hydration has settled so React never sees our attributes as a mismatch
    const t = window.setTimeout(() => {
      scan();
      document.documentElement.classList.add("reveal-ready");
      mo.observe(document.body, { childList: true, subtree: true });
    }, 120);
    return () => { window.clearTimeout(t); observer.disconnect(); mo.disconnect(); };
  }, [pathname]);

  return null;
}
