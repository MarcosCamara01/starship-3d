import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");
createRoot(root).render(<App />);

const key = import.meta.env.VITE_POSTHOG_KEY?.trim();
if (key) {
  const start = () =>
    import("./analytics")
      .then(({ startAnalytics }) => startAnalytics(key))
      .catch(() => {});
  if (window.requestIdleCallback) window.requestIdleCallback(start, { timeout: 3000 });
  else setTimeout(start, 0);
}
