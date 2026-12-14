"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import type { HeroSlide } from "@/lib/heroCampaigns";
import { HERO_SLIDES } from "@/lib/heroCampaigns";

const HOLD_MS = 6500;
const SLIDE_MS = 780;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const FALLBACK_IMG = "/hero/welcome.png";

function SafeHeroImg({ src }: { src: string }) {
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

  return (
    <section
      className="relative h-dvh min-h-[560px] overflow-hidden bg-[#090B0F]"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div
        className="absolute inset-0 flex h-full"
        style={{
          width: `${Math.max(count, 1) * 100}%`,
          transform: `translate3d(-${(index * 100) / Math.max(count, 1)}%, 0, 0)`,
          transition: ready ? `transform ${SLIDE_MS}ms ${EASE}` : "none",
          willChange: "transform",
        }}
      >
        {slides.map((s) => (
          <div
            key={s.id}
            className="relative h-full shrink-0"
            style={{ width: `${100 / Math.max(count, 1)}%` }}
          >
            <SafeHeroImg src={s.image} />
            <div className="pointer-events-none absolute inset-0 bg-[#0a1220]/35" />

            {/* Diagonal Plazore slab — green into blue */}
            <div
              className="pointer-events-none absolute inset-y-0 left-0 w-[58%] md:w-[46%]"
              style={{
                background:
                  "linear-gradient(160deg, rgba(0,229,117,0.92) 0%, rgba(14,160,140,0.88) 28%, rgba(32,92,210,0.92) 62%, rgba(37,78,196,0.94) 100%)",
                clipPath: "polygon(0 0, 78% 0, 100% 100%, 0 100%)",
              }}
            />

            <div className="relative z-10 flex h-full flex-col justify-center px-6 sm:px-10 md:px-16 lg:px-24">
              <div className="max-w-[16rem] sm:max-w-[22rem] md:max-w-[28rem] lg:max-w-[34rem]">
                <h1 className="font-display font-semibold leading-[0.92] tracking-[-0.03em] text-white text-[clamp(2.6rem,6.4vw,5.6rem)]">
                  {s.headline}
                </h1>
                {s.subheadline ? (
                  <p className="mt-4 max-w-md text-[13px] leading-relaxed text-white/80 sm:text-[15px]">
                    {s.subheadline}
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={onEnterShowroom}
                  className="pointer-events-auto mt-8 inline-flex items-center px-6 py-3.5 text-[11px] font-semibold tracking-[0.22em] uppercase text-white transition duration-300 hover:brightness-110 active:translate-y-px sm:px-7"
                  style={{
                    background:
                      "linear-gradient(100deg, #3B82F6 0%, #2B6DE8 42%, #14C98A 100%)",
                    boxShadow:
                      "0 1px 0 rgba(255,255,255,0.28) inset, 0 10px 24px rgba(20,80,180,0.28)",
                  }}
                >
                  {s.ctaLabel}
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {count > 1 ? (
        <div className="absolute right-4 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-3 sm:right-8 md:right-12">
          <button
            type="button"
            onClick={() => goTo(index - 1)}
            aria-label="Previous slide"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/18 text-white/90 backdrop-blur-md transition duration-300 hover:bg-white/30 hover:text-white active:scale-95 sm:h-12 sm:w-12"
          >
            <ChevronLeft className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => goTo(index + 1)}
            aria-label="Next slide"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/18 text-white/90 backdrop-blur-md transition duration-300 hover:bg-white/30 hover:text-white active:scale-95 sm:h-12 sm:w-12"
          >
            <ChevronRight className="h-[18px] w-[18px]" strokeWidth={1.75} />
          </button>
        </div>
      ) : null}

      <button
        type="button"
        onClick={onEnterShowroom}
        className="absolute bottom-6 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1 text-white/55 transition hover:text-white/90"
        aria-label="Enter showroom"
      >
        <span className="text-[9px] font-semibold tracking-[0.28em] uppercase">
          Showroom
        </span>
        <ChevronDown className="h-5 w-5 animate-bounce" strokeWidth={1.5} />
      </button>
    </section>
  );
}
