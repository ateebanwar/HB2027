'use client';

import {
  Component,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import type {
  ActId,
  ChamberErrorCategory,
  ChamberErrorReport,
  ChamberId,
  ChamberModule,
  ChamberMountProps,
  ChamberSandbox,
  ChamberStatus,
  CoreEventMap,
  DeviceCapabilities,
  QualityBudget,
  SandboxMetrics,
  ScopedEventBus,
} from '@core/contracts/chamber';
import { coreEventBus } from '@core/events/bus';
import { createChamberSandbox } from '@engine/sandbox/resource-ledger';
import { ChamberResolutionError, chamberRegistry } from '@registry/resolver';

interface ChamberErrorBoundaryProps {
  readonly chamberId: ChamberId;
  readonly actId: ActId;
  readonly resetKey: string;
  readonly onBoundaryError: (report: ChamberErrorReport) => void;
  readonly onRetry: () => void;
  readonly onSkipToNext?: () => void;
  readonly onExitToCorridor?: () => void;
  readonly children: ReactNode;
}

interface ChamberErrorBoundaryState {
  readonly hasError: boolean;
  readonly message: string;
}

class ChamberErrorBoundary extends Component<
  ChamberErrorBoundaryProps,
  ChamberErrorBoundaryState
> {
  constructor(props: ChamberErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ChamberErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Unhandled chamber render error',
    };
  }

  override componentDidUpdate(prevProps: ChamberErrorBoundaryProps): void {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    const report: ChamberErrorReport = {
      chamberId: this.props.chamberId,
      actId: this.props.actId,
      category: 'render-crash',
      message: error.message || 'Unhandled chamber render error',
      timestamp: Date.now(),
      recoverable: true,
    };

    coreEventBus.emit('chamber:error', {
      chamberId: this.props.chamberId,
      message: report.message,
    });
    coreEventBus.emit('chamber:telemetry', {
      type: 'crash',
      chamberId: this.props.chamberId,
      actId: this.props.actId,
      timestamp: report.timestamp,
      detail: info.componentStack?.slice(0, 200),
    });

    this.props.onBoundaryError(report);
  }

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          data-chamber-fault="render-crash"
          className="border border-current p-[var(--fluid-space-sm)] font-mono text-[length:var(--fluid-text-xs)]"
        >
          <div>
            <strong>Fault-Isolated Boundary Caught Render Error</strong> in chamber{' '}
            <code>{this.props.chamberId}</code> ({this.props.actId})
          </div>
          <div className="mt-1">
            <strong>Message:</strong> {this.state.message}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={this.props.onRetry}
              className="cursor-pointer border border-current px-2 py-1"
            >
              Retry Chamber
            </button>
            {this.props.onSkipToNext && (
              <button
                type="button"
                onClick={this.props.onSkipToNext}
                className="cursor-pointer border border-current px-2 py-1"
              >
                Skip to Next
              </button>
            )}
            {this.props.onExitToCorridor && (
              <button
                type="button"
                onClick={this.props.onExitToCorridor}
                className="cursor-pointer border border-current px-2 py-1"
              >
                Return to Corridor
              </button>
            )}
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function classifyResolutionError(error: unknown): ChamberErrorCategory {
  if (error instanceof ChamberResolutionError) {
    switch (error.code) {
      case 'TIMEOUT':
        return 'timeout';
      case 'ABORTED':
        return 'aborted';
      case 'INVALID_MODULE':
        return 'invalid-module';
      case 'NOT_FOUND':
      case 'LOAD_FAILED':
        return 'chunk-load';
    }
  }
  return 'runtime';
}

interface LoadedChamberRecord {
  readonly key: string;
  readonly chamberId: ChamberId;
  readonly actId: ActId;
  readonly status: Extract<ChamberStatus, 'ready' | 'error'>;
  readonly module?: ChamberModule;
  readonly scope?: ScopedEventBus<CoreEventMap>;
  readonly sandbox?: ChamberSandbox;
  readonly durationMs?: number;
  readonly errorReport?: ChamberErrorReport;
}

export interface ChamberHostProps {
  readonly actId: ActId;
  readonly chamberId: ChamberId;
  readonly capabilities: DeviceCapabilities;
  readonly qualityBudget?: QualityBudget;
  readonly onChamberReady?: (chamberId: ChamberId, durationMs: number) => void;
  readonly onChamberComplete?: (chamberId: ChamberId) => void;
  readonly onChamberError?: (report: ChamberErrorReport) => void;
  readonly onSandboxDisposed?: (metrics: SandboxMetrics) => void;
  readonly onSkipToNext?: () => void;
  readonly onExitToCorridor?: () => void;
}

export function ChamberHost({
  actId,
  chamberId,
  capabilities,
  qualityBudget,
  onChamberReady,
  onChamberComplete,
  onChamberError,
  onSandboxDisposed,
  onSkipToNext,
  onExitToCorridor,
}: ChamberHostProps) {
  const [retryNonce, setRetryNonce] = useState(0);
  const [loadedRecord, setLoadedRecord] = useState<LoadedChamberRecord | null>(null);
  const [runtimeError, setRuntimeError] = useState<{
    readonly key: string;
    readonly report: ChamberErrorReport;
  } | null>(null);

  const loadKey = `${actId}:${chamberId}:${retryNonce}`;

  const capabilitiesRef = useRef(capabilities);
  const activeSandboxRef = useRef<ChamberSandbox | null>(null);
  const callbacksRef = useRef({
    onChamberReady,
    onChamberComplete,
    onChamberError,
    onSandboxDisposed,
  });

  useEffect(() => {
    capabilitiesRef.current = capabilities;
    callbacksRef.current = {
      onChamberReady,
      onChamberComplete,
      onChamberError,
      onSandboxDisposed,
    };
  }, [capabilities, onChamberReady, onChamberComplete, onChamberError, onSandboxDisposed]);

  useEffect(() => {
    const controller = new AbortController();
    const startedAt = performance.now();
    const sandbox = createChamberSandbox(chamberId);
    activeSandboxRef.current = sandbox;

    let chamberScope: ScopedEventBus<CoreEventMap> | null = null;
    let resolvedModule: ChamberModule | null = null;

    coreEventBus.emit('chamber:loading', { chamberId });
    coreEventBus.emit('chamber:telemetry', {
      type: 'load-start',
      chamberId,
      actId,
      timestamp: Date.now(),
    });

    chamberRegistry
      .resolve(chamberId, { signal: controller.signal })
      .then((mod) => {
        if (controller.signal.aborted) return;

        const durationMs = Math.round((performance.now() - startedAt) * 100) / 100;
        const scope = coreEventBus.createScope();
        chamberScope = scope;
        resolvedModule = mod;

        void Promise.resolve(
          mod.lifecycle?.onMount?.({
            chamberId,
            actId,
            capabilities: capabilitiesRef.current,
            signal: controller.signal,
            sandbox,
          })
        ).catch(() => {
          // Lifecycle hook errors are non-fatal to host stability.
        });

        setLoadedRecord({
          key: loadKey,
          chamberId,
          actId,
          status: 'ready',
          module: mod,
          scope,
          sandbox,
          durationMs,
        });

        coreEventBus.emit('chamber:mounted', { chamberId, durationMs });
        coreEventBus.emit('chamber:telemetry', {
          type: 'load-success',
          chamberId,
          actId,
          durationMs,
          timestamp: Date.now(),
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;

        const report: ChamberErrorReport = {
          chamberId,
          actId,
          category: classifyResolutionError(error),
          message: error instanceof Error ? error.message : 'Failed to load chamber module',
          timestamp: Date.now(),
          recoverable: true,
        };

        const disposedMetrics = sandbox.dispose();
        callbacksRef.current.onSandboxDisposed?.(disposedMetrics);

        setLoadedRecord({
          key: loadKey,
          chamberId,
          actId,
          status: 'error',
          errorReport: report,
        });

        coreEventBus.emit('chamber:error', {
          chamberId,
          message: report.message,
        });
        coreEventBus.emit('chamber:telemetry', {
          type: 'load-error',
          chamberId,
          actId,
          timestamp: report.timestamp,
          detail: `${report.category}: ${report.message}`,
        });

        callbacksRef.current.onChamberError?.(report);
      });

    return () => {
      controller.abort();
      if (chamberScope) {
        chamberScope.dispose();
        chamberScope = null;
      }
      if (resolvedModule) {
        try {
          resolvedModule.lifecycle?.onDispose?.();
        } catch {
          // Ensure disposal never throws during unmount.
        }
      }
      const finalMetrics = sandbox.dispose();
      if (activeSandboxRef.current === sandbox) {
        activeSandboxRef.current = null;
      }
      callbacksRef.current.onSandboxDisposed?.(finalMetrics);

      if (resolvedModule) {
        coreEventBus.emit('chamber:disposed', { chamberId });
        coreEventBus.emit('chamber:telemetry', {
          type: 'dispose',
          chamberId,
          actId,
          timestamp: Date.now(),
          detail: `activeAfterDispose=${finalMetrics.activeCount}`,
        });
      }
    };
  }, [actId, chamberId, loadKey]);

  const activeModuleForResize =
    loadedRecord?.key === loadKey && loadedRecord.status === 'ready' ? loadedRecord.module : null;

  useEffect(() => {
    if (!activeModuleForResize || capabilities.isServer) return;
    activeModuleForResize.lifecycle?.onResize?.(capabilities);
    activeModuleForResize.lifecycle?.onCapabilityChange?.(capabilities);
  }, [activeModuleForResize, capabilities]);

  const handleRetry = useCallback(() => {
    chamberRegistry.evictModule(chamberId);
    setRuntimeError(null);
    setRetryNonce((n) => n + 1);
  }, [chamberId]);

  const handleBoundaryError = useCallback((report: ChamberErrorReport) => {
    if (activeSandboxRef.current && !activeSandboxRef.current.isDisposed) {
      const disposedMetrics = activeSandboxRef.current.dispose();
      callbacksRef.current.onSandboxDisposed?.(disposedMetrics);
    }
    callbacksRef.current.onChamberError?.(report);
  }, []);

  const handleChildReady = useCallback(() => {
    const duration =
      loadedRecord && loadedRecord.key === loadKey ? loadedRecord.durationMs ?? 0 : 0;
    callbacksRef.current.onChamberReady?.(chamberId, duration);
  }, [chamberId, loadKey, loadedRecord]);

  const handleChildComplete = useCallback(() => {
    coreEventBus.emit('chamber:telemetry', {
      type: 'complete',
      chamberId,
      actId,
      timestamp: Date.now(),
    });
    callbacksRef.current.onChamberComplete?.(chamberId);
  }, [actId, chamberId]);

  const handleChildReportedError = useCallback(
    (error: Error) => {
      if (activeSandboxRef.current && !activeSandboxRef.current.isDisposed) {
        const disposedMetrics = activeSandboxRef.current.dispose();
        callbacksRef.current.onSandboxDisposed?.(disposedMetrics);
      }
      const report: ChamberErrorReport = {
        chamberId,
        actId,
        category: 'runtime',
        message: error.message || 'Chamber reported a runtime error',
        timestamp: Date.now(),
        recoverable: true,
      };
      setRuntimeError({ key: loadKey, report });
      coreEventBus.emit('chamber:error', { chamberId, message: report.message });
      callbacksRef.current.onChamberError?.(report);
    },
    [actId, chamberId, loadKey]
  );

  const activeRecord = loadedRecord?.key === loadKey ? loadedRecord : null;
  const activeRuntimeError = runtimeError?.key === loadKey ? runtimeError.report : null;

  const hostStatus: ChamberStatus = activeRuntimeError
    ? 'error'
    : !activeRecord
      ? 'loading'
      : activeRecord.status;

  const ActiveComponent =
    activeRecord?.status === 'ready' && activeRecord.module
      ? (activeRecord.module.default as ComponentType<ChamberMountProps>)
      : null;

  return (
    <div
      data-chamber-host={chamberId}
      data-chamber-status={hostStatus}
      className="flex flex-col gap-2"
    >
      <div className="font-mono text-[length:var(--fluid-text-xs)]">
        <strong>Host Status:</strong> {hostStatus}
        {activeRecord?.durationMs !== undefined ? ` (${activeRecord.durationMs}ms)` : ''}
      </div>

      {hostStatus === 'loading' && (
        <div className="border border-current/25 p-[var(--fluid-space-sm)] font-mono text-[length:var(--fluid-text-xs)]">
          Loading isolated chamber chunk <code>{chamberId}</code>...
        </div>
      )}

      {activeRecord?.status === 'error' && activeRecord.errorReport && (
        <div
          role="alert"
          data-chamber-fault={activeRecord.errorReport.category}
          className="border border-current p-[var(--fluid-space-sm)] font-mono text-[length:var(--fluid-text-xs)]"
        >
          <div>
            <strong>Chunk Load Fault ({activeRecord.errorReport.category}):</strong>{' '}
            {activeRecord.errorReport.message}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleRetry}
              className="cursor-pointer border border-current px-2 py-1"
            >
              Retry Load
            </button>
            {onSkipToNext && (
              <button
                type="button"
                onClick={onSkipToNext}
                className="cursor-pointer border border-current px-2 py-1"
              >
                Skip to Next
              </button>
            )}
            {onExitToCorridor && (
              <button
                type="button"
                onClick={onExitToCorridor}
                className="cursor-pointer border border-current px-2 py-1"
              >
                Return to Corridor
              </button>
            )}
          </div>
        </div>
      )}

      {activeRuntimeError && (
        <div
          role="alert"
          data-chamber-fault="runtime"
          className="border border-current p-[var(--fluid-space-sm)] font-mono text-[length:var(--fluid-text-xs)]"
        >
          <div>
            <strong>Reported Runtime Error:</strong> {activeRuntimeError.message}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleRetry}
              className="cursor-pointer border border-current px-2 py-1"
            >
              Reset Chamber
            </button>
            {onSkipToNext && (
              <button
                type="button"
                onClick={onSkipToNext}
                className="cursor-pointer border border-current px-2 py-1"
              >
                Skip to Next
              </button>
            )}
          </div>
        </div>
      )}

      {!activeRuntimeError &&
        ActiveComponent &&
        activeRecord?.scope &&
        activeRecord.sandbox && (
          <ChamberErrorBoundary
            chamberId={chamberId}
            actId={actId}
            resetKey={loadKey}
            onBoundaryError={handleBoundaryError}
            onRetry={handleRetry}
            onSkipToNext={onSkipToNext}
            onExitToCorridor={onExitToCorridor}
          >
            <ActiveComponent
              chamberId={chamberId}
              actId={actId}
              capabilities={capabilities}
              bus={activeRecord.scope}
              sandbox={activeRecord.sandbox}
              qualityBudget={qualityBudget}
              onReady={handleChildReady}
              onComplete={handleChildComplete}
              onError={handleChildReportedError}
            />
          </ChamberErrorBoundary>
        )}
    </div>
  );
}
