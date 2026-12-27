import type { Assembly, AssemblyId } from "../types";
import { createCluster } from "./assemblies/cluster";
import { createFlapDrive } from "./assemblies/flapDrive";
import { createGridFin } from "./assemblies/gridFin";
import { createHotStage } from "./assemblies/hotStage";
import { createPez } from "./assemblies/pez";
import { createRaptor3 } from "./assemblies/raptor3";
import { createRvac } from "./assemblies/rvac";
import { createTps } from "./assemblies/tps";
import { createTurbopump } from "./assemblies/turbopump";
import type { Materials } from "./materials";

/** Built on first use, then kept. */
export const ASSEMBLIES: Record<AssemblyId, (materials: Materials) => Assembly> = {
  raptor3: createRaptor3,
  rvac: createRvac,
  turbopump: createTurbopump,
  cluster: createCluster,
  flapDrive: createFlapDrive,
  gridFin: createGridFin,
  tps: createTps,
  hotStage: createHotStage,
  pez: createPez,
};
