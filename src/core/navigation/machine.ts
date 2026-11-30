import type { ActId, ChamberId } from '../contracts/chamber';
import type {
  HistorySnapshot,
  NavigationAction,
  NavigationState,
  NavigationTopologyPort,
  PalaceLevelDepth,
  PalaceLocation,
  TransitionReason,
} from '../contracts/navigation';

export const INITIAL_PALACE_LOCATION: PalaceLocation = Object.freeze({ level: 'gate' });

export function createInitialNavigationState(
  initialLocation: PalaceLocation = INITIAL_PALACE_LOCATION
): NavigationState {
  return {
    location: initialLocation,
    previousLocation: null,
    lastReason: 'entry',
    transitionCount: 0,
    updatedAt: 0,
  };
}

export function getLocationDepth(location: PalaceLocation): PalaceLevelDepth {
  switch (location.level) {
    case 'gate':
      return 0;
    case 'courtyard':
      return 1;
    case 'corridor':
      return 2;
    case 'chamber':
      return 3;
  }
}

export function getSpatialParent(location: PalaceLocation): PalaceLocation {
  switch (location.level) {
    case 'chamber':
      return { level: 'corridor', actId: location.actId };
    case 'corridor':
      return { level: 'courtyard' };
    case 'courtyard':
    case 'gate':
      return { level: 'gate' };
  }
}

export function locationsEqual(a: PalaceLocation, b: PalaceLocation): boolean {
  if (a.level !== b.level) return false;
  switch (a.level) {
    case 'gate':
    case 'courtyard':
      return true;
    case 'corridor':
      return b.level === 'corridor' && a.actId === b.actId;
    case 'chamber':
      return b.level === 'chamber' && a.actId === b.actId && a.chamberId === b.chamberId;
  }
}

export function formatLocationKey(location: PalaceLocation): string {
  switch (location.level) {
    case 'gate':
      return 'gate';
    case 'courtyard':
      return 'courtyard';
    case 'corridor':
      return `corridor:${location.actId}`;
    case 'chamber':
      return `chamber:${location.actId}/${location.chamberId}`;
  }
}

export function toHistorySnapshot(
  location: PalaceLocation,
  timestamp: number = Date.now()
): HistorySnapshot {
  return {
    version: 1,
    location,
    depth: getLocationDepth(location),
    timestamp,
  };
}

export function isValidPalaceLocation(value: unknown): value is PalaceLocation {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  switch (candidate.level) {
    case 'gate':
    case 'courtyard':
      return true;
    case 'corridor':
      return typeof candidate.actId === 'string' && candidate.actId.length > 0;
    case 'chamber':
      return (
        typeof candidate.actId === 'string' &&
        candidate.actId.length > 0 &&
        typeof candidate.chamberId === 'string' &&
        candidate.chamberId.length > 0
      );
    default:
      return false;
  }
}

export function isHistorySnapshot(value: unknown): value is HistorySnapshot {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.version === 1 &&
    typeof candidate.timestamp === 'number' &&
    isValidPalaceLocation(candidate.location)
  );
}

export function encodeLocationHash(location: PalaceLocation): string {
  switch (location.level) {
    case 'gate':
      return '#/gate';
    case 'courtyard':
      return '#/courtyard';
    case 'corridor':
      return `#/act/${encodeURIComponent(location.actId)}`;
    case 'chamber':
      return `#/act/${encodeURIComponent(location.actId)}/chamber/${encodeURIComponent(location.chamberId)}`;
  }
}

export function decodeLocationHash(
  rawHash: string,
  topology?: NavigationTopologyPort
): PalaceLocation | null {
  const cleaned = rawHash.trim().replace(/^#\/?/, '');
  if (!cleaned || cleaned === 'gate') {
    return { level: 'gate' };
  }
  if (cleaned === 'courtyard') {
    return { level: 'courtyard' };
  }

  const segments = cleaned.split('/').filter(Boolean);
  if (segments[0] === 'act' && segments[1]) {
    let actId: ActId;
    try {
      actId = decodeURIComponent(segments[1]);
    } catch {
      return null;
    }

    if (segments.length === 2) {
      if (topology && !topology.hasAct(actId)) return null;
      return { level: 'corridor', actId };
    }

    if (segments.length === 4 && segments[2] === 'chamber' && segments[3]) {
      let chamberId: ChamberId;
      try {
        chamberId = decodeURIComponent(segments[3]);
      } catch {
        return null;
      }
      if (topology) {
        if (!topology.hasAct(actId) || !topology.hasChamber(chamberId)) return null;
        if (topology.getChamberActId(chamberId) !== actId) return null;
      }
      return { level: 'chamber', actId, chamberId };
    }
  }

  return null;
}

export function validateLocationWithTopology(
  location: PalaceLocation,
  topology?: NavigationTopologyPort
): PalaceLocation | null {
  if (!isValidPalaceLocation(location)) return null;
  if (!topology) return location;

  switch (location.level) {
    case 'gate':
    case 'courtyard':
      return location;
    case 'corridor':
      return topology.hasAct(location.actId) ? location : null;
    case 'chamber': {
      if (!topology.hasChamber(location.chamberId)) return null;
      const owningActId = topology.getChamberActId(location.chamberId);
      if (!owningActId) return null;
      return { level: 'chamber', actId: owningActId, chamberId: location.chamberId };
    }
  }
}

export function resolveNextLocation(
  current: PalaceLocation,
  topology: NavigationTopologyPort
): PalaceLocation {
  switch (current.level) {
    case 'gate':
      return { level: 'courtyard' };
    case 'courtyard': {
      const firstAct = topology.getFirstActId();
      return firstAct ? { level: 'corridor', actId: firstAct } : { level: 'courtyard' };
    }
    case 'corridor': {
      const firstChamber = topology.getFirstChamberInAct(current.actId);
      if (firstChamber) {
        return { level: 'chamber', actId: current.actId, chamberId: firstChamber };
      }
      const nextAct = topology.getNextActId(current.actId);
      return nextAct ? { level: 'corridor', actId: nextAct } : { level: 'courtyard' };
    }
    case 'chamber': {
      return topology.getNextStep(current.chamberId) ?? { level: 'courtyard' };
    }
  }
}

export function resolvePrevLocation(
  current: PalaceLocation,
  topology: NavigationTopologyPort
): PalaceLocation {
  switch (current.level) {
    case 'gate':
      return { level: 'gate' };
    case 'courtyard':
      return { level: 'gate' };
    case 'corridor': {
      const prevAct = topology.getPrevActId(current.actId);
      if (!prevAct) return { level: 'courtyard' };
      const lastChamber = topology.getLastChamberInAct(prevAct);
      return lastChamber
        ? { level: 'chamber', actId: prevAct, chamberId: lastChamber }
        : { level: 'corridor', actId: prevAct };
    }
    case 'chamber': {
      return (
        topology.getPrevStep(current.chamberId) ?? {
          level: 'corridor',
          actId: current.actId,
        }
      );
    }
  }
}

function transition(
  state: NavigationState,
  nextLocation: PalaceLocation,
  reason: TransitionReason
): NavigationState {
  if (locationsEqual(state.location, nextLocation)) {
    return state;
  }
  return {
    location: nextLocation,
    previousLocation: state.location,
    lastReason: reason,
    transitionCount: state.transitionCount + 1,
    updatedAt: Date.now(),
  };
}

export function navigationReducer(
  state: NavigationState,
  action: NavigationAction,
  topology?: NavigationTopologyPort
): NavigationState {
  switch (action.type) {
    case 'ENTER_PALACE':
      return transition(state, { level: 'courtyard' }, 'entry');

    case 'OPEN_CORRIDOR': {
      const valid = validateLocationWithTopology(
        { level: 'corridor', actId: action.actId },
        topology
      );
      return valid ? transition(state, valid, 'step-in') : state;
    }

    case 'ENTER_CHAMBER': {
      const valid = validateLocationWithTopology(
        { level: 'chamber', actId: action.actId, chamberId: action.chamberId },
        topology
      );
      return valid ? transition(state, valid, 'step-in') : state;
    }

    case 'STEP_UP': {
      const parent = getSpatialParent(state.location);
      return transition(state, parent, action.reason ?? 'step-back');
    }

    case 'NEXT_CHAMBER': {
      const candidate =
        action.target ?? (topology ? resolveNextLocation(state.location, topology) : state.location);
      const valid = validateLocationWithTopology(candidate, topology);
      return valid ? transition(state, valid, 'next-chamber') : state;
    }

    case 'PREV_CHAMBER': {
      const candidate =
        action.target ?? (topology ? resolvePrevLocation(state.location, topology) : state.location);
      const valid = validateLocationWithTopology(candidate, topology);
      return valid ? transition(state, valid, 'prev-chamber') : state;
    }

    case 'TELEPORT': {
      const valid = validateLocationWithTopology(action.target, topology);
      return valid ? transition(state, valid, action.reason ?? 'teleport') : state;
    }

    case 'SYNC_FROM_HISTORY': {
      const valid = validateLocationWithTopology(action.location, topology);
      return valid ? transition(state, valid, 'history-pop') : state;
    }

    case 'HYDRATE': {
      const valid = validateLocationWithTopology(action.location, topology);
      return valid ? transition(state, valid, 'hydrate') : state;
    }
  }
}
