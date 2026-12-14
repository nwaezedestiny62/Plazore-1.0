"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import type { HeroSlide } from "@/lib/heroCampaigns";
import { HERO_SLIDES } from "@/lib/heroCampaigns";

const HOLD_MS = 7200;
const FADE_MS = 1100;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const FALLBACK_IMG = "/hero/welcome.png";

function SafeHeroImg({
  src,
  live,
}: {
  src: string;
  live: boolean;
}) {
  const [url, setUrl] = useState(src || FALLBACK_IMG);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setUrl(src || FALLBACK_IMG);
    setFailed(false);
  }, [src]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={failed ? FALLBACK_IMG : url}
      alt=""
      decoding="async"
      draggable={false}
      className="absolute inset-0 h-full w-full object-cover"
      style={{
        transform: live ? "scale(1.07)" : "scale(1)",
        transition: live
          ? `transform ${HOLD_MS + FADE_MS}ms linear`
          : "transform 0ms",
        willChange: "transform",
      }}
      onError={() => {
        if (!failed) setFailed(true);
      }}
    />
  );
}

type Props = {
  slides: HeroSlide[];
  onEnterShowroom: () => void;
};

export function HeroStage({ slides: rawSlides, onEnterShowroom }: Props) {
  const slides = rawSlides?.length > 0 ? rawSlides : HERO_SLIDES;
  const count = slides.length;
  const [index, setIndex] = useState(0);
  const [ready, setReady] = useState(false);
  const [paused, setPaused] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const goTo = useCallback(
    (next: number) => {
      if (count < 2) return;
      setIndex(((next % count) + count) % count);
    },
    [count],
  );

  useEffect(() => {
    setReady(true);
    slides.forEach((s) => {
      if (!s.image) return;
      const img = new window.Image();
      img.src = s.image;
    });
  }, [slides]);

  useEffect(() => {
    if (!ready || count < 2 || paused) return;
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setIndex((i) => (i + 1) % count);
    }, HOLD_MS);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [ready, count, paused, index]);

  const current = slides[index] || HERO_SLIDES[0];

  return (
    <section
      className="relative h-dvh min-h-[560px] overflow-hidden bg-[#05070B]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {slides.map((s, i) => {
        const live = i === index;
        return (
          <div
            key={s.id}
            className="absolute inset-0"
            style={{
              opacity: live ? 1 : 0,
              transition: ready ? `opacity ${FADE_MS}ms ${EASE}` : "none",
              zIndex: live ? 1 : 0,
              willChange: "opacity",
            }}
            aria-hidden={!live}
          >
            <SafeHeroImg src={s.image} live={live && ready} />
          </div>
        );
      })}

      {/* Color that blends into the photograph — never a solid slab */}
      <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-r from-[#05070B]/88 via-[#05070B]/45 to-[#05070B]/10" />
      <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-t from-[#05070B] via-[#05070B]/25 to-transparent" />
      <div
        className="pointer-events-none absolute inset-0 z-[2] mix-blend-soft-light opacity-70"
        style={{
          background:
            "linear-gradient(115deg, rgba(0,229,117,0.28) 0%, rgba(8,20,28,0) 42%, rgba(43,109,232,0.22) 100%)",
        }}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-32 bg-gradient-to-b from-black/45 to-transparent" />

      <div className="relative z-10 flex h-full flex-col justify-end px-5 pb-24 pt-28 sm:px-8 sm:pb-28 md:justify-center md:px-16 md:pb-0 lg:px-24">
        <div
          key={current.id}
          className="max-w-[20rem] sm:max-w-[28rem] md:max-w-[36rem]"
        >
          <p className="plazore-kicker text-[10px] font-semibold tracking-[0.42em] text-[#7DFFC6] sm:text-[11px]">
            {current.kicker}
          </p>
          <h1 className="plazore-headline mt-3 font-display font-medium leading-[0.98] tracking-[-0.03em] text-white text-[clamp(2.15rem,6.2vw,5.1rem)]">
            {current.headline}
          </h1>
          <p className="plazore-sub mt-4 max-w-md text-[13px] leading-relaxed text-white/70 sm:text-[15px] md:text-[16px]">
            {current.subheadline}
          </p>
          <button
            type="button"
            onClick={onEnterShowroom}
            className="plazore-cta mt-7 inline-flex items-center px-6 py-3 text-[11px] font-semibold tracking-[0.2em] uppercase text-white transition duration-500 hover:brightness-110 active:translate-y-px sm:px-7 sm:py-3.5"
            style={{
              background:
                "linear-gradient(100deg, #06281C 0%, #0B6B45 28%, #0E4F8A 72%, #12306A 100%)",
              boxShadow:
                "0 1px 0 rgba(255,255,255,0.18) inset, 0 14px 40px rgba(0,0,0,0.35)",
              border: "1px solid rgba(125,255,198,0.28)",
            }}
          >
            {current.ctaLabel}
          </button>
        </div>
      </div>

      {count > 1 ? (
        <div className="absolute right-3 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-2.5 sm:right-6 md:right-10">
          <button
            type="button"
            onClick={() => goTo(index - 1)}
            aria-label="Previous slide"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/35 text-white/85 backdrop-blur-md transition duration-300 hover:border-white/40 hover:bg-black/55 hover:text-white active:scale-95 sm:h-12 sm:w-12"
          >
            <ChevronLeft className="h-4 w-4 sm:h-[18px] sm:w-[18px]" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => goTo(index + 1)}
            aria-label="Next slide"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/35 text-white/85 backdrop-blur-md transition duration-300 hover:border-white/40 hover:bg-black/55 hover:text-white active:scale-95 sm:h-12 sm:w-12"
          >
            <ChevronRight className="h-4 w-4 sm:h-[18px] sm:w-[18px]" strokeWidth={1.6} />
          </button>
        </div>
      ) : null}

      {count > 1 ? (
        <div className="absolute bottom-20 left-5 z-20 flex items-center gap-1.5 sm:bottom-24 sm:left-8 md:bottom-10 md:left-16 lg:left-24">
          {slides.map((s, i) => (
            <button
              key={s.id}
              type="button"
              aria-label={s.kicker}
              onClick={() => goTo(i)}
              className={`h-[2px] transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                i === index ? "w-10 bg-[#00E575]" : "w-4 bg-white/30 hover:bg-white/55"
              }`}
            />
          ))}
        </div>
      ) : null}

      <button
        type="button"
        onClick={onEnterShowroom}
        className="absolute bottom-5 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1 text-white/50 transition hover:text-white/90"
        aria-label="Enter showroom"
      >
        <span className="text-[9px] font-semibold tracking-[0.28em] uppercase">
          Showroom
        </span>
        <ChevronDown className="h-5 w-5 animate-bounce" strokeWidth={1.5} />
      </button>

      <style jsx>{`
        .plazore-kicker {
          animation: plazore-rise 900ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .plazore-headline {
          animation: plazore-rise 1000ms cubic-bezier(0.22, 1, 0.36, 1) 80ms both;
        }
        .plazore-sub {
          animation: plazore-rise 1000ms cubic-bezier(0.22, 1, 0.36, 1) 160ms both;
        }
        .plazore-cta {
          animation: plazore-rise 1000ms cubic-bezier(0.22, 1, 0.36, 1) 240ms both;
        }
        @keyframes plazore-rise {
          from {
            opacity: 0;
            transform: translate3d(0, 18px, 0);
          }
          to {
            opacity: 1;
            transform: translate3d(0, 0, 0);
          }
        }
      `}</style>
    </section>
  );
}
