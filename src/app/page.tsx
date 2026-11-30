'use client';

import dynamic from 'next/dynamic';
import { useSyncExternalStore } from 'react';
import type { DeviceCapabilities } from '@core/contracts/chamber';
import { PalaceProvider } from '@engine/runtime/PalaceProvider';
import { ResponsiveStage } from '@shared/layout/ResponsiveStage';
import { PalaceExperience } from '@shared/palace/PalaceExperience';

const DynamicDiagnosticConsole = dynamic(
  () => import('@shared/diagnostics/DiagnosticConsole'),
  {
    ssr: false,
    loading: () => (
      <div className="p-4 font-mono text-xs text-[#95aeb2]">
        Loading Qasr-e-Kainaat Diagnostic Console...
      </div>
    ),
  }
);

function subscribeLocationQuery(callback: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  window.addEventListener('popstate', callback);
  return () => window.removeEventListener('popstate', callback);
}

function getClientDiagFlag(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return new URLSearchParams(window.location.search).get('diag') === '1';
}

function getServerDiagFlag(): boolean {
  return false;
}

export default function HomePage() {
  const isDiagMode = useSyncExternalStore(
    subscribeLocationQuery,
    getClientDiagFlag,
    getServerDiagFlag
  );

  if (isDiagMode) {
    return (
      <ResponsiveStage>
        {(capabilities: DeviceCapabilities) => (
          <PalaceProvider performanceTier={capabilities.performanceTier}>
            <DynamicDiagnosticConsole capabilities={capabilities} />
          </PalaceProvider>
        )}
      </ResponsiveStage>
    );
  }

  return <PalaceExperience />;
}
