'use client';

import type { ChamberMountProps } from '@core/contracts/chamber';
import { StressChamberView } from './StressChamberView';

export default function StressAct4Chunk(props: ChamberMountProps) {
  return <StressChamberView {...props} actLabel="act-4" />;
}
