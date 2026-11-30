import { loadIsolatedLibrary } from './library-guard';

export interface HeavyStubSceneController {
  readonly id: string;
  readonly bufferByteLength: number;
  step(dtMs: number): number;
  dispose(): void;
  readonly isDisposed: boolean;
}

export interface HeavyStubModule {
  readonly engineName: 'synthetic-heavy-stub';
  readonly version: '1.0.0';
  createSceneController(seedId: string): HeavyStubSceneController;
}

const STUB_LIBRARY_ID = 'three' as const;

export async function loadHeavyEngineStub(options?: {
  readonly signal?: AbortSignal;
  readonly simulatedDelayMs?: number;
}): Promise<HeavyStubModule> {
  const delayMs = options?.simulatedDelayMs ?? 12;

  return loadIsolatedLibrary<HeavyStubModule>(
    STUB_LIBRARY_ID,
    async () => {
      if (delayMs > 0) {
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
      }

      return {
        engineName: 'synthetic-heavy-stub',
        version: '1.0.0',
        createSceneController(seedId: string): HeavyStubSceneController {
          let buffer: Float32Array | null = new Float32Array(2048);
          let disposed = false;
          let phase = 0;

          return {
            get id(): string {
              return seedId;
            },
            get bufferByteLength(): number {
              return buffer ? buffer.byteLength : 0;
            },
            get isDisposed(): boolean {
              return disposed;
            },
            step(dtMs: number): number {
              if (disposed || !buffer) return 0;
              phase = (phase + dtMs * 0.001) % (Math.PI * 2);
              buffer[0] = Math.sin(phase);
              return buffer[0];
            },
            dispose(): void {
              if (disposed) return;
              disposed = true;
              buffer = null;
            },
          };
        },
      };
    },
    { signal: options?.signal, timeoutMs: 8_000 }
  );
}
