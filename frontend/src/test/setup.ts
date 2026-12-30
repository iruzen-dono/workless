import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

// Testing Library does not auto-clean between tests outside the Jest globals.
afterEach(() => {
  cleanup();
});

// jsdom n'a pas d'IntersectionObserver : framer-motion (useInView de CountUp,
// Sparkline…) l'appelle au montage. Un stub no-op laisse ces composants rendre.
if (typeof globalThis.IntersectionObserver === "undefined") {
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
    root = null;
    rootMargin = "";
    thresholds = [];
  } as unknown as typeof IntersectionObserver;
}
