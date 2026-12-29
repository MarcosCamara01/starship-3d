import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

export function shouldSampleAnalytics(raw: string | undefined, roll = Math.random()): boolean {
  const trimmed = raw?.trim();
  if (!trimmed) return true;
  const rate = Number(trimmed);
  if (!Number.isFinite(rate)) return true;
  if (rate <= 0) return false;
  if (rate >= 1) return true;
  return roll < rate;
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root");
createRoot(root).render(<App />);

const key = import.meta.env.VITE_POSTHOG_KEY?.trim();
if (key && shouldSampleAnalytics(import.meta.env.VITE_ANALYTICS_SAMPLE_RATE)) {
  const start = () =>
    import("./analytics")
      .then(({ startAnalytics }) => startAnalytics(key))
      .catch(() => {});
  if (window.requestIdleCallback) window.requestIdleCallback(start, { timeout: 3000 });
  else setTimeout(start, 0);
}
