import { createContext, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

// Fragments stay in the browser. Only this literal selects a view. Never restore
// a filename, report, model, command or toggle from a URL.
const fragment = "#inventory";
export const inventoryPath = "/benchmarks/device-check" + fragment;
export const InventoryEntry = createContext(0);

export function useInventoryLink() {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const [request, setRequest] = useState(0);
  const reveal = useCallback(() => {
    if (!disclosure.current) return;
    disclosure.current.open = true;
    setRequest(n => n + 1);
  }, []);
  useEffect(() => {
    const navigate = () => { if (window.location.hash === fragment) reveal(); };
    navigate();
    window.addEventListener("hashchange", navigate);
    return () => window.removeEventListener("hashchange", navigate);
  }, [reveal]);
  function follow(event: React.MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    // A same-fragment click has no hashchange event. Reopen in place even if
    // the user has since collapsed a panel or started editing a different task.
    if (window.location.hash !== fragment || window.location.search) {
      window.history.pushState(null, "", inventoryPath);
    }
    reveal();
  }
  return { disclosure, request, follow, reset: () => setRequest(0) };
}

export function useInventoryFocus(request: number, open: boolean) {
  const panel = useRef<HTMLDetailsElement>(null);
  const handled = useRef(0);
  useLayoutEffect(() => {
    if (!request || handled.current === request || !panel.current) return;
    // Keep the native disclosures and the existing form instance, including
    // any unsaved edits. Do not click or open the OS file chooser.
    for (let p: HTMLElement | null = panel.current; p; p = p.parentElement) {
      if (p instanceof HTMLDetailsElement) p.open = true;
    }
    // Opening the innermost details mounts its contents on the toggle event.
    if (!open) return;
    const target = panel.current.querySelector<HTMLInputElement>("[data-stock-file]");
    if (!target) return;
    handled.current = request;
    target.focus({preventScroll: true});
    target.closest("label")?.scrollIntoView({block: "center", behavior: "instant"});
  }, [request, open]);
  return panel;
}
