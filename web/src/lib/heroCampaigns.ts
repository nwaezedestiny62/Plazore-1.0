export type HeroSlide = {
  id: string;
  image: string;
  kicker: string;
  headline: string;
  subheadline: string;
  ctaLabel: string;
};

/**
 * Coded fallback deck (used when admin master toggle is OFF
 * for slots 2, 3, 5, 6, 7).
 * Slots 1 & 4 stay adaptive on the server — these entries
 * are only used as last-resort static fallbacks.
 */
export const HERO_SLIDES: HeroSlide[] = [
  {
    id: "welcome",
    image: "/hero/welcome.jpg",
    kicker: "PLAZORE",
    headline: "There's More to Shopping.",
    subheadline:
      "Discover products, explore businesses, make smarter buying decisions, and experience a digital mall built to take commerce further.",
    ctaLabel: "Explore the Showroom",
  },
  {
    id: "summer",
    image: "/hero/summer-poster.jpg",
    kicker: "DISCOVERY",
    headline: "Look Beyond the Usual.",
    subheadline:
      "You might come looking for one thing and leave with something even better. Explore products and discoveries across Plazore.",
    ctaLabel: "Start Discovering",
  },
  {
    id: "featured-seller",
    image: "/hero/featured-seller.jpg",
    kicker: "FOR BUSINESSES",
    headline: "Your Business. More Eyes.",
    subheadline:
      "Give your products another place to be discovered. Connect with potential customers and grow your business presence on Plazore.",
    ctaLabel: "Explore Sellers",
  },
  {
    id: "christmas",
    image: "/hero/christmas-poster.jpg",
    kicker: "PLAZORE AI",
    headline: "Know Before You Buy.",
    subheadline:
      "Seeing a product is one thing. Understanding what you're considering is another. Make more informed purchasing decisions with Plazore AI.",
    ctaLabel: "Discover Plazore AI",
  },
  {
    id: "new-arrivals",
    image: "/hero/new-arrivals.jpg",
    kicker: "THE EXPERIENCE",
    headline: "Found It. Now What?",
    subheadline:
      "Move from discovering products to making purchases and following your order through delivery. Commerce, connected from start to finish.",
    ctaLabel: "Experience Plazore",
  },
  // NEW admin-capable slots (fallback content when toggle is OFF)
  {
  id: "makers-edit",
  image: "/hero/featured.jpg",
  kicker: "A WORLD OF BUSINESSES",
  headline: "Small Names. Big Ambitions.",
  subheadline:
    "From emerging brands to businesses already making their mark, Plazore brings different ambitions, industries, and enterprises into one marketplace.",
  ctaLabel: "Explore the Marketplace",
},
  {
  id: "quiet-finds",
  image: "/hero/summer.jpg",
  kicker: "EVERYDAY LIVING",
  headline: "Life Needs Good Finds.",
  subheadline:
    "The things you use, the things you love, and the things that make everyday life better. Bring more of what matters into reach.",
  ctaLabel: "Explore What's Available",
},
];

/** Map position (1-based) → coded fallback slide */
export function getCodedSlide(position: number): HeroSlide {
  const idx = Math.max(0, Math.min(position - 1, HERO_SLIDES.length - 1));
  return HERO_SLIDES[idx];
}

export function warmHeroImages(slides: HeroSlide[]): Promise<void> {
  if (typeof window === "undefined" || !slides?.length) return Promise.resolve();
  return Promise.all(
    slides.map(
      (s) =>
        new Promise<void>((resolve) => {
          if (!s?.image) {
            resolve();
            return;
          }
          const img = new window.Image();
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve();
          };
          const decode = () => {
            if (typeof img.decode === "function") {
              img.decode().then(finish).catch(finish);
            } else finish();
          };
          img.onload = decode;
          img.onerror = finish;
          img.decoding = "async";
          img.src = s.image;
          if (img.complete) decode();
        }),
    ),
  ).then(() => undefined);
}

if (typeof window !== "undefined") {
  void warmHeroImages(HERO_SLIDES);
}