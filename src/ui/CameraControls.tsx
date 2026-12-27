import { useArchive } from "../store";
import { IconButton } from "./controls";
import { useOccluder, usePhone, useText, useViewer } from "./hooks";

const ZOOM_STEP = 0.72;

export function CameraControls() {
  const viewer = useViewer();
  const { ui } = useText();
  const phone = usePhone();
  const partOpen = useArchive((s) => s.part !== null);
  const wideSubject = useArchive((s) => s.part !== null || s.tab === "mechanics");
  const inside = useArchive((s) => s.tab === "interior" && !s.part);
  const interiorLight = useArchive((s) => s.interiorLight);
  const labels = useArchive((s) => s.labels);
  const tip = phone ? undefined : "right";
  // The tall vehicle never reaches the side edges. Assemblies can fill the width.
  const occluder = useOccluder(wideSubject ? (phone ? "right" : "left") : undefined);

  return (
    <div className="camera" role="group" aria-label={ui.groups.camera} {...occluder}>
      <div className="card camera-card">
        <IconButton label={ui.zoomIn} icon="plus" tip={tip} onClick={() => viewer.zoom(ZOOM_STEP)} />
        <IconButton label={ui.zoomOut} icon="minus" tip={tip} onClick={() => viewer.zoom(1 / ZOOM_STEP)} />
        <IconButton label={ui.frame} shortcut="0" icon="frame" tip={tip} onClick={() => viewer.frame()} />
        <IconButton label={ui.rotateLeft} icon="rotateLeft" tip={tip} className="camera-rotate" onClick={() => viewer.rotate(-30)} />
        <IconButton label={ui.rotateRight} icon="rotateRight" tip={tip} className="camera-rotate" onClick={() => viewer.rotate(30)} />
      </div>
      {inside && (
        <div className="card camera-card">
          <IconButton
            label={ui.interiorLight}
            icon="light"
            tip={tip}
            pressed={interiorLight}
            onClick={() => useArchive.setState({ interiorLight: !interiorLight })}
          />
        </div>
      )}
      {partOpen && (
        <div className="card camera-card">
          <IconButton
            label={ui.labels}
            shortcut="L"
            icon="label"
            tip={tip}
            pressed={labels}
            onClick={() => useArchive.setState({ labels: !labels })}
          />
        </div>
      )}
    </div>
  );
}
