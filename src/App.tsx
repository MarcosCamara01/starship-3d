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

type ViewerState =
  | { status: "loading" }
  | { status: "ready"; viewer: Viewer }
  | { status: "unavailable" }
  | { status: "lost" };

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const [viewerState, setViewerState] = useState<ViewerState>({ status: "loading" });

  useEffect(() => {
    const container = host.current;
    if (!container) return;
    let viewer: Viewer;
    try {
      viewer = new Viewer(container, {
        onContextLost: () => setViewerState({ status: "lost" }),
        onContextRestored: () => setViewerState({ status: "ready", viewer }),
      });
    } catch {
      container.replaceChildren();
      setViewerState({ status: "unavailable" });
      return;
    }
    setViewerState({ status: "ready", viewer });
    if (import.meta.env.DEV) window.__archive = { store: useArchive, viewer };
    return () => {
      if (import.meta.env.DEV && window.__archive?.viewer === viewer) delete window.__archive;
      viewer.dispose();
    };
  }, []);

  const locale = useArchive((s) => s.locale);
  const { ui } = messagesFor(locale);
  useEffect(() => {
    document.documentElement.lang = locale;
    document.querySelector<HTMLMetaElement>("meta[name=description]")!.content = ui.pageDescription;
  }, [locale, ui.pageDescription]);

  const fallback =
    viewerState.status === "unavailable"
      ? { title: ui.webgl.unavailableTitle, body: ui.webgl.unavailableBody }
      : viewerState.status === "lost"
        ? { title: ui.webgl.lostTitle, body: ui.webgl.lostBody }
        : null;

  return (
    <div className="app">
      <div className="viewport" ref={host} />
      {viewerState.status === "ready" && <Interface viewer={viewerState.viewer} />}
      {fallback && (
        <main className="webgl-fallback" role="alert">
          <div className="card webgl-fallback-card">
            <h1 className="display">{fallback.title}</h1>
            <p>{fallback.body}</p>
            <img src="/og.png" alt="Starship V3" width={1200} height={630} />
            <button type="button" className="fire" onClick={() => location.reload()}>
              {ui.webgl.reload}
            </button>
          </div>
        </main>
      )}
    </div>
  );
}
