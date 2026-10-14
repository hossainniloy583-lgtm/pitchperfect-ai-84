import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";

/** Site-wide inertial smooth scrolling + scroll-reveal observer. */
export function SmoothScroll() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let lenis: { destroy: () => void; scrollTo: (t: HTMLElement | number, o?: { offset?: number }) => void } | null = null;
    let cancelled = false;

    const onClick = (e: MouseEvent) => {
      if (!(e.target instanceof Element)) return;
      const a = e.target.closest("a[href^='#']") as HTMLAnchorElement | null;
      if (!a || !lenis) return;
      const el = document.getElementById(decodeURIComponent(a.hash.slice(1)));
      if (!el) return;
      e.preventDefault();
      lenis.scrollTo(el, { offset: -72 });
    };

    import("lenis").then(({ default: Lenis }) => {
      if (cancelled) return;
      lenis = new Lenis({ duration: 1.15, easing: (t: number) => 1 - Math.pow(1 - t, 4), smoothWheel: true, autoRaf: true });
      document.documentElement.classList.add("lenis-on");
      document.addEventListener("click", onClick);
    });

    return () => {
      cancelled = true;
      document.removeEventListener("click", onClick);
      document.documentElement.classList.remove("lenis-on");
      lenis?.destroy();
    };
  }, []);

  // Keep server-rendered content visible until the observer has attached after hydration.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const tracked = new WeakSet<Element>();
    let retry = 0;
    const revealFrames = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) {
          observer.unobserve(e.target);
          // Give the hidden state a paint before revealing it.
          const frame = requestAnimationFrame(() => {
            e.target.setAttribute("data-shown", "");
            e.target.removeAttribute("data-reveal-pending");
            revealFrames.delete(frame);
          });
          revealFrames.add(frame);
        }
      }),
      { threshold: 0.01, rootMargin: "0px 0px -40px 0px" },
    );
    const scan = (root: ParentNode = document) => {
      const elements = [...root.querySelectorAll("[data-reveal]")];
      if (root instanceof Element && root.matches("[data-reveal]")) elements.push(root);
      elements.forEach((el) => {
        if (tracked.has(el)) return;
        // A public page may still be hydrating while its parent effect runs.
        if (!Object.keys(el).some((k) => k.startsWith("__reactFiber"))) {
          if (!retry) retry = window.setTimeout(() => { retry = 0; scan(); }, 150);
          return;
        }
        tracked.add(el);
        if (el.getBoundingClientRect().top < window.innerHeight - 40) {
          el.setAttribute("data-shown", "");
        } else {
          el.setAttribute("data-reveal-pending", "");
          observer.observe(el);
        }
      });
    };
    const mo = new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes) {
        // Streaming text and chat bubbles don't require a full-page layout scan.
        if (node instanceof Element && (node.matches("[data-reveal]") || node.querySelector("[data-reveal]"))) scan(node);
      }
    });
    // Wait until the page has loaded and the browser is idle, so lazy sections finish hydrating first.
    let t = 0;
    let idle = 0;
    const start = () => {
      const ric = (window as any).requestIdleCallback as undefined | ((cb: () => void, o: { timeout: number }) => number);
      const run = () => { scan(); mo.observe(document.body, { childList: true, subtree: true }); };
      if (ric) idle = ric(run, { timeout: 600 });
      else t = window.setTimeout(run, 150);
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      window.removeEventListener("load", start);
      window.clearTimeout(t);
      if (idle) (window as any).cancelIdleCallback?.(idle);
      window.clearTimeout(retry);
      revealFrames.forEach(cancelAnimationFrame);
      observer.disconnect();
      mo.disconnect();
      document.querySelectorAll("[data-reveal-pending]").forEach((el) => el.removeAttribute("data-reveal-pending"));
    };
  }, [pathname]);

  return null;
}
