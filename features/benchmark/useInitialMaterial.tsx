"use client";
import { createContext, useContext, useEffect, useRef } from "react";

// An explicit user choice hands immutable files to just one mounted reader.
// Defer a tick so a cancelled mount or Strict Mode replay cannot start a read.
export const InitialMaterial = createContext<{ files: File[]; clear: () => void } | null>(null);
export function useInitialMaterial(read: (files: File[]) => void) {
  const source = useContext(InitialMaterial),
    fn = useRef(read);
  useEffect(() => {
    fn.current = read;
  });
  useEffect(() => {
    if (!source?.files.length) return;
    const timer = setTimeout(() => {
      source.clear();
      fn.current(source.files);
    }, 0);
    return () => clearTimeout(timer);
  }, [source]);
}
