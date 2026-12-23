"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { HERO_SLIDES, warmHeroImages, type HeroSlide } from "@/lib/heroCampaigns";

const HOLD_MS = 6800;
const FADE_MS = 1200;
const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const FALLBACK_IMG = "/hero/welcome.png";

function SafeHeroImg({ src, live }: { src: string; live: boolean }) {
  const [url, setUrl] = useState(src || FALLBACK_IMG);

  useEffect(() => {
    setUrl(src || FALLBACK_IMG);
  }, [src]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={url}
      alt=""
      decoding="async"
      draggable={false}
      className="absolute inset-0 h-full w-full object-cover"
      style={{
        transform: live ? "scale(1.06)" : "scale(1.01)",
        transition: `transform ${HOLD_MS + 400}ms linear`,
        willChange: "transform",
      }}
      onError={() => {
        if (url !== FALLBACK_IMG) setUrl(FALLBACK_IMG);
      }}
    />
  );
}

function sameDeck(a: HeroSlide[], b: HeroSlide[]) {
  if (a.length !== b.length) return false;
  return a.every(
    (s, i) =>
      s.id === b[i]?.id &&
      s.image === b[i]?.image &&
      s.headline === b[i]?.headline &&
      s.ctaAction === b[i]?.ctaAction &&
      s.ctaTarget === b[i]?.ctaTarget
  );
}

function goToBannerTarget(slide: HeroSlide, onEnterShowroom: () => void) {
  const action = String(slide.ctaAction || "scroll_showroom").trim();
  const target = String(slide.ctaTarget || "").trim();

  if (action === "product" && target) {
    window.location.href = `/product/${encodeURIComponent(target)}`;
    return;
  }

  if ((action === "seller" || action === "store") && target) {
    window.location.href = `/store/${encodeURIComponent(target)}`;
    return;
  }

  if (action === "category" && target) {
    window.location.href = `/browse?category=${encodeURIComponent(target)}`;
    return;
  }

  if (action === "search" && target) {
    window.location.href = `/browse?q=${encodeURIComponent(target)}`;
    return;
  }

  if (action === "url" && target) {
    if (target.startsWith("/") && !target.startsWith("//")) {
      window.location.href = target;
      return;
    }
    try {
      const next = new URL(target);
      if (next.protocol === "https:" || next.protocol === "http:") {
        window.location.href = next.toString();
        return;
      }
    } catch {
      /* fall through */
    }
  }

  onEnterShowroom();
}

type Props = {
  slides: HeroSlide[];
  onEnterShowroom: () => void;
};

export function HeroStage({ slides: rawSlides, onEnterShowroom }: Props) {
  const incoming = rawSlides?.length ? rawSlides : HERO_SLIDES;
  const [deck, setDeck] = useState<HeroSlide[]>(HERO_SLIDES);
  const [index, setIndex] = useState(0);
  const [epoch, setEpoch] = useState(0);
  const count = deck.length;
  const indexRef = useRef(0);

  useEffect(() => {
    indexRef.current = index;
  }, [index]);

  useEffect(() => {
    let dead = false;
    if (sameDeck(incoming, deck)) return;
    void warmHeroImages(incoming).then(() => {
      if (dead) return;
      setDeck(incoming);
      setIndex((i) => (incoming.length ? i % incoming.length : 0));
    });
    return () => {
      dead = true;
    };
  }, [incoming, deck]);

  const go = useCallback(
    (next: number) => {
      if (count < 2) return;
      const i = ((next % count) + count) % count;
      if (i === indexRef.current) return;
      setIndex(i);
      setEpoch((e) => e + 1);
    },
    [count]
  );

  useEffect(() => {
    if (count < 2) return;
    const id = window.setInterval(() => {
      setIndex((i) => (i + 1) % count);
    }, HOLD_MS);
    return () => window.clearInterval(id);
  }, [count, epoch]);

  const current = deck[index] || deck[0] || HERO_SLIDES[0];

  return (
    <section className="relative h-[100dvh] min-h-[520px] overflow-hidden bg-[#05070B]">
      {deck.map((s, i) => {
        const live = i === index;
        return (
          <div
            key={`${s.id}-${s.image}`}
            className="absolute inset-0"
            style={{
              opacity: live ? 1 : 0,
              zIndex: live ? 1 : 0,
              transition: `opacity ${FADE_MS}ms ${EASE}`,
              pointerEvents: live ? "auto" : "none",
            }}
            aria-hidden={!live}
          >
            <SafeHeroImg src={s.image} live={live} />
          </div>
        );
      })}

      <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-r from-[#05070B]/90 via-[#05070B]/42 to-transparent" />
      <div className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-t from-[#05070B] via-[#05070B]/20 to-transparent" />
      <div
        className="pointer-events-none absolute inset-0 z-[2] opacity-60 mix-blend-soft-light"
        style={{
          background:
            "linear-gradient(120deg, rgba(0,229,117,0.22) 0%, rgba(5,7,11,0) 46%, rgba(43,109,232,0.2) 100%)",
        }}
      />
      <div className="pointer-events-none absolute inset-x-0 top-0 z-[2] h-28 bg-gradient-to-b from-black/50 to-transparent sm:h-32" />

      <div className="relative z-10 flex h-full flex-col justify-end px-5 pb-[5.5rem] pt-24 sm:px-8 sm:pb-28 md:justify-center md:px-14 md:pb-16 lg:px-24">
        <div
          key={`${current.id}-${current.image}-${current.headline}`}
          className="max-w-[19rem] sm:max-w-[26rem] md:max-w-[34rem] lg:max-w-[40rem]"
        >
          <p className="cine-kicker text-[10px] font-semibold tracking-[0.42em] text-[#7DFFC6] sm:text-[11px]">
            {current.kicker}
          </p>
          <h1 className="cine-line mt-3 font-display font-medium leading-[0.98] tracking-[-0.03em] text-white text-[clamp(2rem,6vw,5rem)]">
            {current.headline}
          </h1>
          <p className="cine-sub mt-3 max-w-md text-[13px] leading-relaxed text-white/72 sm:mt-4 sm:text-[15px]">
            {current.subheadline}
          </p>
          <button
            type="button"
            onClick={() => goToBannerTarget(current, onEnterShowroom)}
            className="cine-cta mt-6 inline-flex items-center px-5 py-3 text-[11px] font-semibold tracking-[0.18em] uppercase text-white transition duration-500 hover:brightness-110 active:translate-y-px sm:mt-7 sm:px-7 sm:py-3.5"
            style={{
              background:
                "linear-gradient(100deg, #06281C 0%, #0B6B45 30%, #0E4F8A 74%, #12306A 100%)",
              boxShadow: "0 1px 0 rgba(255,255,255,0.16) inset, 0 16px 40px rgba(0,0,0,0.35)",
              border: "1px solid rgba(125,255,198,0.28)",
            }}
          >
            {current.ctaLabel}
          </button>
        </div>
      </div>

      {count > 1 ? (
        <div className="absolute right-3 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-2 sm:right-6 sm:gap-2.5 md:right-10">
          <button
            type="button"
            onClick={() => go(index - 1)}
            aria-label="Previous slide"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/40 text-white/90 backdrop-blur-md transition duration-300 hover:bg-black/60 active:scale-95 sm:h-12 sm:w-12"
          >
            <ChevronLeft className="h-4 w-4" strokeWidth={1.6} />
          </button>
          <button
            type="button"
            onClick={() => go(index + 1)}
            aria-label="Next slide"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/40 text-white/90 backdrop-blur-md transition duration-300 hover:bg-black/60 active:scale-95 sm:h-12 sm:w-12"
          >
            <ChevronRight className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>
      ) : null}

      {count > 1 ? (
        <div className="absolute bottom-[4.25rem] left-5 z-20 flex items-center gap-1.5 sm:bottom-24 sm:left-8 md:bottom-10 md:left-14 lg:left-24">
          {deck.map((s, i) => (
            <button
              key={`${s.id}-${i}`}
              type="button"
              aria-label={s.kicker}
              onClick={() => go(i)}
              className={`h-[2px] transition-all duration-700 ${
                i === index ? "w-9 bg-[#00E575]" : "w-3.5 bg-white/30"
              }`}
            />
          ))}
        </div>
      ) : null}

      <button
        type="button"
        onClick={onEnterShowroom}
        className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1 text-white/50 transition duration-300 hover:text-white/90 sm:bottom-5"
        aria-label="Enter showroom"
      >
        <span className="text-[9px] font-semibold tracking-[0.28em] uppercase">Showroom</span>
        <ChevronDown className="h-5 w-5 animate-bounce" strokeWidth={1.5} />
      </button>

      <style jsx>{`
        .cine-kicker,
        .cine-line,
        .cine-sub,
        .cine-cta {
          animation: cine-rise 980ms cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .cine-line {
          animation-delay: 70ms;
        }
        .cine-sub {
          animation-delay: 140ms;
        }
        .cine-cta {
          animation-delay: 210ms;
        }
        @keyframes cine-rise {
          from {
            opacity: 0;
            transform: translate3d(0, 14px, 0);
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