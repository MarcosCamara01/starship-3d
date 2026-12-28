import { useEffect, useRef, useState } from "react";
import { messagesFor } from "./i18n";
import { Viewer } from "./scene/viewer";
import "./scene/viewer.css";
import { useArchive } from "./store";
import { Interface } from "./ui/Interface";

declare global {
  interface Window {
    /** Development handle for scripts/shot.mjs. */
    __archive?: { store: typeof useArchive; viewer: Viewer };
  }
}

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const v = new Viewer(host.current);
    setViewer(v);
    if (import.meta.env.DEV) window.__archive = { store: useArchive, viewer: v };
    return () => v.dispose();
  }, []);

  const locale = useArchive((s) => s.locale);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.querySelector<HTMLMetaElement>("meta[name=description]")!.content = messagesFor(locale).ui.pageDescription;
  }, [locale]);

  return (
    <div className="app">
      <div className="viewport" ref={host} />
      {viewer && <Interface viewer={viewer} />}
    </div>
  );
}
