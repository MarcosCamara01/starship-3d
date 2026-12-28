import type { ReactNode } from "react";
import type { PartId } from "../types";

/** Square caps and miter joins at stroke 2, so the glyphs read as cut, not drawn. */
const SPEAKER = "M3.5 8h3L10 4.5v11L6.5 12h-3z";
const UI = {
  index: <path d="M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z" fill="currentColor" stroke="none" />,
  soundOn: (
    <>
      <path d={SPEAKER} fill="currentColor" stroke="none" />
      <path d="M12.75 7.5a3.5 3.5 0 0 1 0 5M15 5.25a6.7 6.7 0 0 1 0 9.5" />
    </>
  ),
  soundOff: (
    <>
      <path d={SPEAKER} fill="currentColor" stroke="none" />
      <path d="m13 8 4 4M17 8l-4 4" />
    </>
  ),
  help: <path d="M7 7.25a3 3 0 1 1 3 3V12.5M10 15.5v.01" />,
  expand: <path d="M3.5 7.5v-4h4M12.5 3.5h4v4M16.5 12.5v4h-4M7.5 16.5h-4v-4" />,
  contract: <path d="M7.5 3.5v4h-4M16.5 7.5h-4v-4M12.5 16.5v-4h4M3.5 12.5h4v4" />,
  info: (
    <>
      <path d="M10 9.5V14M10 6.25v.01" />
      <circle cx="10" cy="10" r="7" />
    </>
  ),
  plus: <path d="M10 4.5v11M4.5 10h11" />,
  minus: <path d="M4.5 10h11" />,
  frame: <path d="M3.5 7V3.5H7M13 3.5h3.5V7M16.5 13v3.5H13M7 16.5H3.5V13M8.5 8.5h3v3h-3z" />,
  rotateLeft: <path d="M4 3.5v4h4M4.4 7.5A6.25 6.25 0 1 1 3.9 11.5" />,
  rotateRight: <path d="M16 3.5v4h-4M15.6 7.5a6.25 6.25 0 1 0 .5 4" />,
  light: <path d="M10 2.5a4.5 4.5 0 0 0-2.5 8.25V13h5v-2.25A4.5 4.5 0 0 0 10 2.5zM8 16h4" />,
  label: <path d="M3.5 5h8l5 5-5 5h-8zM7 10h.01" />,
  close: <path d="m5 5 10 10M15 5 5 15" />,
  previous: <path d="m12 4.5-5.5 5.5 5.5 5.5" />,
  next: <path d="m8 4.5 5.5 5.5L8 15.5" />,
  back: <path d="M17 10H4M9 5l-5 5 5 5" />,
  search: (
    <>
      <circle cx="9" cy="9" r="5.25" />
      <path d="m13 13 3.5 3.5" />
    </>
  ),
  play: <path d="M6 4.2v11.6L15.6 10z" fill="currentColor" stroke="none" />,
  stop: <path d="M5 5h10v10H5z" fill="currentColor" stroke="none" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof UI;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
      {UI[name]}
    </svg>
  );
}

export function GitHubMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

const TALL_TANK = "M9 8c0-2.6 3-4.5 7-4.5S23 5.4 23 8v16c0 2.6-3 4.5-7 4.5S9 26.6 9 24z";
const GLYPHS: Record<PartId, ReactNode> = {
  nose: (
    <>
      <path d="M8 28V18.5C8 11.5 11.5 6.5 16 3.5c4.5 3 8 8 8 15V28zM8 23h16" />
      <circle cx="16" cy="11.5" r="2.5" />
      <circle cx="16" cy="18" r="2.5" />
    </>
  ),
  payloadBay: <path d="M7.5 5h17v22h-17zM7.5 9h17M7.5 23h17M12 13.5h8v4h-8z" />,
  pez: <path d="M8 4v24M24 4v24M10.5 8h11M10.5 12h11M10.5 16h11M10.5 20h11M10.5 24h17M25.5 22l2.5 2-2.5 2" />,
  fwdFlaps: <path d="M12 28V14c0-4.5 1.5-8 4-10.5 2.5 2.5 4 6 4 10.5v14M12 13l-6.5 5v5.5L12 21.5M20 13l6.5 5v5.5L20 21.5" />,
  aftFlaps: <path d="M12 4v24M20 4v24M12 11.5l-8 8V28h8M20 11.5l8 8V28h-8" />,
  flapDrive: (
    <>
      <circle cx="11" cy="20" r="7" />
      <circle cx="11" cy="20" r="2.25" />
      <circle cx="22" cy="12" r="4" />
      <path d="M22 8V4M26 12h2.5" />
    </>
  ),
  tps: <path d="M16 3.5 26.5 9.5v9L16 24.5 5.5 18.5v-9zM5.5 22.5 16 28.5l10.5-6M16 9.5l5.25 3v4L16 19.5l-5.25-3v-4z" />,
  shipCh4: <path d="M7.5 10c0-3 3.5-5 8.5-5s8.5 2 8.5 5v12c0 3-3.5 5-8.5 5s-8.5-2-8.5-5zM7.5 15h17M16 15v12" />,
  shipCommonDome: <path d="M7 4v24M25 4v24M7 20.5c0-5.5 3.7-9 9-9s9 3.5 9 9M7 7.5h18M7 25h18" />,
  shipLox: <path d="M7.5 10c0-3 3.5-5 8.5-5s8.5 2 8.5 5v12c0 3-3.5 5-8.5 5s-8.5-2-8.5-5zM7.5 11.5H12M20 11.5h4.5M7.5 16H12M20 16h4.5M7.5 20.5H12M20 20.5h4.5" />,
  shipEngineBay: (
    <>
      <circle cx="16" cy="16" r="12.5" />
      <circle cx="16" cy="8.5" r="3.5" />
      <circle cx="9.5" cy="19.75" r="3.5" />
      <circle cx="22.5" cy="19.75" r="3.5" />
      <circle cx="16" cy="21" r="1.5" />
      <circle cx="12.25" cy="14.25" r="1.5" />
      <circle cx="19.75" cy="14.25" r="1.5" />
    </>
  ),
  rvac: <path d="M13 3.5h6v5l-1.5 2.5c5 3 8.5 9 9 17h-21c.5-8 4-14 9-17L13 8.5zM8 20h16" />,
  hotStage: <path d="M5 8.5h22M5 23.5h22M7 8.5l4.5 15 4.5-15 4.5 15 4.5-15M5 6v5M27 6v5M5 21v5M27 21v5" />,
  gridFin: <path d="M6.5 4.5h19V22L22 26.5H10L6.5 22zM6.5 11 13 4.5M6.5 18 20 4.5M8.5 23 25.5 6M12 26.5 25.5 13M19 26.5l6.5-6.5M19 4.5l6.5 6.5M12 4.5 25.5 18M6.5 6 24 23.5M6.5 13 20 26.5M6.5 20l6.5 6.5" />,
  catchPins: <path d="M10 4v24M22 4v24M10 15H4.5v4H10M22 15h5.5v4H22M10 8h12M10 24h12M2.5 21.5h6M23.5 21.5h6" />,
  boosterCh4: <path d={`${TALL_TANK}M9 13.5h14M16 13.5v15`} />,
  boosterLox: <path d={`${TALL_TANK}M14.25 3.7v24.6M17.75 3.7v24.6M9 11.5h2.5M20.5 11.5H23M9 17h2.5M20.5 17H23M9 22.5h2.5M20.5 22.5H23`} />,
  cluster: (
    <>
      <circle cx="16" cy="16" r="12.75" />
      <circle cx="16" cy="16" r="9.75" strokeWidth="3" strokeDasharray="0.01 5.095" strokeLinecap="round" />
      <circle cx="16" cy="16" r="5.75" strokeWidth="3" strokeDasharray="0.01 4.506" strokeLinecap="round" />
      <circle cx="16" cy="16" r="1.9" strokeWidth="2.6" strokeDasharray="0.01 3.969" strokeLinecap="round" />
    </>
  ),
  raptor3: <path d="M11 3.5h7V13h-7zM18 5.5h4.5V14H18M12 13l1 3.5c-3 2.5-5 6.5-5.5 12h14c-.5-5.5-2.5-9.5-5.5-12l1-3.5M9.5 22h10" />,
  turbopump: <path d="M3.5 16h25M8 11v10M12.5 8v16l4-4v-8zM21 7v18M24.5 7v18M21 7h3.5M21 25h3.5" />,
  preburners: <path d="M5 13c0-3.5 2-5.5 4.75-5.5S14.5 9.5 14.5 13v7H5zM17.5 13c0-3.5 2-5.5 4.75-5.5S27 9.5 27 13v7h-9.5zM9.75 7.5V4M22.25 7.5V4M9.75 20v4.5H16V28M22.25 20v4.5H16" />,
  chamber: <path d="M9 6h14M10 6v9c0 3 3.5 3.5 3.5 6.5 0 2-2 3.5-4 6.5M22 6v9c0 3-3.5 3.5-3.5 6.5 0 2 2 3.5 4 6.5M13 6v3M16 6v3M19 6v3" />,
  nozzle: <path d="M13 4h6c0 9 6 13 7.5 24h-21C7 17 13 13 13 4zM16 4v24M14.5 11c-1 6-3.5 9-4 17M17.5 11c1 6 3.5 9 4 17" />,
  tvc: <path d="M8 4h16M16 4v3M13.5 7h5v5h-5zM14.5 12l-6 16h15l-6-16M8 4.5l3 14M24 4.5l-3 14" />,
};

export function PartGlyph({ id }: { id: PartId }) {
  return (
    <svg className="glyph" viewBox="0 0 32 32" aria-hidden="true">
      {GLYPHS[id]}
    </svg>
  );
}
