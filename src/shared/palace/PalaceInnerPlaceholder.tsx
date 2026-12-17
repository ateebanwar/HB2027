'use client';

import { useEffect, useRef } from 'react';
import { BIRTHDAY_LETTER_CONTENT } from '@core/contracts/birthday-letter';
import type { ActDefinition, ActId, ChamberId } from '@core/contracts/chamber';
import type { UrduCouplet } from '@core/contracts/blueprint';
import type { PalaceLocation } from '@core/contracts/navigation';
import type { StargazingHudSnapshot } from '@core/contracts/stargazing-room';
import type {
  BirthdayMomentStage,
  MemoryGalleryHudSnapshot,
} from '@core/contracts/three-stage';
import {
  createTouchLookJoystickController,
  type TouchLookJoystickController,
} from '@engine/input/touch-look-joystick';
import { chamberRegistry } from '@registry/resolver';
import { NastaleeqText } from '@shared/typography/NastaleeqText';
import { PalaceMemoryFlipCard } from './PalaceMemoryFlipCard';
import { StargazingWishLetterOverlay } from './StargazingWishLetterOverlay';
import { TelescopeViewOverlay } from './TelescopeViewOverlay';

export interface PalaceInnerPlaceholderProps {
  readonly location: PalaceLocation;
  readonly acts: readonly ActDefinition[];
  readonly isInteractiveUnlocked?: boolean;
  readonly focusedDoor: { readonly actId: string; readonly titleUrdu: string } | null;
  readonly birthdayStage?: BirthdayMomentStage;
  readonly memoryGalleryState?: MemoryGalleryHudSnapshot | null;
  readonly stargazingState?: StargazingHudSnapshot | null;
  readonly onCloseBirthdayLetter?: () => void;
  readonly onStepMemoryVideoSlide?: (delta: -1 | 1) => void;
  readonly onSetMemoryCardFloating?: (floating: boolean) => void;
  readonly onExitMemoryFocusLock?: () => void;
  readonly onSetMemoryVideoReaderOpen?: (open: boolean) => void;
  readonly onToggleMemoryVideoPlayback?: () => void;
  readonly onUpdateStargazingWishText?: (wishText: string) => void;
  readonly onSubmitStargazingWishLetter?: (wishText: string) => void;
  readonly onCloseStargazingWishLetter?: () => void;
  readonly onSetTelescopeActive?: (active: boolean) => void;
  readonly onPanTelescopeView?: (deltaYawRad: number, deltaPitchRad: number) => void;
  readonly onSetTelescopeZoom?: (zoom: number) => void;
  readonly onDroneScrollDelta: (deltaNormalized: number) => void;
  readonly onDroneHorizontalDelta: (deltaNormalized: number) => void;
  readonly onFppLookDelta: (deltaYawRad: number, deltaPitchRad: number) => void;
  readonly onCanvasTap: (normalizedX: number, normalizedY: number) => string | null | void;
  readonly onUnfocusDoor: () => void;
  readonly onOpenCorridor: (actId: ActId) => void;
  readonly onEnterChamber: (actId: ActId, chamberId: ChamberId) => void;
  readonly onStepBack: () => void;
  readonly onUnlockSampleCouplet: (couplet: UrduCouplet) => void;
}

/**
 * Interior FPP mansion gesture surface:
 * - Unrestricted 360-deg horizontal yaw + -75..+80 deg vertical pitch drag look
 * - Wheel walk + compact mobile forward/back walk buttons (climbing stairs onto upper balcony)
 * - Tap raycasting onto all 9 flush ground & balcony recessed doors
 */
export function PalaceInnerPlaceholder({
  location,
  isInteractiveUnlocked = true,
  focusedDoor,
  birthdayStage = 'idle',
  memoryGalleryState = null,
  stargazingState = null,
  onCloseBirthdayLetter,
  onStepMemoryVideoSlide,
  onSetMemoryCardFloating,
  onExitMemoryFocusLock,
  onSetMemoryVideoReaderOpen,
  onToggleMemoryVideoPlayback,
  onUpdateStargazingWishText,
  onSubmitStargazingWishLetter,
  onCloseStargazingWishLetter,
  onSetTelescopeActive,
  onPanTelescopeView,
  onSetTelescopeZoom,
  onDroneScrollDelta,
  onFppLookDelta,
  onCanvasTap,
  onUnfocusDoor,
  onEnterChamber,
  onStepBack,
}: PalaceInnerPlaceholderProps) {
  const gestureSurfaceRef = useRef<HTMLDivElement | null>(null);
  const joystickRef = useRef<TouchLookJoystickController | null>(null);
  const twoFingerRef = useRef<number | null>(null);
  const walkHoldRafRef = useRef<number>(0);
  const isMemoryFocusLocked = Boolean(
    (memoryGalleryState?.active &&
      (memoryGalleryState.focusedFrameId || memoryGalleryState.videoReaderOpen)) ||
      (stargazingState?.active &&
        (stargazingState.letterOpen || stargazingState.telescopeActive))
  );

  const getJoystick = (): TouchLookJoystickController => {
    if (!joystickRef.current) {
      joystickRef.current = createTouchLookJoystickController();
    }
    return joystickRef.current;
  };

  const stopHoldWalk = () => {
    if (walkHoldRafRef.current !== 0 && typeof window !== 'undefined') {
      window.cancelAnimationFrame(walkHoldRafRef.current);
      walkHoldRafRef.current = 0;
    }
  };

  const startHoldWalk = (sign: 1 | -1) => {
    if (!isInteractiveUnlocked) return;
    stopHoldWalk();
    let lastTs = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) * 0.001);
      lastTs = now;
      onDroneScrollDelta(sign * dt * 0.45);
      walkHoldRafRef.current = window.requestAnimationFrame(tick);
    };
    onDroneScrollDelta(sign * 0.08);
    walkHoldRafRef.current = window.requestAnimationFrame(tick);
  };

  useEffect(() => {
    return () => {
      stopHoldWalk();
    };
  }, []);

  useEffect(() => {
    const el = gestureSurfaceRef.current;
    if (!el || location.level !== 'courtyard' || !isInteractiveUnlocked) return;

    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (isMemoryFocusLocked) return;
      if (Math.abs(event.deltaY) > 0.1) {
        onDroneScrollDelta(event.deltaY * 0.00085);
      }
      if (Math.abs(event.deltaX) > 0.1) {
        onFppLookDelta(-event.deltaX * 0.0022, 0);
      }
    };

    const handleTouchStart = (event: TouchEvent) => {
      if (isMemoryFocusLocked) {
        twoFingerRef.current = null;
        return;
      }
      if (event.touches.length === 2) {
        getJoystick().cancel();
        el.setAttribute('data-gesture-mode', 'idle');
        twoFingerRef.current = (event.touches[0]!.clientY + event.touches[1]!.clientY) * 0.5;
      } else if (event.touches.length < 2) {
        twoFingerRef.current = null;
      }
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (isMemoryFocusLocked) return;
      if (event.touches.length === 2 && twoFingerRef.current !== null) {
        const avgY = (event.touches[0]!.clientY + event.touches[1]!.clientY) * 0.5;
        const dy = twoFingerRef.current - avgY;
        twoFingerRef.current = avgY;
        const vh = Math.max(360, window.innerHeight || 800);
        if (Math.abs(dy) > 0.25) {
          onDroneScrollDelta((dy / vh) * 1.45);
        }
      }
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        twoFingerRef.current = null;
      }
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: true });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    return () => {
      el.removeEventListener('wheel', handleWheel);
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
    };
  }, [isInteractiveUnlocked, isMemoryFocusLocked, location.level, onDroneScrollDelta, onFppLookDelta]);

  useEffect(() => {
    if (!memoryGalleryState?.active || !memoryGalleryState.nearVideoWall) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        onStepMemoryVideoSlide?.(1);
      } else if (e.key === 'ArrowLeft') {
        onStepMemoryVideoSlide?.(-1);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [memoryGalleryState?.active, memoryGalleryState?.nearVideoWall, onStepMemoryVideoSlide]);

  if (location.level === 'courtyard') {
    return (
      <div
        ref={gestureSurfaceRef}
        data-palace-courtyard="true"
        data-palace-inner="courtyard"
        data-focused-door={focusedDoor?.actId ?? 'none'}
        data-birthday-stage={birthdayStage}
        data-memory-active={String(Boolean(memoryGalleryState?.active))}
        data-memory-near-frame={memoryGalleryState?.nearFrameId ?? 'none'}
        data-memory-focus-locked={String(isMemoryFocusLocked)}
        data-memory-focused-frame={memoryGalleryState?.focusedFrameId ?? 'none'}
        data-memory-card-floating={String(Boolean(memoryGalleryState?.cardFloating))}
        data-memory-near-video={String(Boolean(memoryGalleryState?.nearVideoWall))}
        data-memory-video-slide={memoryGalleryState?.videoSlideIndex ?? -1}
        data-memory-video-ducked={String(Boolean(memoryGalleryState?.videoAudioDucked))}
        data-stargazing-active={String(Boolean(stargazingState?.active))}
        data-stargazing-lantern={String(Boolean(stargazingState?.lanternLit))}
        data-stargazing-letter-open={String(Boolean(stargazingState?.letterOpen))}
        data-stargazing-letter-saved={String(Boolean(stargazingState?.letterSaved))}
        data-stargazing-letter-sent={String(Boolean(stargazingState?.wishLetterSent))}
        data-stargazing-letter-phase={stargazingState?.letterPhase ?? 'on_table'}
        data-stargazing-balcony-open={String(Boolean(stargazingState?.balconyDoorsOpen))}
        data-stargazing-on-balcony={String(Boolean(stargazingState?.onBalcony))}
        data-stargazing-near-telescope={String(Boolean(stargazingState?.nearTelescope))}
        data-stargazing-telescope-active={String(Boolean(stargazingState?.telescopeActive))}
        data-stargazing-star-in-frame={String(Boolean(stargazingState?.isStarInFrame))}
        data-stargazing-gaze-progress={stargazingState?.gazeProgress01 ?? 0}
        data-stargazing-star-descended={String(Boolean(stargazingState?.starDescended))}
        data-stargazing-sky-message={String(Boolean(stargazingState?.skyMessageVisible))}
        data-gesture-mode="idle"
        className="fixed inset-0 z-10 touch-none select-none"
        onPointerDown={(e) => {
          if (!isInteractiveUnlocked || twoFingerRef.current !== null) return;
          getJoystick().onPointerDown(e.pointerId, e.clientX, e.clientY, e.timeStamp);
          gestureSurfaceRef.current?.setAttribute('data-gesture-mode', 'undecided');
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {}
        }}
        onPointerMove={(e) => {
          if (!isInteractiveUnlocked || twoFingerRef.current !== null || isMemoryFocusLocked) return;
          const res = getJoystick().onPointerMove(
            e.pointerId,
            e.clientX,
            e.clientY,
            window.innerWidth || 390,
            window.innerHeight || 800
          );
          if (!res.handled) return;
          gestureSurfaceRef.current?.setAttribute('data-gesture-mode', res.mode);
          if (res.mode === 'walk') {
            if (res.walkDelta !== 0) {
              onDroneScrollDelta(res.walkDelta);
            }
            return;
          }
          if (res.mode === 'look_joystick' && (res.yawDelta !== 0 || res.pitchDelta !== 0)) {
            onFppLookDelta(res.yawDelta, res.pitchDelta);
          }
        }}
        onPointerUp={(e) => {
          if (!isInteractiveUnlocked) return;
          try {
            if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {}
          const up = getJoystick().onPointerUp(e.pointerId, e.clientX, e.clientY, e.timeStamp);
          gestureSurfaceRef.current?.setAttribute('data-gesture-mode', 'idle');
          if (!up.handled || !up.isTap) return;
          const w = Math.max(1, window.innerWidth);
          const h = Math.max(1, window.innerHeight);
          const nx = (e.clientX / w) * 2 - 1;
          const ny = -(e.clientY / h) * 2 + 1;
          const hitResult = onCanvasTap(nx, ny);
          if (hitResult === '__birthday_balloon__' || hitResult === '__birthday_letter__') {
            e.stopPropagation();
          }
        }}
        onPointerCancel={(e) => {
          getJoystick().cancel(e.pointerId);
          gestureSurfaceRef.current?.setAttribute('data-gesture-mode', 'idle');
        }}
      >
        {/* Minimal top-center Urdu whisper pill (< 7% viewport height, clear of Back + Audio HUD) */}
        <div
          className="pointer-events-none fixed flex justify-center"
          style={{
            top: 'max(0.75rem, calc(var(--safe-top) + 0.5rem))',
            left: 'max(3.75rem, calc(var(--safe-left) + 3.5rem))',
            right: 'max(4.25rem, calc(var(--safe-right) + 4.0rem))',
          }}
        >
          <div className="qasr-romantic-pill inline-flex max-h-[54px] max-w-full min-w-0 items-center gap-2 overflow-hidden rounded-full px-3.5 py-1.5">
            <NastaleeqText
              as="p"
              goldGlow
              className="min-w-0 truncate text-center text-[#f5d684]"
              style={{ fontSize: 'clamp(0.64rem, 1.45vmin, 0.86rem)', lineHeight: 1.85 }}
            >
              {stargazingState?.active
                ? stargazingState.roomTitleUrdu
                : memoryGalleryState?.active
                  ? memoryGalleryState.nearVideoWall
                    ? `${memoryGalleryState.videoSlideTitleUrdu ?? memoryGalleryState.roomTitleUrdu} (${memoryGalleryState.videoSlideIndex + 1}/${memoryGalleryState.videoSlideCount})`
                    : memoryGalleryState.focusedFrameId
                      ? (memoryGalleryState.focusedFrame?.titleUrdu ?? memoryGalleryState.roomTitleUrdu)
                      : memoryGalleryState.nearFrameId
                        ? 'یاد دیکھنے کے لیے تصویر پر ٹیپ کریں'
                        : `${memoryGalleryState.roomTitleUrdu} — تصویر پر ٹیپ کریں`
                  : focusedDoor
                    ? `${focusedDoor.titleUrdu} — اندر بڑھیں`
                    : birthdayStage === 'balloon_ready'
                      ? 'رُخسار کے غبارے پر ٹیپ کریں'
                      : birthdayStage === 'letter_floating'
                        ? 'خَط کھولنے کے لیے ٹیپ کریں'
                        : birthdayStage === 'letter_unfolded'
                          ? BIRTHDAY_LETTER_CONTENT.letterTitleUrdu
                          : '۳۶۰° دیکھنے کو ڈریگ کریں • چلنے کو سکرول کریں'}
            </NastaleeqText>
            {!memoryGalleryState?.active && !stargazingState?.active && focusedDoor && (
              <button
                type="button"
                data-unfocus-door="true"
                aria-label="Close door focus"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  onUnfocusDoor();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onUnfocusDoor();
                }}
                className="pointer-events-auto flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full border border-[#e8b46e]/50 text-sm text-[#f5d684] hover:bg-[#4b1627]"
              >
                ×
              </button>
            )}
          </div>
        </div>

        {/* Bottom-Center Compact Walk Stepper or Video Controls / Close Letter Action */}
        <div
          className="pointer-events-none fixed inset-x-0 flex flex-col items-center gap-2 px-4"
          style={{ bottom: 'max(0.75rem, calc(var(--safe-bottom) + 0.5rem))' }}
        >
          {stargazingState?.active &&
            !stargazingState.letterOpen &&
            !stargazingState.telescopeActive &&
            !stargazingState.starDescended &&
            (stargazingState.letterPhase === 'on_table' || stargazingState.letterPhase === 'sent') && (
              <div
                data-stargazing-cue="active"
                className="qasr-romantic-pill inline-flex max-w-[92vw] items-center rounded-full border border-[#e7be62]/45 px-4 py-1.5 shadow-lg transition-opacity duration-300"
              >
                <NastaleeqText
                  as="span"
                  goldGlow
                  className="text-center text-xs text-[#ffe8a6]"
                >
                  {!stargazingState.lanternLit
                    ? 'روشنی کے لیے قندیل کو ٹیپ کریں'
                    : !stargazingState.wishLetterSent
                      ? 'اپنی خواہش لکھنے کے لیے خط پر ٹیپ کریں'
                      : !stargazingState.onBalcony
                        ? 'بالکنی کی طرف جائیں اور آسمان کے ستارے دیکھیں'
                        : 'ستارہ تلاش کرنے کے لیے ٹیلی اسکوپ پر ٹیپ کریں'}
                </NastaleeqText>
              </div>
            )}
          {memoryGalleryState?.active && memoryGalleryState.nearVideoWall && !isMemoryFocusLocked && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                data-memory-video-prev="true"
                aria-label="Previous memory video"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onStepMemoryVideoSlide?.(-1);
                }}
                className="pointer-events-auto qasr-romantic-pill-bright flex h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full px-4 text-xs font-semibold text-[#f5d684] active:scale-95"
              >
                <NastaleeqText as="span" goldGlow>‹ پچھلی یاد</NastaleeqText>
              </button>
              <button
                type="button"
                data-memory-video-toggle="true"
                aria-label="Toggle memory video"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleMemoryVideoPlayback?.();
                }}
                className="pointer-events-auto qasr-romantic-pill flex h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full px-3.5 text-xs text-[#fff4ea] active:scale-95"
              >
                <NastaleeqText as="span">
                  {memoryGalleryState.videoPlaying ? 'روکیں' : 'چلائیں'}
                </NastaleeqText>
              </button>
              <button
                type="button"
                data-memory-video-read="true"
                aria-label="Read video story"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSetMemoryVideoReaderOpen?.(true);
                }}
                className="pointer-events-auto qasr-romantic-pill flex h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full px-3.5 text-xs text-[#f5d684] active:scale-95"
              >
                <NastaleeqText as="span">کہانی پڑھیں</NastaleeqText>
              </button>
              <button
                type="button"
                data-memory-video-next="true"
                aria-label="Next memory video"
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onStepMemoryVideoSlide?.(1);
                }}
                className="pointer-events-auto qasr-romantic-pill-bright flex h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full px-4 text-xs font-semibold text-[#f5d684] active:scale-95"
              >
                <NastaleeqText as="span" goldGlow>اگلی یاد ›</NastaleeqText>
              </button>
            </div>
          )}
          <div className="flex justify-center gap-2">
          {birthdayStage === 'letter_unfolded' ? (
            <button
              type="button"
              data-close-birthday-letter="true"
              aria-label="Close birthday letter"
              onPointerDown={(e) => e.stopPropagation()}
              onPointerUp={(e) => {
                e.stopPropagation();
                onCloseBirthdayLetter?.();
              }}
              onClick={(e) => {
                e.stopPropagation();
                onCloseBirthdayLetter?.();
              }}
              className="pointer-events-auto qasr-romantic-pill-bright flex h-[44px] cursor-pointer items-center justify-center rounded-full px-6 text-sm font-semibold text-[#f5d684] active:scale-95"
            >
              <NastaleeqText as="span" goldGlow>
                {BIRTHDAY_LETTER_CONTENT.closeButtonLabelUrdu}
              </NastaleeqText>
            </button>
          ) : !isMemoryFocusLocked ? (
            <>
              <button
                type="button"
                data-fpp-walk-backward="true"
                aria-label="Walk backward"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  startHoldWalk(-1);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  stopHoldWalk();
                }}
                onPointerLeave={stopHoldWalk}
                onPointerCancel={stopHoldWalk}
                className="pointer-events-auto qasr-romantic-pill flex h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full px-4 text-xs text-[#fff4ea] active:scale-95"
              >
                <NastaleeqText as="span">پیچھے</NastaleeqText>
              </button>
              <button
                type="button"
                data-fpp-walk-forward="true"
                aria-label="Walk forward"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  startHoldWalk(1);
                }}
                onPointerUp={(e) => {
                  e.stopPropagation();
                  stopHoldWalk();
                }}
                onPointerLeave={stopHoldWalk}
                onPointerCancel={stopHoldWalk}
                className="pointer-events-auto qasr-romantic-pill-bright flex h-[44px] min-w-[44px] cursor-pointer items-center justify-center rounded-full px-5 text-xs font-semibold text-[#f5d684] active:scale-95"
              >
                <NastaleeqText as="span" goldGlow>آگے بڑھیں</NastaleeqText>
              </button>
            </>
          ) : null}
          </div>
        </div>

        <PalaceMemoryFlipCard
          memoryGalleryState={memoryGalleryState}
          onSetCardFloating={(floating) => onSetMemoryCardFloating?.(floating)}
          onExitFocusLock={() => onExitMemoryFocusLock?.()}
          onCloseVideoReader={() => onSetMemoryVideoReaderOpen?.(false)}
        />
        <StargazingWishLetterOverlay
          stargazingState={stargazingState}
          onChangeWishText={(text) => onUpdateStargazingWishText?.(text)}
          onSaveWish={(text) => onSubmitStargazingWishLetter?.(text)}
          onClose={() => onCloseStargazingWishLetter?.()}
        />
        <TelescopeViewOverlay
          stargazingState={stargazingState}
          onPanView={(dYaw, dPitch) => onPanTelescopeView?.(dYaw, dPitch)}
          onSetZoom={(zoom) => onSetTelescopeZoom?.(zoom)}
          onExit={() => onSetTelescopeActive?.(false)}
        />
      </div>
    );
  }

  const userChambersInAct =
    location.level === 'corridor' || location.level === 'chamber'
      ? chamberRegistry
          .listChambersByAct(location.actId)
          .filter((entry) => !entry.meta.id.startsWith('_') && !entry.meta.id.startsWith('stress-'))
      : [];

  return (
    <div
      data-palace-inner={location.level}
      className="pointer-events-none fixed inset-x-0 z-10 flex flex-col items-center gap-3 px-16"
      style={{
        top: 'max(0.75rem, calc(var(--safe-top) + 0.5rem))',
      }}
    >
      <div className="pointer-events-auto qasr-neumorph inline-flex items-center gap-3 rounded-full border border-[#d4af37]/30 bg-[#040809]/70 px-4 py-1.5 backdrop-blur-md">
        <NastaleeqText as="span" goldGlow className="text-sm text-[#f5d684]">
          {location.level === 'corridor'
            ? `غلام گردش — ${location.actId}`
            : location.level === 'chamber'
              ? location.chamberId
              : 'صدر دروازہ'}
        </NastaleeqText>
        <button
          type="button"
          onClick={onStepBack}
          className="cursor-pointer rounded-full border border-[#d4af37]/35 px-2.5 py-0.5 text-xs text-[#f4efe4]"
        >
          Back
        </button>
      </div>

      {location.level === 'corridor' && userChambersInAct.length > 0 && (
        <div className="pointer-events-auto flex flex-wrap justify-center gap-2">
          {userChambersInAct.map((entry) => (
            <button
              key={entry.meta.id}
              type="button"
              onClick={() => onEnterChamber(entry.meta.actId, entry.meta.id)}
              className="qasr-neumorph-inset min-h-[44px] cursor-pointer rounded-full px-4 text-xs text-[#f5d684]"
            >
              {entry.meta.slug}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
