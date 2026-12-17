'use client';

import { useEffect, useRef } from 'react';
import {
  STARGAZING_WISH_SAVE_LABEL_URDU,
  type StargazingHudSnapshot,
} from '@core/contracts/stargazing-room';
import { NastaleeqText } from '@shared/typography/NastaleeqText';

export interface StargazingWishLetterOverlayProps {
  readonly stargazingState: StargazingHudSnapshot | null;
  readonly onChangeWishText: (wishText: string) => void;
  readonly onSaveWish: (wishText: string) => void;
  readonly onClose: () => void;
}

const URDU_RTL_REGEX = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

/**
 * Continuous Focus-Lock antique deckled-edge wish parchment overlay:
 * - Lifts smoothly (~0.55s) from projected 3D desk coordinates into editing Focus-Lock
 * - Zero modern SaaS input borders or boxes; native hidden `<textarea>` opens mobile keyboard cleanly
 * - `"محفوظ کریں"` triggers one unbroken continuous sequence:
 *   horizontal paper curl/roll (`0.65s`) -> crimson & gold silk ribbon + bow & wax seal (`0.45s`)
 *   -> smooth handoff to identical 3D cylindrical scroll flying out through right-side balcony French doors
 */
export function StargazingWishLetterOverlay({
  stargazingState,
  onChangeWishText,
  onSaveWish,
  onClose,
}: StargazingWishLetterOverlayProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const phase = stargazingState?.letterPhase ?? 'on_table';
  const isOpen = Boolean(stargazingState?.active && stargazingState.letterOpen);
  const text = stargazingState?.wishText ?? '';
  const isRtl = text.trim().length === 0 || URDU_RTL_REGEX.test(text);

  const isLifting = phase === 'lifting';
  const isHandingOffTo3D =
    phase === 'rolling' ||
    phase === 'tying_ribbon' ||
    phase === 'door_opening' ||
    phase === 'flying' ||
    phase === 'sent';

  useEffect(() => {
    if (!isOpen || isHandingOffTo3D) return;
    const t = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 60);
    return () => window.clearTimeout(t);
  }, [isOpen, isHandingOffTo3D]);

  if (!isOpen) return null;

  const anchor = stargazingState?.tableLetterScreenAnchor ?? { xPct: 44, yPct: 62 };
  const liftOffsetX = isLifting ? `${anchor.xPct - 50}vw` : '0vw';
  const liftOffsetY = isLifting ? `${anchor.yPct - 50}vh` : '0vh';

  const sheetTransform = isLifting
    ? `translate(${liftOffsetX}, ${liftOffsetY}) scale(0.24) rotateX(48deg)`
    : isHandingOffTo3D
      ? 'translate(0, 0) scale(0.84)'
      : 'translate(0, 0) scale(1)';

  const focusEditor = () => {
    if (phase === 'editing' || phase === 'lifting') {
      textareaRef.current?.focus();
    }
  };

  return (
    <div
      data-stargazing-letter-overlay="true"
      data-letter-phase={phase}
      className={`pointer-events-auto fixed inset-0 z-30 flex flex-col items-center justify-center px-4 py-6 transition-all duration-300 ${
        isHandingOffTo3D ? 'bg-transparent backdrop-blur-none opacity-0 pointer-events-none' : 'bg-[#060914]/68 backdrop-blur-md opacity-100'
      }`}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === e.currentTarget && !stargazingState?.wishLetterSent) {
          onClose();
        }
      }}
    >
      {/* Top-right dismiss (hidden once sealed/sending begins) */}
      {!stargazingState?.wishLetterSent && (
        <button
          type="button"
          data-stargazing-letter-close="true"
          aria-label="Close wish letter"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="absolute right-4 top-4 flex h-[42px] w-[42px] cursor-pointer items-center justify-center rounded-full border border-[#d4af37]/45 bg-[#120d0a]/80 text-base text-[#f5d684] shadow-lg active:scale-95"
        >
          ✕
        </button>
      )}

      {/* Continuous Parchment Sheet -> Horizontal Scroll Cylinder -> Crimson & Gold Ribbon */}
      <div className="relative flex items-center justify-center">
        <div
          role="textbox"
          aria-label="Write your wish on the parchment"
          onClick={(e) => {
            e.stopPropagation();
            focusEditor();
          }}
          className="relative w-full max-w-[430px] cursor-text overflow-hidden rounded-[22px] border border-[#b98a42]/65 px-7 py-8 shadow-[0_24px_70px_rgba(0,0,0,0.72),inset_0_0_46px_rgba(148,98,38,0.34)] transition-all duration-[850ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            background: 'radial-gradient(circle at 48% 42%, #faf0d7 0%, #eed9b2 64%, #d3b27e 100%)',
            minWidth: '300px',
            minHeight: '310px',
            transform: sheetTransform,
            transformOrigin: 'center center',
          }}
        >
          {/* Aged Gold Filigree Hairline Inner Frame */}
          <div className="pointer-events-none absolute inset-3 rounded-[15px] border border-[#8e6126]/35" />
          <div className="pointer-events-none absolute inset-4 rounded-[12px] border border-[#b8863d]/20" />

          {/* Parchment Calligraphy Header */}
          <div
            className={`relative mb-4 text-center transition-opacity duration-300 ${
              isHandingOffTo3D ? 'opacity-0' : 'opacity-100'
            }`}
          >
            <NastaleeqText
              as="p"
              className="text-base font-semibold text-[#5a3614]/85"
            >
              آسمان کے نام ایک تمنا
            </NastaleeqText>
            <div className="mx-auto mt-1 h-[1px] w-28 bg-gradient-to-r from-transparent via-[#8f5e24]/55 to-transparent" />
          </div>

          {/* Translucent Hidden Native Textarea for Keyboard Focus Without Input Box Chrome */}
          <textarea
            ref={textareaRef}
            data-stargazing-wish-input="true"
            inputMode="text"
            readOnly={Boolean(stargazingState?.wishLetterSent)}
            value={text}
            maxLength={280}
            onChange={(e) => onChangeWishText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !stargazingState?.wishLetterSent) {
                e.stopPropagation();
                onClose();
              }
            }}
            aria-label="Wish parchment text"
            className="absolute inset-0 z-10 h-full w-full resize-none bg-transparent opacity-[0.01] outline-none"
          />

          {/* Handwritten Calligraphic Text Rendering + Blinking Golden Nib Cursor */}
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className={`pointer-events-none relative min-h-[168px] whitespace-pre-wrap break-words leading-[2.35] text-[#2e1808] transition-opacity duration-300 ${
              isHandingOffTo3D ? 'opacity-0' : 'opacity-100'
            } ${
              isRtl
                ? 'text-right text-[1.18rem]'
                : 'font-serif text-left text-[1.06rem] italic tracking-wide'
            }`}
            style={{
              fontFamily: isRtl
                ? '"Jameel Noori Nastaleeq", "Noto Nastaliq Urdu", var(--font-nastaliq), serif'
                : 'Georgia, "Times New Roman", serif',
              backgroundImage:
                'repeating-linear-gradient(to bottom, transparent 0px, transparent 39px, rgba(138, 92, 42, 0.14) 39px, rgba(138, 92, 42, 0.14) 40px)',
            }}
          >
            {text.length > 0 ? (
              <>
                <span>{text}</span>
                <span
                  aria-hidden="true"
                  className="mx-0.5 inline-block h-[1.1em] w-[2.5px] animate-pulse rounded-full bg-[#b9821f] align-middle shadow-[0_0_8px_rgba(212,165,45,0.85)]"
                />
              </>
            ) : (
              <span className="text-[#694420]/55">
                یہاں اپنی دل کی دعا یا تمنا تحریر کیجیے...
                <span
                  aria-hidden="true"
                  className="mx-1 inline-block h-[1.1em] w-[2.5px] animate-pulse rounded-full bg-[#b9821f] align-middle shadow-[0_0_8px_rgba(212,165,45,0.85)]"
                />
              </span>
            )}
          </div>
        </div>
      </div>

      {/* External Royal Save & Seal Button Cleanly Below Parchment */}
      {!stargazingState?.wishLetterSent && (
        <button
          type="button"
          data-stargazing-save-wish="true"
          onClick={(e) => {
            e.stopPropagation();
            textareaRef.current?.blur();
            onSaveWish(text);
          }}
          className="qasr-romantic-pill-bright mt-5 flex h-[48px] min-w-[168px] cursor-pointer items-center justify-center rounded-full border border-[#e7be62]/70 px-8 text-base font-semibold text-[#ffe8a6] shadow-[0_10px_30px_rgba(0,0,0,0.55)] active:scale-95"
        >
          <NastaleeqText as="span" goldGlow>
            {STARGAZING_WISH_SAVE_LABEL_URDU}
          </NastaleeqText>
        </button>
      )}
    </div>
  );
}
