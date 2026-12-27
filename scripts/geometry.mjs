// Runs inside the development viewer so the checks use the meshes and poses drawn by Three.js.
import { Group, Matrix4, Raycaster, Sphere, Vector3 } from "three";
import { Octree } from "three/addons/math/Octree.js";
import { shipOuterRadius } from "../src/dimensions.ts";
import { AFT_FLAP, FORWARD_FLAP, addHingeFairing } from "../src/scene/vehicle/flaps.ts";

function show(id, display) {
  const { viewer, store } = window.__archive;
  store.setState({ part: { id, placement: "isolated", display } });
  viewer.advance(2);
  return viewer.assemblies.get(id);
}

export function connections(id, display) {
  const { labels, root } = show(id, display);
  const tube = labels.find((label) => label.text === "Coolant Return").object.parent;
  const path = tube.geometry.parameters.path;
  const surfaces = [];
  root.traverseVisible((o) => {
    if (o.isMesh && o !== tube && o.material.opacity > 0) surfaces.push(o);
  });
  // Trace the final 4 cm of each connection. A removed casing cannot complete the joint.
  return [0, 1].map((t) => {
    const end = tube.localToWorld(path.getPointAt(t));
    const direction = path.getTangentAt(t).transformDirection(tube.matrixWorld).multiplyScalar(t ? 1 : -1);
    const start = end.clone().addScaledVector(direction, -0.04);
    return new Raycaster(start, direction, 0, 0.041).intersectObjects(surfaces, false).length > 0;
  });
}

export function cluster() {
  const { root, update, labels } = show("cluster", "closed");
  const { frame } = window.__archive.viewer.simulation;
  const transform = new Matrix4();
  const batches = [];
  root.traverseVisible((o) => {
    if (o.isInstancedMesh && o.parent.name.startsWith("TVC ")) batches.push(o);
  });
  const points = (part, at = new Vector3()) => batches.filter((o) => o.parent.name === part).flatMap((o) =>
    Array.from({ length: o.count }, (_, i) => {
      o.getMatrixAt(i, transform);
      return at.clone().applyMatrix4(transform).applyMatrix4(o.matrixWorld);
    }));
  const counts = batches.filter((o) => o.parent.name === "TVC rods").map((o) => o.count).sort((a, b) => a - b);
  const puck = labels.find((l) => l.text === "Thrust Puck").object.parent;
  const up = new Vector3(0, 1, 0);
  const gaps = [];
  for (const arm of batches.filter((o) => o.parent.name === "TVC arms")) {
    const vertices = arm.geometry.attributes.position;
    const top = new Vector3(0, -Infinity, 0);
    for (let i = 0; i < vertices.count; i++) {
      if (vertices.getY(i) > top.y) top.fromBufferAttribute(vertices, i);
    }
    for (let i = 0; i < arm.count; i++) {
      arm.getMatrixAt(i, transform);
      const start = top.clone().applyMatrix4(transform).applyMatrix4(arm.matrixWorld).addScaledVector(up, -0.001);
      const [hit] = new Raycaster(start, up, 0, 0.15).intersectObject(puck);
      gaps.push(hit ? Math.abs(hit.distance - 0.001) : Infinity);
    }
  }
  const gap = gaps.length === 26 ? Math.max(...gaps) : Infinity;
  const bases = points("TVC bodies");
  const tips = points("TVC rods");
  const aligned = [-8, 8].every((angle) => {
    update({ ...frame, gimbalZ: angle * Math.PI / 180 });
    root.updateMatrixWorld(true);
    const sockets = points("TVC bodies");
    const axes = points("TVC bodies", new Vector3(0, -1, 0));
    return points("TVC rods").every((tip, i) => {
      const direction = axes[i].sub(sockets[i]).normalize();
      return sockets[i].distanceTo(bases[i]) < 1e-5 && tip.distanceTo(tips[i]) > 0.05 &&
        direction.dot(tip.sub(sockets[i]).normalize()) > 0.99999;
    });
  });
  return { counts, gap, aligned };
}

export function clearance() {
  const { viewer } = window.__archive;
  const { vehicle, simulation, materials } = viewer;
  const outside = new Group();
  for (const spec of [AFT_FLAP, FORWARD_FLAP]) {
    for (const side of [-1, 1]) addHingeFairing({ m: materials, outside }, spec, side, 0, Infinity);
  }
  const fairings = new Octree().fromGraphNode(outside);
  const probe = new Sphere(new Vector3(), 0.001);
  const plates = [];
  vehicle.root.traverse((node) => {
    if (node.isMesh && node.material === materials.flapTps) plates.push(node.parent);
  });
  let margin = Infinity;
  for (let angle = 0; angle <= 90; angle++) {
    vehicle.update({ ...simulation.frame, flaps: angle * Math.PI / 180 });
    vehicle.root.updateMatrixWorld(true);
    for (const plate of plates) {
      for (const mesh of plate.children) {
        const vertices = mesh.geometry.attributes.position;
        for (let i = 0; i < vertices.count; i++) {
          const point = probe.center.fromBufferAttribute(vertices, i).applyMatrix4(mesh.matrixWorld);
          margin = Math.min(margin, Math.hypot(point.x, point.z) - shipOuterRadius(point.y));
          if (fairings.sphereIntersect(probe)) return { count: plates.length, margin, contact: angle };
        }
      }
    }
  }
  return { count: plates.length, margin, contact: null };
}
