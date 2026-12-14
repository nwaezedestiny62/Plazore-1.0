export type HeroSlide = {
  id: string;
  image: string;
  kicker: string;
  headline: string;
  subheadline: string;
  ctaLabel: string;
};

export const HERO_SLIDES: HeroSlide[] = [
  {
    id: "welcome",
    image: "/hero/welcome.jpg",
    kicker: "PLAZORE",
    headline: "Shopping and Earning evolved.",
    subheadline:
      "Explore the Plazore Showroom — products, sellers, and discoveries worth seeing.",
    ctaLabel: "Explore the Showroom",
  },
  {
    id: "summer",
    image: "/hero/summer-poster.jpg",
    kicker: "SEASON",
    headline: "Light, considered",
    subheadline: "Warm tones and calm silhouettes for unhurried days.",
    ctaLabel: "Browse the edit",
  },
  {
    id: "featured-seller",
    image: "/hero/featured-seller.jpg",
    kicker: "MAKERS",
    headline: "Stores worth lingering in",
    subheadline:
      "Independent storefronts built with care — open them, stay a while.",
    ctaLabel: "Visit makers",
  },
  {
    id: "christmas",
    image: "/hero/christmas-poster.jpg",
    kicker: "GIFTS",
    headline: "Chosen, not rushed",
    subheadline: "Thoughtful pieces for the people who matter.",
    ctaLabel: "Explore gifts",
  },
  {
    id: "new-arrivals",
    image: "/hero/new-arrivals.jpg",
    kicker: "ARRIVALS",
    headline: "Just placed",
    subheadline: "New work on the floor. Same calm pace.",
    ctaLabel: "See what's new",
  },
];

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
