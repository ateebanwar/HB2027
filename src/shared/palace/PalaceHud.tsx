'use client';

import { useState } from 'react';
import type { ActDefinition, ActId } from '@core/contracts/chamber';
import type { DiwanSnapshot } from '@core/contracts/blueprint';
import type { PalaceLocation, TeleportTarget } from '@core/contracts/navigation';
import type { SynthEngineSnapshot } from '@engine/audio/synth-engine';
import { chamberRegistry } from '@registry/resolver';
import { NastaleeqText } from '@shared/typography/NastaleeqText';

export interface PalaceHudProps {
  readonly location: PalaceLocation;
  readonly acts: readonly ActDefinition[];
  readonly diwan: DiwanSnapshot;
  readonly audioState: SynthEngineSnapshot;
  readonly suppressTopRightAudio?: boolean;
  readonly onUnlockAudio: () => Promise<unknown>;
  readonly onToggleMute: (muted: boolean) => void;
  readonly onStepBack: () => void;
  readonly onTeleport: (target: TeleportTarget) => void;
}

const ACT_URDU_TITLES: Readonly<Record<string, string>> = {
  'act-1': 'بابِ اول — طلوعِ سحر',
  'act-2': 'بابِ دوم — کہکشاں',
  'act-3': 'بابِ سوم — ستاروں کا جہاں',
  'act-4': 'بابِ چہارم — صدائے گمشدہ',
  'act-5': 'بابِ پنجم — محفلِ غزل',
};

export function countUserChambersInAct(actId: ActId): number {
  return chamberRegistry
    .listChambersByAct(actId)
    .filter((entry) => !entry.meta.id.startsWith('_') && !entry.meta.id.startsWith('stress-'))
    .length;
}

/**
 * Minimalist floating peripheral HUD anchored cleanly inside mobile safe areas:
 * Audio Toggle, Step-Back Arch, Qutub-Numa Compass drawer, and Pocket Diwan ledger.
 */
export function PalaceHud({
  location,
  acts,
  diwan,
  audioState,
  suppressTopRightAudio = false,
  onUnlockAudio,
  onToggleMute,
  onStepBack,
  onTeleport,
}: PalaceHudProps) {
  const [compassOpen, setCompassOpen] = useState(false);
  void diwan;

  const isInsidePalace = location.level !== 'gate';
  const isAudioMuted = audioState.isMuted || audioState.status === 'muted';

  const handleAudioToggle = () => {
    if (!audioState.isUnlocked) {
      void onUnlockAudio();
      return;
    }
    onToggleMute(!isAudioMuted);
  };

  return (
    <>
      {/* Top-Left: Hierarchical Step-Back Arch (inside palace only) */}
      {isInsidePalace && (
        <div
          className="fixed z-30"
          style={{
            top: 'max(0.75rem, calc(var(--safe-top) + 0.5rem))',
            left: 'max(0.75rem, calc(var(--safe-left) + 0.5rem))',
          }}
        >
          <button
            type="button"
            data-hud-back="true"
            aria-label="Step back one architectural level"
            onClick={onStepBack}
            className="qasr-romantic-pill flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-full text-[#f5d684] transition-transform active:scale-95"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
              <path
                d="M15 5L8 12L15 19"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      )}

      {/* Top-Right: Audio Mute / Unlock Toggle (hidden cleanly during Memory Focus Lock so top-right ✕ never overlaps) */}
      {!suppressTopRightAudio && (
      <div
        className="fixed z-30 flex items-center gap-2"
        style={{
          top: 'max(0.75rem, calc(var(--safe-top) + 0.5rem))',
          right: 'max(0.75rem, calc(var(--safe-right) + 0.5rem))',
        }}
      >
        <button
          type="button"
          data-hud-audio="true"
          data-audio-muted={String(isAudioMuted)}
          data-audio-unlocked={String(audioState.isUnlocked)}
          data-audio-ambient-active={String(audioState.ambientActive)}
          aria-pressed={!isAudioMuted && audioState.isUnlocked}
          aria-label={isAudioMuted ? 'Unmute ambient sound' : 'Toggle or mute ambient sound'}
          onClick={handleAudioToggle}
          className={`qasr-romantic-pill flex h-[44px] w-[44px] cursor-pointer items-center justify-center rounded-full text-[#f5d684] transition-all active:scale-95 ${
            !isAudioMuted && audioState.isUnlocked
              ? 'ring-1 ring-[#f5d684]/65 shadow-[0_0_18px_rgba(232,180,110,0.34)]'
              : ''
          }`}
        >
          {isAudioMuted ? (
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#e2b6be]" fill="none" aria-hidden="true">
              <path
                d="M11 5L6 9H3V15H6L11 19V5Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path
                d="M21 9L15 15M15 9L21 15"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
              <path
                d="M11 5L6 9H3V15H6L11 19V5Z"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinejoin="round"
              />
              <path
                d="M15.5 8.5C16.8 9.8 16.8 14.2 15.5 15.5M18.5 6C21 9 21 15 18.5 18"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                opacity={audioState.isUnlocked ? 1 : 0.55}
              />
            </svg>
          )}
        </button>
      </div>
      )}

      {/* Bottom-Left: Qutub-Numa Compass */}
      {isInsidePalace && (
        <div
          className="fixed z-30"
          style={{
            bottom: 'max(0.75rem, calc(var(--safe-bottom) + 0.5rem))',
            left: 'max(0.75rem, calc(var(--safe-left) + 0.5rem))',
          }}
        >
          <button
            type="button"
            data-hud-compass="true"
            aria-label="Open Qutub-Numa Palace Compass"
            aria-expanded={compassOpen}
            onClick={() => {
              setCompassOpen((prev) => !prev);
            }}
            className="qasr-romantic-pill flex h-[48px] w-[48px] cursor-pointer items-center justify-center rounded-full text-[#f5d684] transition-transform active:scale-95"
          >
            <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.82" />
              <polygon points="12,5 14.8,12 12,10.8 9.2,12" fill="currentColor" />
              <polygon points="12,19 14.8,12 12,13.2 9.2,12" fill="#e88a9a" fillOpacity="0.88" />
            </svg>
          </button>
        </div>
      )}

      {/* Compass Drawer (bottom-right 1/45 button cleanly removed in Phase 26) */}
      {compassOpen && isInsidePalace && (
        <div
          data-compass-drawer="true"
          role="dialog"
          aria-label="Qutub-Numa Compass Navigation"
          className="qasr-romantic-pill fixed inset-x-3 bottom-20 z-40 mx-auto max-h-[70dvh] w-auto max-w-md overflow-y-auto rounded-2xl p-4 text-[#fff4ea] sm:inset-x-auto sm:left-4 sm:w-[22rem]"
        >
          <div className="flex items-center justify-between border-b border-[#d4af37]/20 pb-2">
            <div>
              <h2 className="text-sm font-semibold text-[#f5d684]">Qutub-Numa Compass</h2>
              <p className="text-xs text-[#95aeb2]">Navigate the Five Celestial Acts</p>
            </div>
            <button
              type="button"
              onClick={() => setCompassOpen(false)}
              className="min-h-[44px] min-w-[44px] cursor-pointer rounded-full border border-[#d4af37]/25 px-3 text-xs text-[#f5d684]"
            >
              Close
            </button>
          </div>
          <div className="mt-3 flex flex-col gap-2">
            {acts.map((act) => {
              const userChamberCount = countUserChambersInAct(act.id);
              const isCurrent =
                (location.level === 'corridor' || location.level === 'chamber') &&
                location.actId === act.id;
              return (
                <button
                  key={act.id}
                  type="button"
                  data-compass-act={act.id}
                  onClick={() => {
                    onTeleport({ level: 'corridor', actId: act.id });
                    setCompassOpen(false);
                  }}
                  className={`qasr-neumorph-inset flex min-h-[44px] w-full cursor-pointer items-center justify-between rounded-xl px-3 py-2 text-left transition-colors ${
                    isCurrent ? 'border-[#f5d684]/70' : ''
                  }`}
                >
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-[#f5d684]">
                      Act {act.order}
                    </div>
                    <div className="text-xs text-[#95aeb2]">{userChamberCount} Chambers</div>
                  </div>
                  <NastaleeqText as="span" className="text-sm text-[#f4efe4]">
                    {ACT_URDU_TITLES[act.id] ?? act.id}
                  </NastaleeqText>
                </button>
              );
            })}
            <button
              type="button"
              data-compass-gate="true"
              onClick={() => {
                onTeleport({ level: 'gate' });
                setCompassOpen(false);
              }}
              className="mt-1 flex min-h-[44px] w-full cursor-pointer items-center justify-center rounded-xl border border-[#e8b46e]/45 px-3 text-xs font-medium text-[#f5d684] hover:bg-[#491426]"
            >
              Return to Main Gate
            </button>
          </div>
        </div>
      )}
    </>
  );
}
