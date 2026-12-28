import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { messagesFor, type Messages } from "../i18n";
import { CATEGORIES, partNumber, PARTS, type Category } from "../partsCatalog";
import { useArchive, type Overlay } from "../store";
import { PART_IDS, type PartId } from "../types";
import { IconButton } from "./controls";
import { useText } from "./hooks";
import { GitHubMark, Icon, PartGlyph } from "./icons";

/** Native modal: the browser traps focus, closes on Escape and returns focus to the opener. */
function Dialog({ name, title, children }: { name: Overlay; title: string; children: ReactNode }) {
  const { ui } = useText();
  const open = useArchive((s) => s.overlay === name);
  const setOverlay = useArchive((s) => s.setOverlay);
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = `${name}-title`;

  useEffect(() => {
    const el = dialog.current;
    if (!el || el.open === open) return;
    if (!open) return el.close();
    el.showModal();
    // On touch, focusing the search field would raise the keyboard over the list.
    const search = matchMedia("(pointer: fine)").matches ? el.querySelector<HTMLElement>("input[type=search]") : null;
    (search ?? el.querySelector<HTMLElement>("h2"))?.focus();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className={`dialog dialog-${name}`}
      aria-labelledby={heading}
      onClose={() => {
        if (useArchive.getState().overlay === name) setOverlay(null);
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) setOverlay(null);
      }}
    >
      <div className="dialog-box">
        <div className="dialog-head">
          <h2 id={heading} tabIndex={-1}>
            {title}
          </h2>
          <IconButton label={ui.close} icon="close" onClick={() => setOverlay(null)} />
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** Drops accents, case and curly apostrophes. Upper case, because it also turns ß into SS. */
const fold = (text: string) => text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/’/g, "'").toUpperCase();

/** English titles match in every language, because they are the names used elsewhere. */
function searchParts(query: string, category: Category | null, { ui, parts }: Messages): PartId[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const english = messagesFor("en").parts;
  return PART_IDS.filter((id) => {
    const own = PARTS[id].category;
    if (category && own !== category) return false;
    const { title, summary } = parts[id];
    const text = fold(`${partNumber(id)} ${title} ${ui.categories[own]} ${summary} ${english[id].title}`);
    return words.every((word) => text.includes(word));
  });
}

function PartsIndex() {
  const text = useText();
  const { ui, parts } = text;
  const open = useArchive((s) => s.overlay === "index");
  const openPart = useArchive((s) => s.openPart);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setQuery("");
      setCategory(null);
    }
  }
  const found = useMemo(() => searchParts(query, category, text), [query, category, text]);

  return (
    <Dialog name="index" title={ui.partsIndex}>
      <div className="index-filters">
        <form
          role="search"
          className="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (query && found[0]) openPart(found[0]);
          }}
        >
          <Icon name="search" />
          <input
            type="search"
            placeholder={ui.searchParts}
            aria-label={ui.searchParts}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            enterKeyHint="go"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
          />
        </form>
        <div className="chips" role="group" aria-label={ui.groups.category}>
          {[null, ...CATEGORIES].map((c) => (
            <button key={c ?? "all"} type="button" className="chip" aria-pressed={c === category} onClick={() => setCategory(c)}>
              {c ? ui.categories[c] : ui.allCategories}
            </button>
          ))}
        </div>
      </div>
      <p className="index-count mono" role="status">
        {ui.plateCount(found.length, PART_IDS.length)}
      </p>
      {found.length > 0 ? (
        <ul className="plates">
          {found.map((id) => (
            <li key={id}>
              <button type="button" className="plate" onClick={() => openPart(id)}>
                <span className="mono">{partNumber(id)}</span>
                <PartGlyph id={id} />
                <strong>{parts[id].title}</strong>
                <span className="eyebrow">{ui.categories[PARTS[id].category]}</span>
                <span className="plate-summary">{parts[id].summary}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="index-empty">
          <p>{ui.noMatch(query, category && ui.categories[category])}</p>
          <button
            type="button"
            className="quiet"
            onClick={() => {
              setQuery("");
              setCategory(null);
            }}
          >
            <span>{ui.clearSearch}</span>
          </button>
        </div>
      )}
    </Dialog>
  );
}

/** The gesture list, shown both in Help and under the introduction in About. */
function Gestures() {
  const { ui } = useText();
  return (
    <section>
      <h3 className="heading">{ui.gestures}</h3>
      <dl className="specs">
        {Object.values(ui.gestureRows).map(([action, gesture]) => (
          <div key={action}>
            <dt>{action}</dt>
            <dd>{gesture}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Help() {
  const { ui } = useText();
  const shortcuts = [
    [ui.switchView, ["1", "2", "3", "4", "5"]],
    [ui.fireOrCutOff, ["F"]],
    [ui.hotspots, ["H"]],
    [ui.labels, ["L"]],
    [ui.partsIndex, ["I"]],
    [ui.frame, ["0"]],
    [ui.previousOrNextPart, ["←", "→"]],
    [ui.help, ["?"]],
    [ui.close, ["Esc"]],
  ] as const;
  return (
    <Dialog name="help" title={ui.help}>
      <div className="help">
        <Gestures />
        <section className="help-keys">
          <h3 className="heading">{ui.keyboard}</h3>
          <dl className="specs">
            {shortcuts.map(([action, keys]) => (
              <div key={action}>
                <dt>{action}</dt>
                <dd>
                  {keys.map((key) => (
                    <kbd key={key}>{key}</kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Dialog>
  );
}

function Info() {
  const { ui } = useText();
  return (
    <Dialog name="info" title={ui.about}>
      <div className="info">
        <p>{ui.aboutIntro(PART_IDS.length)}</p>
        <p>{ui.aboutSources}</p>
        <p>{ui.illustrative}</p>
        <Gestures />
        <div className="credit">
          <span className="eyebrow">{ui.aboutAuthor}</span>
          <strong>Marcos Cámara</strong>
          <p className="credit-links">
            <a href="https://www.marcoscamara.com" target="_blank" rel="noopener noreferrer">
              <span className="link">marcoscamara.com</span>
            </a>
            <a href="https://github.com/MarcosCamara01" target="_blank" rel="noopener noreferrer">
              <GitHubMark />
              <span className="link">MarcosCamara01</span>
            </a>
          </p>
        </div>
        <p className="info-legal">{ui.aboutLegal}</p>
      </div>
    </Dialog>
  );
}

export function Overlays() {
  return (
    <>
      <PartsIndex />
      <Help />
      <Info />
    </>
  );
}
