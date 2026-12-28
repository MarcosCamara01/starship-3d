import { useEffect, useState, type CSSProperties } from "react";
import { LANGUAGES, LOCALES, type Locale } from "../i18n";
import { PARTS } from "../partsCatalog";
import { useArchive } from "../store";
import { IconButton } from "./controls";
import { resolveView } from "../viewSpec";
import { enginesInView, useOccluder, usePhone, useText } from "./hooks";
import { Icon } from "./icons";
import { Readouts } from "./telemetry";

const TITLE = ["Starship", "Block 2"];

/**
 * The title set letter by letter: each letter rises out of its line mask 35ms after the one
 * before, and the signal dot lands last. The lines join into one on a wide window.
 */
function SplitTitle() {
  let index = 0;
  return (
    <h1 aria-label={TITLE.join(" ")}>
      {TITLE.map((line, lineIndex) => (
        <span key={line} className="split-line" aria-hidden="true">
          {[...line].map((char, charIndex) => (
            <span key={charIndex} className="split-char" style={{ "--i": index++ } as CSSProperties}>
              {char === " " ? "\u00a0" : char}
            </span>
          ))}
          {lineIndex === TITLE.length - 1 && (
            <span className="split-dot" style={{ "--i": index } as CSSProperties}>
              .
            </span>
          )}
        </span>
      ))}
    </h1>
  );
}

/** A native select, laid invisibly over the current code: phones bring their own picker. */
function LanguageSelect() {
  const { ui } = useText();
  const locale = useArchive((s) => s.locale);
  const setLocale = useArchive((s) => s.setLocale);
  return (
    <span className="icon-button language">
      <span aria-hidden="true">{locale.toUpperCase()}</span>
      <span className="tip tip-below" aria-hidden="true">
        {ui.language}
      </span>
      <select
        aria-label={ui.language}
        value={locale}
        onFocus={(e) => (e.currentTarget.dataset.focusedBy = document.documentElement.dataset.input)}
        onChange={(e) => {
          setLocale(e.currentTarget.value as Locale);
          // The select takes letter keys while focused. After a pointer choice they belong to the shortcuts again.
          if (document.documentElement.dataset.input === "pointer") e.currentTarget.blur();
        }}
      >
        {LOCALES.map((id) => (
          <option key={id} value={id} lang={id}>
            {LANGUAGES[id].name}
          </option>
        ))}
      </select>
    </span>
  );
}

function FullscreenButton() {
  const { ui } = useText();
  const [active, setActive] = useState(Boolean(document.fullscreenElement));
  useEffect(() => {
    const sync = () => setActive(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  // iPhone Safari has no element fullscreen.
  if (!document.fullscreenEnabled) return null;
  return (
    <IconButton
      label={active ? ui.exitFullscreen : ui.fullscreen}
      icon={active ? "contract" : "expand"}
      tip="below"
      onClick={() => void (active ? document.exitFullscreen() : document.documentElement.requestFullscreen())}
    />
  );
}

export function Header() {
  const { ui } = useText();
  const part = useArchive((s) => s.part);
  const audio = useArchive((s) => s.audio);
  const setOverlay = useArchive((s) => s.setOverlay);
  const burning = useArchive((s) => s.bench.firing && enginesInView(s, { ship: resolveView(s).pose.shipPlume, centerOnly: false }).count > 0);
  const phone = usePhone();
  // Engine plates show the same values in the sheet, and on a phone the sheet needs the room.
  const showStrip = burning && !(part && (phone || PARTS[part.id].propellantPath));

  const bar = useOccluder(phone ? "top" : undefined);
  const masthead = useOccluder(phone ? undefined : "top");
  const strip = useOccluder(!phone && showStrip ? "top" : undefined);
  const tools = useOccluder(phone ? undefined : "top");

  return (
    <header className={`header${part ? " has-part" : ""}${showStrip ? " is-firing" : ""}`} {...bar}>
      <div className="card masthead" {...masthead}>
        <a className="home" href="https://www.marcoscamara.com" aria-label={ui.backToSite}>
          <Icon name="back" />
          <b>MPC</b>
        </a>
        <div className="masthead-main">
          <div className="masthead-title">
            <SplitTitle />
            <IconButton label={ui.about} icon="info" tip="right" className="info-button" onClick={() => setOverlay("info")} />
          </div>
          <p>Ship + Super Heavy · 123 m</p>
        </div>
      </div>

      <div className={`card strip${showStrip ? " is-shown" : ""}`} aria-hidden={!showStrip} {...strip}>
        <Readouts live={showStrip} />
      </div>

      <div className="card tools" {...tools}>
        <IconButton label={ui.partsIndex} shortcut="I" icon="index" tip="below" onClick={() => setOverlay("index")} />
        <IconButton
          label={ui.audio}
          icon={audio ? "soundOn" : "soundOff"}
          tip="below"
          pressed={audio}
          onClick={() => useArchive.setState({ audio: !audio })}
        />
        <IconButton label={ui.help} shortcut="?" icon="help" tip="below" onClick={() => setOverlay("help")} />
        <LanguageSelect />
        <FullscreenButton />
      </div>
    </header>
  );
}
