'use client';

import { useEffect, useRef, useState } from 'react';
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
 * Focus-Lock legacy antique deckled-edge parchment overlay:
 * - Zero modern SaaS input boxes or visible form borders
 * - Translucent hidden native `<textarea>` triggers mobile virtual keyboards seamlessly
 * - Renders typed calligraphy live onto aged parchment with blinking golden nib cursor
 *   and automatic RTL Nastaleeq vs LTR calligraphic serif detection
 * - External `"محفوظ کریں"` button sits cleanly outside the parchment
 */
export function StargazingWishLetterOverlay({
  stargazingState,
  onChangeWishText,
  onSaveWish,
  onClose,
}: StargazingWishLetterOverlayProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const foldTimerRef = useRef<number | null>(null);
  const [isFolding, setIsFolding] = useState(false);
  const isOpen = Boolean(stargazingState?.active && stargazingState.letterOpen);
  const text = stargazingState?.wishText ?? '';
  const isRtl = text.trim().length === 0 || URDU_RTL_REGEX.test(text);

  useEffect(() => {
    if (!isOpen) {
      if (foldTimerRef.current !== null) {
        window.clearTimeout(foldTimerRef.current);
        foldTimerRef.current = null;
      }
      return;
    }
    const t = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 60);
    return () => {
      window.clearTimeout(t);
      if (foldTimerRef.current !== null) {
        window.clearTimeout(foldTimerRef.current);
        foldTimerRef.current = null;
      }
    };
  }, [isOpen]);

  const handleClose = () => {
    if (foldTimerRef.current !== null) {
      window.clearTimeout(foldTimerRef.current);
      foldTimerRef.current = null;
    }
    setIsFolding(false);
    onClose();
  };

  if (!isOpen) return null;

  const focusEditor = () => {
    textareaRef.current?.focus();
  };

  return (
    <div
      data-stargazing-letter-overlay="true"
      className="pointer-events-auto fixed inset-0 z-30 flex flex-col items-center justify-center bg-[#060914]/72 px-4 py-6 backdrop-blur-md"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleClose();
        }
      }}
    >
      {/* Top-right dismiss */}
      <button
        type="button"
        data-stargazing-letter-close="true"
        aria-label="Close wish letter"
        onClick={(e) => {
          e.stopPropagation();
          handleClose();
        }}
        className="absolute right-4 top-4 flex h-[42px] w-[42px] cursor-pointer items-center justify-center rounded-full border border-[#d4af37]/45 bg-[#120d0a]/80 text-base text-[#f5d684] shadow-lg active:scale-95"
      >
        ✕
      </button>

      {/* Deckled Antique Illuminated Parchment Sheet */}
      <div
        role="textbox"
        aria-label="Write your wish on the parchment"
        onClick={(e) => {
          e.stopPropagation();
          if (!isFolding) {
            focusEditor();
          }
        }}
        className={`relative w-full max-w-[430px] cursor-text overflow-hidden rounded-[22px] border border-[#b98a42]/65 px-7 py-8 shadow-[0_24px_70px_rgba(0,0,0,0.72),inset_0_0_46px_rgba(148,98,38,0.34)] transition-all duration-[520ms] ease-in-out ${
          isFolding ? 'scale-x-[0.58] scale-y-[0.22] -translate-y-4 opacity-95' : 'scale-100 opacity-100'
        }`}
        style={{
          background:
            'radial-gradient(circle at 48% 42%, #faf0d7 0%, #eed9b2 64%, #d3b27e 100%)',
          minHeight: '310px',
        }}
      >
        {isFolding && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
            <div className="h-2.5 w-full bg-gradient-to-r from-[#b98a42] via-[#a8162a] to-[#b98a42] shadow-md" />
            <div className="absolute flex h-12 w-12 items-center justify-center rounded-full border-2 border-[#f2ca6b] bg-[#a8162a] text-sm font-bold text-[#ffe69a] shadow-[0_0_18px_rgba(212,175,55,0.65)]">
              رُ
            </div>
          </div>
        )}
        {/* Aged Gold Filigree Hairline Inner Frame */}
        <div className="pointer-events-none absolute inset-3 rounded-[15px] border border-[#8e6126]/35" />
        <div className="pointer-events-none absolute inset-4 rounded-[12px] border border-[#b8863d]/20" />

        {/* Parchment Calligraphy Header */}
        <div className="relative mb-4 text-center">
          <NastaleeqText
            as="p"
            className="text-base font-semibold text-[#5a3614]/85"
          >
            آسمان کے نام ایک تمنا
          </NastaleeqText>
          <div className="mx-auto mt-1 h-[1px] w-28 bg-gradient-to-r from-transparent via-[#8f5e24]/55 to-transparent" />
        </div>

        {/* Hidden Native Textarea for Direct Mobile/Desktop Input without Visual Box Chrome */}
        <textarea
          ref={textareaRef}
          data-stargazing-wish-input="true"
          inputMode="text"
          value={text}
          maxLength={280}
          onChange={(e) => onChangeWishText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              handleClose();
            }
          }}
          aria-label="Wish parchment text"
          className="absolute inset-0 h-full w-full resize-none bg-transparent opacity-[0.01] outline-none"
        />

        {/* Handwritten Parchment Lines Rendering with Blinking Golden Nib Cursor */}
        <div
          dir={isRtl ? 'rtl' : 'ltr'}
          className={`relative min-h-[168px] whitespace-pre-wrap break-words leading-[2.35] text-[#2e1808] ${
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

      {/* External Royal Save & Seal Button Below Parchment */}
      <button
        type="button"
        disabled={isFolding}
        data-stargazing-save-wish="true"
        onClick={(e) => {
          e.stopPropagation();
          if (isFolding) return;
          textareaRef.current?.blur();
          setIsFolding(true);
          foldTimerRef.current = window.setTimeout(() => {
            foldTimerRef.current = null;
            setIsFolding(false);
            onSaveWish(text);
          }, 520);
        }}
        className="qasr-romantic-pill-bright mt-5 flex h-[48px] min-w-[168px] cursor-pointer items-center justify-center rounded-full border border-[#e7be62]/70 px-8 text-base font-semibold text-[#ffe8a6] shadow-[0_10px_30px_rgba(0,0,0,0.55)] active:scale-95 disabled:opacity-80"
      >
        <NastaleeqText as="span" goldGlow>
          {STARGAZING_WISH_SAVE_LABEL_URDU}
        </NastaleeqText>
      </button>
    </div>
  );
}
