import * as matchers from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';

// Register jest-dom matchers explicitly because we run with `globals: false`.
expect.extend(matchers);

// React Testing Library's auto-cleanup is wired to globals=true; replicate it
// manually so each test starts with a clean DOM.
afterEach(() => {
  cleanup();
});

/*
 * jsdom 28 ships an empty localStorage object (no getItem/setItem/etc.) when
 * the document origin is about:blank. Install a Map-backed polyfill so the
 * theme system's localStorage calls work under test. Reset per test.
 */
{
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear(): void {
      store.clear();
    },
    getItem(key: string): string | null {
      return store.has(key) ? (store.get(key) as string) : null;
    },
    key(index: number): string | null {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
  };
  Object.defineProperty(window, 'localStorage', { value: storage, writable: false });
  Object.defineProperty(globalThis, 'localStorage', { value: storage, writable: false });
}

// jsdom doesn't ship ResizeObserver; Recharts' ResponsiveContainer needs it.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  } as unknown as typeof ResizeObserver;
}

/*
 * jsdom's matchMedia stub — the theme system reads `prefers-color-scheme` and
 * `prefers-reduced-motion` via window.matchMedia. Default matches = false
 * (light theme, motion enabled); individual tests can override by re-stubbing.
 */
type Listener = (e: MediaQueryListEvent) => void;
if (typeof window !== 'undefined' && typeof window.matchMedia !== 'function') {
  window.matchMedia = (query: string): MediaQueryList => {
    const listeners = new Set<Listener>();
    const mql: MediaQueryList = {
      matches: false,
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener === 'function') listeners.add(listener as Listener);
      },
      removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener === 'function') listeners.delete(listener as Listener);
      },
      addListener: (listener: Listener) => listeners.add(listener),
      removeListener: (listener: Listener) => listeners.delete(listener),
      dispatchEvent: (event: Event) => {
        for (const l of listeners) l(event as MediaQueryListEvent);
        return true;
      },
    };
    return mql;
  };
}
