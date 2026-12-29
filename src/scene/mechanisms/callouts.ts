import { Group, Vector3, type Object3D } from "three";
import type { LabelText } from "../../i18n";
import type { LabelAnchor } from "../../types";

export type Point = readonly [number, number, number];

interface Anchors {
  /** Point used once exploded, when other parts would cover the first one. `null` hides the label. */
  exploded?: Point | null;
  /** Point used while nothing is opened. `null` hides the label, because its subject is out of sight. */
  closed?: Point | null;
}

/** Labels that keep pointing at something visible as the model is cut or exploded. */
export class Callouts {
  readonly labels: LabelAnchor[] = [];
  private readonly entries: { marker: Group; local: Vector3; from: Vector3; exploded: Vector3 | null; closed: Vector3 | null }[] = [];

  add(text: LabelText, object: Object3D, from: Point, { exploded = from, closed = from }: Anchors = {}): this {
    const marker = new Group();
    object.add(marker);
    const local = new Vector3(...from);
    this.labels.push({ text, object: marker, local });
    this.entries.push({
      marker,
      local,
      from: new Vector3(...from),
      exploded: exploded && new Vector3(...exploded),
      closed: closed && new Vector3(...closed),
    });
    return this;
  }

  update(cut: number, explode: number): void {
    const open = cut > 0.4 || explode > 0.4;
    for (const { marker, local, from, exploded, closed } of this.entries) {
      marker.visible = explode > 0.4 ? exploded !== null : open || closed !== null;
      local.lerpVectors(!open && closed ? closed : from, exploded ?? from, explode);
    }
  }
}
