import type * as THREE from 'three';
import { ROYAL_LIBRARY_BLUEPRINT } from '@core/contracts/library-room';
import { EYE_HEIGHT_M, type HallDoorPlacement } from '../mansion-layout';
import type { MansionSingleRoomHandle } from '../mansion-rooms-builder';
import type { ThreeNamespace } from '../../loader';
import type { MansionInteriorMaterialBundle } from '../../materials/mansion-interior-materials';
import type { PbrMaterialLibrary } from '../../materials/PbrMaterialLibrary';
import { buildPhotorealisticRoomShell } from './royal-room-shell-builder';

/**
 * Builds `ROOM_1` ("شاہی کتب خانہ" / Royal Library) using `ROYAL_LIBRARY_BLUEPRINT`
 * and `RoyalRoomShellBuilder`:
 * - Warm mahogany-walnut and Venetian pearl-ivory architectural alcoves (`6` multi-tier bays)
 *   ready to populate 3D interactive books and Urdu/English novels in Phase 30.
 * - Grand central walnut reading table with leather blotter, emerald-shaded banker lamps,
 *   reading chairs, and featured novel lectern anchor.
 * - Pre-registered `TapToWalkNavigator` interior waypoints & grounded contact shadows
 *   with zero extra shader permutations.
 */
export function buildRoyalLibraryRoom(
  three: ThreeNamespace,
  materials: MansionInteriorMaterialBundle,
  pbrLib: PbrMaterialLibrary,
  door: HallDoorPlacement,
  floorOffsetY = 0,
  options?: { readonly shadowMapSize?: number; readonly maxAnisotropy?: number }
): MansionSingleRoomHandle {
  void pbrLib;
  const shell = buildPhotorealisticRoomShell(three, materials, door, {
    floorOffsetY,
    shadowMapSize: options?.shadowMapSize,
    useMarbleFloor: false,
  });

  const {
    suiteOriginMat,
    walnutParts,
    wainscotParts,
    goldTrimParts,
    carraraParts,
    rugParts,
    leatherParts,
    velvetEmeraldParts,
    velvetSapphireParts,
    velvetRoseParts,
    brassParts,
    coveParts,
    obstacleParts,
    wallTapHitMeshes,
    wallTapTargets,
    tapBoxGeo,
    wallTapHitMat,
    composeMat,
    pushShadow,
    pushPlanter,
  } = shell;

  // Library Persian Runner & Central Carpet Island
  rugParts.push({
    geometry: new three.BoxGeometry(9.2, 0.02, 10.6),
    matrix: suiteOriginMat.clone().multiply(composeMat(0, 0.01, shell.midZ)),
  });
  pushShadow(0, 0.006, shell.midZ, 9.45, 10.85, 0, 1, 0.22);

  // 1. 6 Mahogany-and-Gold Wall Bookshelf Alcove Bays (`bay-west-*`, `bay-north-*`, `bay-east-*`)
  for (const bay of ROYAL_LIBRARY_BLUEPRINT.alcoveBays) {
    const [bx, by, bz] = bay.localCenter;
    const bayMat = suiteOriginMat
      .clone()
      .multiply(composeMat(bx, by, bz, bay.rotYRad));

    // Recessed mahogany backing panel + marble plinth + carved cornice cap
    wainscotParts.push({
      geometry: new three.BoxGeometry(bay.width, bay.height, 0.06),
      matrix: bayMat.clone().multiply(composeMat(0, bay.height * 0.5, -bay.depth * 0.42)),
    });
    carraraParts.push({
      geometry: new three.BoxGeometry(bay.width + 0.14, 0.16, bay.depth + 0.06),
      matrix: bayMat.clone().multiply(composeMat(0, 0.08, 0)),
    });
    walnutParts.push(
      // Left & right carved vertical pilasters
      {
        geometry: new three.BoxGeometry(0.14, bay.height, bay.depth),
        matrix: bayMat.clone().multiply(composeMat(-bay.width * 0.5 + 0.07, bay.height * 0.5, 0)),
      },
      {
        geometry: new three.BoxGeometry(0.14, bay.height, bay.depth),
        matrix: bayMat.clone().multiply(composeMat(bay.width * 0.5 - 0.07, bay.height * 0.5, 0)),
      },
      // Crown header cornice
      {
        geometry: new three.BoxGeometry(bay.width + 0.18, 0.18, bay.depth + 0.1),
        matrix: bayMat.clone().multiply(composeMat(0, bay.height + 0.04, 0.02)),
      }
    );
    goldTrimParts.push({
      geometry: new three.BoxGeometry(bay.width + 0.06, 0.045, 0.05),
      matrix: bayMat.clone().multiply(composeMat(0, bay.height - 0.08, bay.depth * 0.5 + 0.02)),
    });

    // 5 multi-tier walnut shelf ledges ready to house 3D books/novels
    for (const shY of bay.shelfHeights) {
      walnutParts.push({
        geometry: new three.BoxGeometry(bay.width - 0.24, 0.048, bay.depth - 0.04),
        matrix: bayMat.clone().multiply(composeMat(0, shY, 0.01)),
      });
      goldTrimParts.push({
        geometry: new three.BoxGeometry(bay.width - 0.24, 0.018, 0.02),
        matrix: bayMat.clone().multiply(composeMat(0, shY, bay.depth * 0.48)),
      });
    }

    pushShadow(bx, 0.012, bz, bay.width + 0.35, bay.depth + 0.35, bay.rotYRad, 1, 0.38);
    obstacleParts.push({
      geometry: new three.BoxGeometry(bay.width + 0.2, bay.height, bay.depth + 0.28),
      matrix: bayMat.clone().multiply(composeMat(0, bay.height * 0.5, 0.04)),
    });
  }

  // 2. Grand Central Mahogany Reading Desk + Emerald Banker Lamps + Sapphire Reading Chairs
  const desk = ROYAL_LIBRARY_BLUEPRINT.readingTable;
  const [tx, ty, tz] = desk.localCenter;
  const deskMat = suiteOriginMat.clone().multiply(composeMat(tx, ty, tz));
  walnutParts.push(
    {
      geometry: new three.BoxGeometry(desk.width, 0.085, desk.depth),
      matrix: deskMat.clone().multiply(composeMat(0, desk.height - 0.04, 0)),
    },
    {
      geometry: new three.BoxGeometry(0.62, desk.height - 0.08, desk.depth - 0.14),
      matrix: deskMat.clone().multiply(composeMat(-desk.width * 0.34, (desk.height - 0.08) * 0.5, 0)),
    },
    {
      geometry: new three.BoxGeometry(0.62, desk.height - 0.08, desk.depth - 0.14),
      matrix: deskMat.clone().multiply(composeMat(desk.width * 0.34, (desk.height - 0.08) * 0.5, 0)),
    }
  );
  leatherParts.push({
    geometry: new three.BoxGeometry(desk.width * 0.46, 0.016, desk.depth * 0.62),
    matrix: deskMat.clone().multiply(composeMat(0, desk.height + 0.008, 0)),
  });
  brassParts.push(
    { geometry: new three.BoxGeometry(0.14, 0.025, 0.03), matrix: deskMat.clone().multiply(composeLocalWithOrigin(composeMat, -desk.width * 0.34, 0.52, desk.depth * 0.44)) },
    { geometry: new three.BoxGeometry(0.14, 0.025, 0.03), matrix: deskMat.clone().multiply(composeLocalWithOrigin(composeMat, desk.width * 0.34, 0.52, desk.depth * 0.44)) }
  );

  // Twin Antique-Brass Emerald Banker Reading Lamps
  for (const [lx, ly, lz] of desk.lampLocalOffsets) {
    brassParts.push(
      { geometry: new three.CylinderGeometry(0.09, 0.12, 0.04, 12), matrix: deskMat.clone().multiply(composeMat(lx, ly + 0.02, lz)) },
      { geometry: new three.CylinderGeometry(0.022, 0.026, 0.28, 8), matrix: deskMat.clone().multiply(composeMat(lx, ly + 0.16, lz)) }
    );
    velvetEmeraldParts.push({
      geometry: new three.CylinderGeometry(0.11, 0.17, 0.14, 12),
      matrix: deskMat.clone().multiply(composeMat(lx, ly + 0.31, lz)),
    });
    coveParts.push({
      geometry: new three.SphereGeometry(0.048, 8, 6),
      matrix: deskMat.clone().multiply(composeMat(lx, ly + 0.25, lz)),
    });
  }

  // Two Library Reading Armchairs flanking the table
  for (const chairZOff of [-0.95, 0.95] as const) {
    const cRot = chairZOff < 0 ? 0 : Math.PI;
    const chairMat = deskMat.clone().multiply(composeMat(0, 0, chairZOff, cRot));
    walnutParts.push({
      geometry: new three.BoxGeometry(0.68, 0.08, 0.62),
      matrix: chairMat.clone().multiply(composeMat(0, 0.44, 0)),
    });
    for (const cx of [-0.28, 0.28]) {
      for (const cz of [-0.24, 0.24]) {
        walnutParts.push({
          geometry: new three.BoxGeometry(0.06, 0.44, 0.06),
          matrix: chairMat.clone().multiply(composeMat(cx, 0.22, cz)),
        });
      }
    }
    velvetSapphireParts.push(
      { geometry: new three.BoxGeometry(0.64, 0.12, 0.58), matrix: chairMat.clone().multiply(composeMat(0, 0.52, 0)) },
      { geometry: new three.BoxGeometry(0.66, 0.62, 0.14), matrix: chairMat.clone().multiply(composeMat(0, 0.84, -0.24)) }
    );
    pushShadow(tx, 0.022, tz + chairZOff, 1.05, 1.05, 0, 1, 0.44);
  }
  pushShadow(tx, 0.022, tz, desk.width + 0.45, desk.depth + 0.45, 0, 1, 0.48);
  obstacleParts.push({
    geometry: new three.BoxGeometry(desk.width + 0.3, 1.25, desk.depth + 1.55),
    matrix: deskMat.clone().multiply(composeMat(0, 0.62, 0)),
  });

  // 3. Featured Manuscript / Novel Pedestal near North Bays (anchor for future interactive novel)
  const novelSlot = ROYAL_LIBRARY_BLUEPRINT.interactiveSlots.find(
    (s) => s.slotId === 'lib-novel-pedestal-north'
  );
  if (novelSlot) {
    const [nx, , nz] = novelSlot.localPos;
    const pedMat = suiteOriginMat.clone().multiply(composeMat(nx, 0, nz));
    carraraParts.push({
      geometry: new three.CylinderGeometry(0.32, 0.38, 0.12, 16),
      matrix: pedMat.clone().multiply(composeMat(0, 0.06, 0)),
    });
    walnutParts.push({
      geometry: new three.CylinderGeometry(0.18, 0.22, 0.88, 14),
      matrix: pedMat.clone().multiply(composeMat(0, 0.54, 0)),
    });
    brassParts.push({
      geometry: new three.BoxGeometry(0.68, 0.04, 0.48),
      matrix: pedMat.clone().multiply(composeMat(0, 0.99, 0, 0, 0.28)),
    });
    velvetRoseParts.push({
      geometry: new three.BoxGeometry(0.46, 0.05, 0.34),
      matrix: pedMat.clone().multiply(composeMat(0, 1.03, 0, 0, 0.28)),
    });
    pushShadow(nx, 0.015, nz, 1.05, 1.05, 0, 0, 0.44);
    obstacleParts.push({
      geometry: new three.CylinderGeometry(0.55, 0.55, 1.2, 8),
      matrix: pedMat.clone().multiply(composeMat(0, 0.6, 0)),
    });
  }

  // Hammered brass planters in North & South library corners
  pushPlanter(-5.4, -13.3);
  pushPlanter(5.4, -13.3);
  pushPlanter(-5.4, -1.55);
  pushPlanter(5.4, -1.55);

  // 4. Register Tap-to-Walk Interactive Library Anchors (`wallTapTargets` + `wallTapHitMeshes`)
  const vTmp = new three.Vector3();
  const sTmp = new three.Vector3();
  for (const slot of ROYAL_LIBRARY_BLUEPRINT.interactiveSlots) {
    vTmp.set(slot.localPos[0], slot.localPos[1], slot.localPos[2]).applyMatrix4(suiteOriginMat);
    sTmp
      .set(
        slot.localPos[0] + slot.standOffsetLocal[0],
        0,
        slot.localPos[2] + slot.standOffsetLocal[2]
      )
      .applyMatrix4(suiteOriginMat);

    const dx = vTmp.x - sTmp.x;
    const dz = vTmp.z - sTmp.z;
    const standDist = Math.max(0.5, Math.hypot(dx, dz));
    const lookYaw = Math.atan2(-dx, -dz);
    const lookPitch = Math.atan2(vTmp.y - (shell.worldRoomFloorY + EYE_HEIGHT_M), standDist);

    const hitMesh = new three.Mesh(tapBoxGeo, wallTapHitMat);
    hitMesh.visible = false;
    hitMesh.position.set(vTmp.x, vTmp.y, vTmp.z);
    hitMesh.rotation.y = door.rotY + slot.rotYRad;
    hitMesh.scale.set(
      slot.kind === 'bookshelf-bay' ? 2.8 : 1.6,
      slot.kind === 'bookshelf-bay' ? 2.8 : 1.2,
      1.1
    );
    const tapId = `room-${door.actId}-${slot.slotId}`;
    hitMesh.userData.tapTargetId = tapId;
    hitMesh.userData.librarySlotId = slot.slotId;
    hitMesh.updateMatrixWorld(true);
    wallTapHitMeshes.push(hitMesh);

    wallTapTargets.push({
      targetId: tapId,
      kind: 'frame',
      actId: door.actId,
      titleUrdu: slot.labelUrdu,
      floorY: shell.worldRoomFloorY,
      standPos: [sTmp.x, shell.worldRoomFloorY, sTmp.z],
      targetPos: [vTmp.x, vTmp.y, vTmp.z],
      lookYawRad: lookYaw,
      lookPitchRad: lookPitch,
      roomFloorY: shell.worldRoomFloorY,
    });
  }

  return shell.finalize();
}

function composeLocalWithOrigin(
  composeFn: (
    x: number,
    y: number,
    z: number,
    rotY?: number,
    rotX?: number,
    rotZ?: number,
    sx?: number,
    sy?: number,
    sz?: number
  ) => THREE.Matrix4,
  x: number,
  y: number,
  z: number
): THREE.Matrix4 {
  return composeFn(x, y, z);
}
