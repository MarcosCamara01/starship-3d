import { subscribeEvents } from "./analyticsEvents";
import { useArchive } from "./store";

export async function startAnalytics(key: string) {
  const initial_language = useArchive.getState().locale;
  const viewport = matchMedia("(width <= 760px) and (aspect-ratio <= 4/3)").matches ? "mobile" : "desktop";
  const [{ default: posthog }] = await Promise.all([import("posthog-js"), import("posthog-js/dist/web-vitals")]);
  posthog.init(key, {
    api_host: import.meta.env.VITE_POSTHOG_HOST?.trim() || (import.meta.env.DEV ? "https://eu.i.posthog.com" : "/ingest"),
    ui_host: "https://eu.posthog.com",
    persistence: "memory",
    cookieless_mode: "always",
    person_profiles: "identified_only",
    capture_pageview: true,
    capture_pageleave: true,
    capture_performance: { web_vitals: true, web_vitals_attribution: false },
    autocapture: false,
    rageclick: false,
    disable_session_recording: true,
    disable_surveys: true,
    advanced_disable_flags: true,
    disable_external_dependency_loading: true,
    disable_capture_url_hashes: true,
    mask_personal_data_properties: true,
    custom_personal_data_properties: Array.from(new URLSearchParams(location.search).keys()),
    save_campaign_params: false,
    save_referrer: false,
    on_request_error: () => {},
    before_send(event) {
      if (event) {
        Object.assign(event.properties, { initial_language, viewport, $current_url: location.origin + location.pathname });
      }
      return event;
    },
  });
  const unsubscribe = subscribeEvents((event, properties) => {
    try {
      posthog.capture(event, properties);
    } catch {
      // A failed capture must never interrupt a store update.
    }
  });
  import.meta.hot?.dispose(unsubscribe);
}
