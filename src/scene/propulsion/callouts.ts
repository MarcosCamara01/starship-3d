import { Group, Vector3, type Object3D } from "three";
import type { LabelText } from "../../i18n";
import type { LabelAnchor } from "../../types";

type When = "always" | "closed" | "open";

/** Labels that only appear while their subject can be seen: casings when closed, internals when opened. */
export class Callouts {
  readonly labels: LabelAnchor[] = [];
  private readonly gated: { marker: Group; when: When }[] = [];

  add(text: LabelText, object: Object3D, local: Vector3 | readonly [number, number, number], when: When = "always"): this {
    const marker = new Group();
    object.add(marker);
    this.gated.push({ marker, when });
    this.labels.push({ text, object: marker, local: local instanceof Vector3 ? local : new Vector3(...local) });
    return this;
  }

  update(cut: number, explode: number): void {
    const open = cut > 0.4 || explode > 0.4;
    for (const { marker, when } of this.gated) marker.visible = when === "always" || (when === "open") === open;
  }
}
