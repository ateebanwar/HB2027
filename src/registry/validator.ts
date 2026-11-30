import type {
  ActDefinition,
  ActId,
  ChamberId,
  ChamberManifestEntry,
} from '@core/contracts/chamber';

export type ManifestIssueSeverity = 'error' | 'warning';

export type ManifestIssueCode =
  | 'DUPLICATE_ACT_ID'
  | 'DUPLICATE_ACT_SLUG'
  | 'DUPLICATE_ACT_ORDER'
  | 'DUPLICATE_CHAMBER_ID'
  | 'DUPLICATE_CHAMBER_SLUG'
  | 'ORPHANED_CHAMBER_ACT'
  | 'ORDER_COLLISION_IN_ACT'
  | 'UNKNOWN_CHAMBER_IN_ACT'
  | 'UNLISTED_CHAMBER_IN_ACT'
  | 'MISSING_LOADER';

export interface ManifestValidationIssue {
  readonly severity: ManifestIssueSeverity;
  readonly code: ManifestIssueCode;
  readonly message: string;
  readonly actId?: ActId;
  readonly chamberId?: ChamberId;
}

export interface ManifestValidationResult {
  readonly valid: boolean;
  readonly actCount: number;
  readonly chamberCount: number;
  readonly errors: readonly ManifestValidationIssue[];
  readonly warnings: readonly ManifestValidationIssue[];
}

export function validateManifest(
  acts: readonly ActDefinition[],
  entries: readonly ChamberManifestEntry[]
): ManifestValidationResult {
  const errors: ManifestValidationIssue[] = [];
  const warnings: ManifestValidationIssue[] = [];

  const actById = new Map<ActId, ActDefinition>();
  const actSlugs = new Set<string>();
  const actOrders = new Set<number>();

  for (const act of acts) {
    if (actById.has(act.id)) {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_ACT_ID',
        actId: act.id,
        message: `Duplicate act id "${act.id}".`,
      });
    } else {
      actById.set(act.id, act);
    }

    if (actSlugs.has(act.slug)) {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_ACT_SLUG',
        actId: act.id,
        message: `Duplicate act slug "${act.slug}" on act "${act.id}".`,
      });
    } else {
      actSlugs.add(act.slug);
    }

    if (actOrders.has(act.order)) {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_ACT_ORDER',
        actId: act.id,
        message: `Duplicate act order ${act.order} on act "${act.id}".`,
      });
    } else {
      actOrders.add(act.order);
    }
  }

  const chamberIds = new Set<ChamberId>();
  const chamberSlugs = new Set<string>();
  const ordersByAct = new Map<ActId, Set<number>>();
  const chambersGroupedByAct = new Map<ActId, Set<ChamberId>>();

  for (const entry of entries) {
    const { meta } = entry;

    if (chamberIds.has(meta.id)) {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_CHAMBER_ID',
        chamberId: meta.id,
        actId: meta.actId,
        message: `Duplicate chamber id "${meta.id}".`,
      });
    } else {
      chamberIds.add(meta.id);
    }

    if (chamberSlugs.has(meta.slug)) {
      errors.push({
        severity: 'error',
        code: 'DUPLICATE_CHAMBER_SLUG',
        chamberId: meta.id,
        actId: meta.actId,
        message: `Duplicate chamber slug "${meta.slug}" on chamber "${meta.id}".`,
      });
    } else {
      chamberSlugs.add(meta.slug);
    }

    if (typeof entry.load !== 'function') {
      errors.push({
        severity: 'error',
        code: 'MISSING_LOADER',
        chamberId: meta.id,
        actId: meta.actId,
        message: `Chamber "${meta.id}" is missing a lazy dynamic import loader.`,
      });
    }

    const parentAct = actById.get(meta.actId);
    if (!parentAct) {
      errors.push({
        severity: 'error',
        code: 'ORPHANED_CHAMBER_ACT',
        chamberId: meta.id,
        actId: meta.actId,
        message: `Chamber "${meta.id}" references unregistered actId "${meta.actId}".`,
      });
    } else {
      let actOrdersSet = ordersByAct.get(meta.actId);
      if (!actOrdersSet) {
        actOrdersSet = new Set<number>();
        ordersByAct.set(meta.actId, actOrdersSet);
      }
      if (actOrdersSet.has(meta.order)) {
        errors.push({
          severity: 'error',
          code: 'ORDER_COLLISION_IN_ACT',
          chamberId: meta.id,
          actId: meta.actId,
          message: `Order collision (${meta.order}) in act "${meta.actId}" for chamber "${meta.id}".`,
        });
      } else {
        actOrdersSet.add(meta.order);
      }

      let actGroup = chambersGroupedByAct.get(meta.actId);
      if (!actGroup) {
        actGroup = new Set<ChamberId>();
        chambersGroupedByAct.set(meta.actId, actGroup);
      }
      actGroup.add(meta.id);

      if (!parentAct.chamberIds.includes(meta.id)) {
        warnings.push({
          severity: 'warning',
          code: 'UNLISTED_CHAMBER_IN_ACT',
          chamberId: meta.id,
          actId: meta.actId,
          message: `Chamber "${meta.id}" targets act "${meta.actId}" but is not listed in act.chamberIds.`,
        });
      }
    }
  }

  for (const act of acts) {
    for (const listedChamberId of act.chamberIds) {
      if (!chamberIds.has(listedChamberId)) {
        errors.push({
          severity: 'error',
          code: 'UNKNOWN_CHAMBER_IN_ACT',
          actId: act.id,
          chamberId: listedChamberId,
          message: `Act "${act.id}" lists unknown chamberId "${listedChamberId}".`,
        });
      }
    }
  }

  return {
    valid: errors.length === 0,
    actCount: acts.length,
    chamberCount: entries.length,
    errors,
    warnings,
  };
}

export function assertValidManifest(
  acts: readonly ActDefinition[],
  entries: readonly ChamberManifestEntry[]
): ManifestValidationResult {
  const result = validateManifest(acts, entries);
  if (!result.valid) {
    const summary = result.errors.map((e) => `[${e.code}] ${e.message}`).join('\n');
    throw new Error(`Invalid Qasr-e-Kainaat manifest:\n${summary}`);
  }
  return result;
}
