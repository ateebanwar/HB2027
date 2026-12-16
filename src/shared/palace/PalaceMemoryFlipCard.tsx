'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MemoryGalleryHudSnapshot } from '@core/contracts/three-stage';
import { NastaleeqText } from '@shared/typography/NastaleeqText';

export interface PalaceMemoryFlipCardProps {
  readonly memoryGalleryState: MemoryGalleryHudSnapshot | null;
  readonly onSetCardFloating: (floating: boolean) => void;
  readonly onExitFocusLock: () => void;
  readonly onCloseVideoReader: () => void;
}

function fitCardToViewport(
  vw: number,
  vh: number,
  rawAspect: number
): { readonly width: number; readonly height: number } {
  const aspect = Math.max(0.45, Math.min(2.15, Number.isFinite(rawAspect) && rawAspect > 0 ? rawAspect : 1.33));
  const maxW = Math.min(vw * 0.9, aspect > 1.15 ? 700 : 520);
  const maxH = Math.min(vh * 0.64, 600);
  let width = maxW;
  let height = width / aspect;
  if (height > maxH) {
    height = maxH;
    width = height * aspect;
  }
  return {
    width: Math.max(220, Math.round(width)),
    height: Math.max(150, Math.round(height)),
  };
}

export function PalaceMemoryFlipCard({
  memoryGalleryState,
  onSetCardFloating,
  onExitFocusLock,
  onCloseVideoReader,
}: PalaceMemoryFlipCardProps) {
  const focusedFrame = memoryGalleryState?.focusedFrame ?? null;
  const focusedFrameId = memoryGalleryState?.focusedFrameId ?? null;
  const cardFloating = Boolean(focusedFrame && memoryGalleryState?.cardFloating);
  const videoReaderOpen = Boolean(memoryGalleryState?.videoReaderOpen && memoryGalleryState?.videoSlideDetail);
  const isFocusLocked = Boolean(focusedFrameId || videoReaderOpen);

  const [flipSession, setFlipSession] = useState<{ frameId: string | null; flipped: boolean }>({
    frameId: null,
    flipped: false,
  });
  const isFlipped = Boolean(
    cardFloating && focusedFrameId && flipSession.frameId === focusedFrameId && flipSession.flipped
  );
  const [viewport, setViewport] = useState<{ w: number; h: number }>({ w: 390, h: 800 });

  const savedScrollOffsetsRef = useRef<Record<string, number>>({});
  const textScrollRef = useRef<HTMLDivElement | null>(null);
  const pointerDownRef = useRef<{ x: number; y: number } | null>(null);
  const backdropHandledAtRef = useRef<number>(0);
  const lastFrameIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewport = () => {
      setViewport({
        w: Math.max(320, window.innerWidth || 390),
        h: Math.max(480, window.innerHeight || 800),
      });
    };
    syncViewport();
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  // Reset stored scroll offset only when closing a frame or returning card to wall frame
  useEffect(() => {
    const prevId = lastFrameIdRef.current;
    if (prevId && (prevId !== focusedFrameId || !cardFloating)) {
      delete savedScrollOffsetsRef.current[prevId];
    }
    lastFrameIdRef.current = focusedFrameId;
  }, [focusedFrameId, cardFloating]);

  // CRITICAL: Restore exact persistent scrollTop every time user flips back to Urdu back face
  useLayoutEffect(() => {
    if (!focusedFrameId || !cardFloating || !isFlipped) return;
    const savedY = savedScrollOffsetsRef.current[focusedFrameId] ?? 0;
    const apply = () => {
      if (textScrollRef.current) {
        textScrollRef.current.scrollTop = savedY;
      }
    };
    apply();
    const raf = window.requestAnimationFrame(apply);
    return () => window.cancelAnimationFrame(raf);
  }, [focusedFrameId, cardFloating, isFlipped]);

  if (!memoryGalleryState?.active || !isFocusLocked) {
    return null;
  }

  const toggleCardFlip = () => {
    setFlipSession((prev) => ({
      frameId: focusedFrameId,
      flipped: prev.frameId === focusedFrameId ? !prev.flipped : true,
    }));
  };

  const handleCloseAction = () => {
    if (focusedFrameId) {
      delete savedScrollOffsetsRef.current[focusedFrameId];
    }
    setFlipSession({ frameId: null, flipped: false });
    if (videoReaderOpen && !focusedFrameId) {
      onCloseVideoReader();
    } else {
      onExitFocusLock();
    }
  };

  const handleBackdropTap = () => {
    if (focusedFrameId) {
      delete savedScrollOffsetsRef.current[focusedFrameId];
    }
    setFlipSession({ frameId: null, flipped: false });
    if (videoReaderOpen && !focusedFrameId) {
      onCloseVideoReader();
    } else {
      onSetCardFloating(false);
    }
  };

  const dims = focusedFrame
    ? fitCardToViewport(viewport.w, viewport.h, focusedFrame.aspectRatio)
    : fitCardToViewport(viewport.w, viewport.h, 0.85);

  return (
    <>
      {/* Persistent Top-Right 48x48px Royal Cross (✕) Unlock Button inside Mobile Safe Areas */}
      <button
        type="button"
        data-memory-unlock="true"
        aria-label="Unlock focus and exit memory card"
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          handleCloseAction();
        }}
        className="qasr-romantic-pill-bright fixed z-50 flex h-[48px] w-[48px] cursor-pointer items-center justify-center rounded-full text-lg font-bold text-[#f5d684] transition-transform active:scale-95"
        style={{
          top: 'max(0.75rem, calc(var(--safe-top) + 0.5rem))',
          right: 'max(0.75rem, calc(var(--safe-right) + 0.5rem))',
        }}
      >
        ✕
      </button>

      {/* Blurred Backdrop + Centered Floating Aspect-Matched 3D Flip Card */}
      {cardFloating && focusedFrame && (
        <div
          data-focused-frame-id={focusedFrame.id}
          data-card-flipped={String(isFlipped)}
          role="dialog"
          aria-modal="true"
          aria-label={focusedFrame.titleUrdu}
          onWheel={(e) => e.stopPropagation()}
          className="fixed inset-0 z-40 flex flex-col items-center justify-center px-3"
          style={{
            paddingTop: 'max(3.75rem, calc(var(--safe-top) + 3.25rem))',
            paddingBottom: 'max(4.5rem, calc(var(--safe-bottom) + 4rem))',
            touchAction: 'none',
          }}
        >
          {/* Full-screen Accessible Blurred Scrim Button (separate sibling layer so touches near card edge never snap onto card) */}
          <button
            type="button"
            data-memory-backdrop="true"
            aria-label="Return card to wall frame"
            onPointerDown={(e) => {
              e.stopPropagation();
              pointerDownRef.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerUp={(e) => {
              e.stopPropagation();
              const down = pointerDownRef.current;
              pointerDownRef.current = null;
              if (!down) return;
              if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 10) {
                backdropHandledAtRef.current = Date.now();
                handleBackdropTap();
              }
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (Date.now() - backdropHandledAtRef.current > 350) {
                handleBackdropTap();
              }
            }}
            className="absolute inset-0 h-full w-full cursor-pointer border-0 p-0"
            style={{
              backgroundColor: 'rgba(18, 6, 12, 0.56)',
              backdropFilter: 'blur(10px)',
              WebkitBackdropFilter: 'blur(10px)',
            }}
          />
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 flex flex-col items-center gap-3"
            style={{
              perspective: '1400px',
              animation: 'qasr-card-emerge 0.38s cubic-bezier(0.22, 1, 0.36, 1) forwards',
            }}
          >
            {/* 3D Two-Sided Flipping Card */}
            <div
              data-memory-flip-card="true"
              data-flipped={String(isFlipped)}
              tabIndex={0}
              role="button"
              aria-label={
                isFlipped
                  ? `${focusedFrame.titleUrdu} — تصویر دیکھنے کے لیے ٹیپ کریں`
                  : `${focusedFrame.titleUrdu} — پڑھنے کے لیے کارڈ پر ٹیپ کریں`
              }
              onPointerDown={(e) => {
                e.stopPropagation();
                pointerDownRef.current = { x: e.clientX, y: e.clientY };
              }}
              onPointerUp={(e) => {
                e.stopPropagation();
                const down = pointerDownRef.current;
                pointerDownRef.current = null;
                if (!down) return;
                const moveDist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
                if (moveDist < 8) {
                  toggleCardFlip();
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  toggleCardFlip();
                } else if (e.key === 'Escape') {
                  handleCloseAction();
                }
              }}
              style={{
                width: `${dims.width}px`,
                height: `${dims.height}px`,
                transformStyle: 'preserve-3d',
                transform: isFlipped ? 'rotateY(180deg)' : 'rotateY(0deg)',
                transition: 'transform 0.55s cubic-bezier(0.22, 1, 0.36, 1)',
                cursor: 'pointer',
                position: 'relative',
              }}
            >
              {/* FRONT FACE: Exact Aspect-Matched Uncropped Photograph */}
              <div
                data-card-face="front"
                className="absolute inset-0 overflow-hidden rounded-2xl p-1.5"
                style={{
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  background: 'linear-gradient(145deg, #d7b25a 0%, #8a641b 48%, #f3d789 100%)',
                  boxShadow:
                    '0 22px 54px rgba(10, 2, 6, 0.72), 0 0 0 1px rgba(255, 226, 158, 0.52)',
                }}
              >
                <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl border border-[#5e1024]/55 bg-[#12070c]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={focusedFrame.imageUrl}
                    alt={focusedFrame.titleUrdu}
                    draggable={false}
                    className="h-full w-full select-none object-contain"
                  />
                </div>
              </div>

              {/* BACK FACE: Warm Ivory Parchment + Mughal Filigree + Scrollable High-Contrast Urdu */}
              <div
                data-card-face="back"
                className="absolute inset-0 flex flex-col overflow-hidden rounded-2xl p-2"
                style={{
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: 'rotateY(180deg)',
                  background: 'linear-gradient(160deg, #e5c372 0%, #b58833 55%, #f2d58a 100%)',
                  boxShadow:
                    '0 22px 54px rgba(10, 2, 6, 0.72), 0 0 0 1px rgba(255, 226, 158, 0.52)',
                }}
              >
                <div
                  className="flex h-full w-full flex-col overflow-hidden rounded-xl border border-[#b88934]/70 px-3 py-2.5 sm:px-4 sm:py-3"
                  style={{
                    backgroundColor: '#fdfaf3',
                    boxShadow: 'inset 0 0 0 1px rgba(184, 137, 52, 0.35)',
                  }}
                >
                  {/* Compact Royal Header */}
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-b border-[#d6b36a]/55 pb-2">
                    <span className="rounded-full border border-[#6e0b22]/25 bg-[#6e0b22]/8 px-2.5 py-0.5 text-[11px] font-medium text-[#6e0b22]">
                      <NastaleeqText as="span">تصویر دیکھنے کے لیے ٹیپ کریں</NastaleeqText>
                    </span>
                    <div className="min-w-0 text-right" dir="rtl">
                      {focusedFrame.dateUrdu && (
                        <NastaleeqText
                          as="div"
                          className="text-xs font-semibold text-[#8c1d35]"
                          style={{ lineHeight: 1.5 }}
                        >
                          {focusedFrame.dateUrdu}
                        </NastaleeqText>
                      )}
                      <NastaleeqText
                        as="h3"
                        className="text-base font-bold text-[#6e0b22] sm:text-lg"
                        style={{ lineHeight: 1.7 }}
                      >
                        {focusedFrame.titleUrdu}
                      </NastaleeqText>
                    </div>
                  </div>

                  {/* Scrollable RTL Urdu Reading Container (Persistent scrollTop preserved across flips) */}
                  <div
                    ref={textScrollRef}
                    data-memory-card-scroll="true"
                    dir="rtl"
                    onScroll={(e) => {
                      savedScrollOffsetsRef.current[focusedFrame.id] =
                        e.currentTarget.scrollTop;
                    }}
                    onWheel={(e) => e.stopPropagation()}
                    className="mt-2 min-h-0 flex-1 overflow-y-auto pl-1 pr-0.5 text-right"
                    style={{
                      touchAction: 'pan-y',
                      overscrollBehavior: 'contain',
                      WebkitOverflowScrolling: 'touch',
                    }}
                  >
                    <NastaleeqText
                      as="p"
                      className="text-sm font-normal text-[#0d0604] sm:text-base"
                      style={{ lineHeight: 1.95 }}
                    >
                      {focusedFrame.storyUrdu}
                    </NastaleeqText>
                    {focusedFrame.shayariUrdu && (
                      <div className="mt-3 border-t border-[#d6b36a]/55 pt-2.5">
                        <NastaleeqText
                          as="p"
                          className="whitespace-pre-line text-sm font-semibold text-[#3b0916] sm:text-base"
                          style={{ lineHeight: 2.0 }}
                        >
                          {focusedFrame.shayariUrdu}
                        </NastaleeqText>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Sleek Prompt Pill Beneath Card */}
            <div
              data-memory-flip-hint="true"
              className="qasr-romantic-pill-bright pointer-events-none flex min-h-[40px] items-center gap-2 rounded-full px-4 py-1.5 text-[#f5d684]"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" aria-hidden="true">
                <path
                  d="M4 12C4 7.58 7.58 4 12 4C15.2 4 17.95 5.88 19.24 8.6M20 4V9H15M20 12C20 16.42 16.42 20 12 20C8.8 20 6.05 18.12 4.76 15.4M4 20V15H9"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <NastaleeqText as="span" goldGlow className="text-xs font-semibold sm:text-sm">
                {isFlipped ? 'تصویر دیکھنے کے لیے ٹیپ کریں' : 'پڑھنے کے لیے کارڈ پر ٹیپ کریں'}
              </NastaleeqText>
            </div>
          </div>
        </div>
      )}

      {/* Focused Frame Collapsed State (User tapped blurred backdrop; Focus Lock stays active until ✕) */}
      {!cardFloating && focusedFrame && (
        <div
          className="pointer-events-none fixed inset-x-0 z-30 flex justify-center px-4"
          style={{ bottom: 'max(1rem, calc(var(--safe-bottom) + 0.85rem))' }}
        >
          <button
            type="button"
            data-memory-reopen-card="true"
            onPointerDown={(e) => e.stopPropagation()}
            onPointerUp={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onSetCardFloating(true);
            }}
            className="pointer-events-auto qasr-romantic-pill-bright flex min-h-[44px] cursor-pointer items-center justify-center rounded-full px-5 py-1.5 text-[#f5d684] active:scale-95"
          >
            <NastaleeqText as="span" goldGlow className="text-xs font-semibold sm:text-sm">
              یاد پڑھنے کے لیے فریم پر دوبارہ ٹیپ کریں
            </NastaleeqText>
          </button>
        </div>
      )}

      {/* 4th-Wall Memory Video Caption / Story Reader Card */}
      {videoReaderOpen && memoryGalleryState.videoSlideDetail && !cardFloating && (
        <div
          data-memory-backdrop="true"
          data-memory-video-reader="true"
          role="dialog"
          aria-modal="true"
          aria-label={memoryGalleryState.videoSlideDetail.titleUrdu}
          onWheel={(e) => e.stopPropagation()}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              e.stopPropagation();
              onCloseVideoReader();
            }
          }}
          className="fixed inset-0 z-40 flex items-center justify-center px-4"
          style={{
            backgroundColor: 'rgba(18, 6, 12, 0.56)',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
            paddingTop: 'max(4rem, calc(var(--safe-top) + 3.5rem))',
            paddingBottom: 'max(4.5rem, calc(var(--safe-bottom) + 4rem))',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[68dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl p-2"
            style={{
              background: 'linear-gradient(160deg, #e5c372 0%, #b58833 55%, #f2d58a 100%)',
              boxShadow: '0 22px 54px rgba(10, 2, 6, 0.72)',
            }}
          >
            <div
              className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-[#b88934]/70 px-4 py-3 text-right"
              dir="rtl"
              style={{ backgroundColor: '#fdfaf3' }}
            >
              <NastaleeqText
                as="h3"
                className="shrink-0 border-b border-[#d6b36a]/55 pb-2 text-lg font-bold text-[#6e0b22]"
                style={{ lineHeight: 1.75 }}
              >
                {memoryGalleryState.videoSlideDetail.titleUrdu}
              </NastaleeqText>
              <div
                onWheel={(e) => e.stopPropagation()}
                className="mt-2 min-h-0 flex-1 overflow-y-auto pl-1"
                style={{ touchAction: 'pan-y', overscrollBehavior: 'contain' }}
              >
                <NastaleeqText
                  as="p"
                  className="text-sm text-[#0d0604] sm:text-base"
                  style={{ lineHeight: 1.95 }}
                >
                  {memoryGalleryState.videoSlideDetail.storyUrdu}
                </NastaleeqText>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
