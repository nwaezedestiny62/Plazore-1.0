/**
 * Plazore Hero Banner personalization
 *
 * RULES:
 * - Slots 1 & 4 = always adaptive. Never depend on the admin toggle.
 * - Slots 2, 3, 5, 6, 7 = admin when the master toggle is ON, coded slides when OFF.
 * - Guests, and signed-in users with no real showroom activity, stay on the coded slides.
 * - Real activity = open, cart, wishlist, purchase, search. Impressions do not count.
 * - One signal owns the slide: product, store, category, or search.
 *   Headline, image, and CTA all follow that same signal.
 * - A real banner holds for 2 hours.
 */

import crypto from "crypto";
import Product from "../models/Products.js";
import ShowroomEvent from "../models/ShowroomEvent.js";
import HeroBanner from "../models/HeroBanner.js";
import PersonalizedBannerState from "../models/PersonalizedBannerState.js";
import User from "../models/User.js";

export const BANNER_CYCLE_MS = 1000 * 60 * 60 * 2;
const MIN_BEHAVIORAL_SCORE = 2.5;
const MASTER_TOGGLE_POSITION = 0;
const REAL_ACTIVITY = ["open", "cart", "wishlist", "purchase", "search"] as const;

const CODED_FALLBACKS: Record<
  number,
  { imageUrl: string; headline: string; subheadline: string; ctaLabel: string; kicker: string }
> = {
  1: {
    imageUrl: "/hero/welcome.jpg",
    headline: "There's More to Shopping.",
    subheadline:
      "Discover products, explore businesses, make smarter buying decisions, and experience a digital mall built to take commerce further.",
    ctaLabel: "Explore the Showroom",
    kicker: "PLAZORE",
  },
  2: {
    imageUrl: "/hero/summer-poster.jpg",
    headline: "Look Beyond the Usual.",
    subheadline:
      "You might come looking for one thing and leave with something even better. Explore products and discoveries across Plazore.",
    ctaLabel: "Start Discovering",
    kicker: "DISCOVERY",
  },
  3: {
    imageUrl: "/hero/featured-seller.jpg",
    headline: "Your Business. More Eyes.",
    subheadline:
      "Give your products another place to be discovered. Connect with potential customers and grow your business presence on Plazore.",
    ctaLabel: "Explore Sellers",
    kicker: "FOR BUSINESSES",
  },
  4: {
    imageUrl: "/hero/christmas-poster.jpg",
    headline: "Know Before You Buy.",
    subheadline:
      "Seeing a product is one thing. Understanding what you're considering is another. Make more informed purchasing decisions with Plazore AI.",
    ctaLabel: "Discover Plazore AI",
    kicker: "PLAZORE AI",
  },
  5: {
    imageUrl: "/hero/new-arrivals.jpg",
    headline: "Found It. Now What?",
    subheadline:
      "Move from discovering products to making purchases and following your order through delivery. Commerce, connected from start to finish.",
    ctaLabel: "Experience Plazore",
    kicker: "THE EXPERIENCE",
  },
  6: {
    imageUrl: "/hero/featured.jpg",
    headline: "Small Names. Big Ambitions.",
    subheadline:
      "From emerging brands to businesses already making their mark, Plazore brings different ambitions, industries, and enterprises into one marketplace.",
    ctaLabel: "Explore the Marketplace",
    kicker: "A WORLD OF BUSINESSES",
  },
  7: {
    imageUrl: "/hero/summer.jpg",
    headline: "Life Needs Good Finds.",
    subheadline:
      "The things you use, the things you love, and the things that make everyday life better. Bring more of what matters into reach.",
    ctaLabel: "Explore What's Available",
    kicker: "EVERYDAY LIVING",
  },
};

const STATIC_FALLBACKS = { 1: CODED_FALLBACKS[1], 4: CODED_FALLBACKS[4] };

type InterestProfile = {
  categories: Map<string, number>;
  subCategories: Map<string, number>;
  sellers: Map<string, number>;
  products: Map<string, number>;
  searchQuery: string;
  searchScore: number;
  totalWeight: number;
};

type Signal =
  | { kind: "product"; id: string; name: string; category: string; score: number }
  | { kind: "seller"; id: string; storeName: string; score: number }
  | { kind: "search"; query: string; score: number }
  | { kind: "category"; category: string; score: number };

function topKey(map: Map<string, number>): { key: string; score: number } {
  let key = "";
  let score = 0;
  for (const [k, v] of map) if (v > score) { key = k; score = v; }
  return { key, score };
}

function topN(map: Map<string, number>, n = 3): string[] {
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).filter(([, s]) => s > 0).map(([k]) => k);
}

function firstNameOnly(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const part = String(raw).trim().split(/\s+/)[0] || "";
  if (!/^[A-Za-z][A-Za-z'-]{1,15}$/.test(part)) return null;
  return part.charAt(0).toUpperCase() + part.slice(1);
}

function clip(s: string, max: number) {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  return t.slice(0, max - 1).trimEnd() + "…";
}

function softCat(category: string) {
  const c = String(category || "").trim();
  return c || "this";
}

function eventWeight(type: string): number {
  switch (type) {
    case "purchase": return 12;
    case "cart": return 7;
    case "wishlist": return 5;
    case "search": return 4;
    case "open": return 3;
    case "skip": return -2;
    default: return 0;
  }
}

export async function getAdminBannersEnabled(): Promise<boolean> {
  const doc: any = await HeroBanner.findOne({ position: MASTER_TOGGLE_POSITION }).lean();
  if (!doc) return true;
  return doc.isActive !== false;
}

export async function setAdminBannersEnabled(enabled: boolean) {
  await HeroBanner.findOneAndUpdate(
    { position: MASTER_TOGGLE_POSITION },
    {
      $set: {
        position: MASTER_TOGGLE_POSITION,
        controlType: "admin",
        label: "Master Toggle — Admin Banners",
        isActive: enabled,
        published: {},
        draft: {},
      },
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
  return enabled;
}

function guestStaticCreative(position: 1 | 4) {
  const fallback = STATIC_FALLBACKS[position] || CODED_FALLBACKS[position];
  const now = new Date();
  return {
    imageUrl: fallback.imageUrl,
    headline: fallback.headline,
    subheadline: fallback.subheadline,
    ctaLabel: fallback.ctaLabel,
    ctaAction: "scroll_showroom",
    ctaTarget: "",
    kicker: fallback.kicker,
    usedName: false,
    mode: "cold_start" as const,
    primarySignal: "No showroom activity yet — coded hero only.",
    supportingSignals: [] as string[],
    categoryContext: "",
    subCategoryContext: "",
    visualSource: "static_hero",
    productId: null as string | null,
    signalScore: 0,
    cycleId: "guest-static",
    generatedAt: now,
    expiresAt: new Date(now.getTime() + BANNER_CYCLE_MS),
    reuse: true,
    nextRefreshAt: new Date(now.getTime() + BANNER_CYCLE_MS),
  };
}

async function buildInterestProfile(userId: string | null, sessionId: string): Promise<InterestProfile> {
  const profile: InterestProfile = {
    categories: new Map(),
    subCategories: new Map(),
    sellers: new Map(),
    products: new Map(),
    searchQuery: "",
    searchScore: 0,
    totalWeight: 0,
  };
  if (!userId) return profile;

  const query: any = sessionId ? { $or: [{ user: userId }, { sessionId }] } : { user: userId };
  const events = await ShowroomEvent.find(query)
    .sort({ createdAt: -1 })
    .limit(120)
    .populate("product", "category subCategory seller")
    .lean();

  const now = Date.now();
  for (const ev of events as any[]) {
    const product = ev.product;
    if (!product) continue;
    const ageHours = (now - new Date(ev.createdAt).getTime()) / (1000 * 60 * 60);
    const w = eventWeight(ev.type) * Math.exp(-ageHours / 72);
    if (!w) continue;

    const cat = String(product.category || "").trim();
    const sub = String(product.subCategory || "").trim();
    const seller = String(product.seller?._id || product.seller || "").trim();
    const pid = String(product._id || "");
    const real = (REAL_ACTIVITY as readonly string[]).includes(ev.type);

    if (w > 0 && real) {
      if (cat) profile.categories.set(cat, (profile.categories.get(cat) || 0) + w);
      if (sub) profile.subCategories.set(sub, (profile.subCategories.get(sub) || 0) + w);
      if (seller) profile.sellers.set(seller, (profile.sellers.get(seller) || 0) + w);
      if (pid) profile.products.set(pid, (profile.products.get(pid) || 0) + w);
      profile.totalWeight += w;
      const q = String(ev.query || "").trim();
      if (ev.type === "search" && q && w >= profile.searchScore) {
        profile.searchQuery = q;
        profile.searchScore = w;
      }
    } else if (w < 0) {
      if (cat) profile.categories.set(cat, (profile.categories.get(cat) || 0) + w);
      if (pid) profile.products.set(pid, (profile.products.get(pid) || 0) + w);
    }
  }
  return profile;
}

function writeCopy(signal: Signal, firstName: string | null, position: 1 | 4) {
  const name = firstName;
  const you = name ? `${name}, ` : "";

  if (signal.kind === "product") {
    const piece = signal.name ? clip(signal.name, 42) : "";
    if (position === 1) {
      return {
        kicker: "FOR YOU",
        headline: clip(name ? `${name}, this one stayed.` : "This one stayed with you.", 72),
        subheadline: piece
          ? clip(`${piece}. You already opened it. It is still here.`, 150)
          : "You already opened this. It is still here, if you want another look.",
        ctaLabel: "View product",
        ctaAction: "product",
        ctaTarget: signal.id,
      };
    }
    return {
      kicker: "STILL HERE",
      headline: clip(name ? `${name}, take another look.` : "Take another look.", 72),
      subheadline: piece
        ? clip(`${piece}. Same piece. Only if you want it.`, 150)
        : "Same piece you paused on. Only if you want it.",
      ctaLabel: "View product",
      ctaAction: "product",
      ctaTarget: signal.id,
    };
  }

  if (signal.kind === "seller") {
    const store = signal.storeName ? clip(signal.storeName, 28) : "";
    if (position === 1) {
      return {
        kicker: "A STORE YOU KNOW",
        headline: clip(name ? `${name}, their floor is open.` : "Their floor is still open.", 72),
        subheadline: store
          ? clip(`You have already spent time with ${store}. A quiet return.`, 150)
          : "You have already spent time in this store. A quiet return.",
        ctaLabel: "Visit store",
        ctaAction: "seller",
        ctaTarget: signal.id,
      };
    }
    return {
      kicker: "BACK TO THEM",
      headline: "A store you already know.",
      subheadline: store
        ? clip(name ? `${name}, ${store} is still on the floor.` : `${store} is still on the floor.`, 150)
        : clip(`${you}nothing new. Just their floor again.`.replace(/^./, (c) => c.toUpperCase()), 150),
      ctaLabel: "Visit store",
      ctaAction: "seller",
      ctaTarget: signal.id,
    };
  }

  if (signal.kind === "search") {
    const q = clip(signal.query, 28);
    if (position === 1) {
      return {
        kicker: "YOUR SEARCH",
        headline: clip(`Still on “${q}”.`, 72),
        subheadline: clip(name ? `${name}, the same search, kept short.` : "The same search, kept short.", 150),
        ctaLabel: "See results",
        ctaAction: "search",
        ctaTarget: signal.query,
      };
    }
    return {
      kicker: "STILL LOOKING",
      headline: "That search, once more.",
      subheadline: clip(name ? `${name}, “${q}” is still the thread.` : `“${q}” is still the thread.`, 150),
      ctaLabel: "See results",
      ctaAction: "search",
      ctaTarget: signal.query,
    };
  }

  const cat = softCat(signal.category);
  if (position === 1) {
    return {
      kicker: cat.toUpperCase().slice(0, 18),
      headline: clip(name ? `${name}, a little more ${cat}.` : `A little more ${cat}.`, 72),
      subheadline: "Only near what you have already been looking at.",
      ctaLabel: "See this",
      ctaAction: "category",
      ctaTarget: signal.category,
    };
  }
  return {
    kicker: "QUIETLY",
    headline: clip(`A quieter pass through ${cat}.`, 72),
    subheadline: clip(name ? `${name}, only what sits near your last look.` : "Only what sits near your last look.", 150),
    ctaLabel: "See this",
    ctaAction: "category",
    ctaTarget: signal.category,
  };
}

async function chooseSignal(profile: InterestProfile): Promise<Signal | null> {
  const product = topKey(profile.products);
  const seller = topKey(profile.sellers);
  const category = topKey(profile.categories);
  const searchScore = profile.searchScore;
  const searchQuery = profile.searchQuery;

  const ranked: Array<{ kind: Signal["kind"]; score: number }> = [
    { kind: "product", score: product.score },
    { kind: "seller", score: seller.score },
    { kind: "search", score: searchScore },
    { kind: "category", score: category.score },
  ].filter((x) => x.score >= MIN_BEHAVIORAL_SCORE);

  if (!ranked.length || profile.totalWeight < MIN_BEHAVIORAL_SCORE) return null;
  ranked.sort((a, b) => b.score - a.score);
  const winner = ranked[0];

  if (winner.kind === "product" && product.key) {
    const p: any = await Product.findById(product.key).select("name category").lean();
    return {
      kind: "product",
      id: product.key,
      name: String(p?.name || "").trim(),
      category: String(p?.category || category.key || "").trim(),
      score: product.score,
    };
  }

  if (winner.kind === "seller" && seller.key) {
    const u: any = await User.findById(seller.key).select("storeName").lean();
    return {
      kind: "seller",
      id: seller.key,
      storeName: String(u?.storeName || "").trim(),
      score: seller.score,
    };
  }

  if (winner.kind === "search" && searchQuery) {
    return { kind: "search", query: searchQuery, score: searchScore };
  }

  if (category.key) {
    return { kind: "category", category: category.key, score: category.score };
  }
  return null;
}

async function imageForSignal(signal: Signal, region: string, fallback: string) {
  if (signal.kind === "product") {
    const p: any = await Product.findById(signal.id).select("images").lean();
    if (p?.images?.[0]) return { imageUrl: String(p.images[0]), productId: signal.id, visualSource: "product_image" };
  }

  if (signal.kind === "seller") {
    const p: any = await Product.findOne({
      isActive: true,
      seller: signal.id,
      "images.0": { $exists: true },
    }).sort({ updatedAt: -1 }).select("images").lean();
    if (p?.images?.[0]) return { imageUrl: String(p.images[0]), productId: String(p._id), visualSource: "product_image" };
  }

  const category = signal.kind === "category" ? signal.category : signal.kind === "product" ? signal.category : "";
  if (category) {
    const esc = category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regionQuery = region ? { region: { $regex: region, $options: "i" } } : {};
    const p: any =
      (await Product.findOne({
        isActive: true,
        category: { $regex: `^${esc}$`, $options: "i" },
        ...regionQuery,
        "images.0": { $exists: true },
      }).sort({ updatedAt: -1 }).select("images").lean()) ||
      (await Product.findOne({
        isActive: true,
        category: { $regex: `^${esc}$`, $options: "i" },
        "images.0": { $exists: true },
      }).sort({ updatedAt: -1 }).select("images").lean());
    if (p?.images?.[0]) return { imageUrl: String(p.images[0]), productId: String(p._id), visualSource: "product_image" };
  }

  return { imageUrl: fallback, productId: null as string | null, visualSource: "static_hero" };
}

async function generatePersonalizedCreative(opts: {
  position: 1 | 4;
  userId: string;
  sessionId: string;
  region: string;
  firstName: string | null;
}) {
  const profile = await buildInterestProfile(opts.userId, opts.sessionId);
  const signal = await chooseSignal(profile);
  if (!signal) return null;

  const name = firstNameOnly(opts.firstName);
  const copy = writeCopy(signal, name, opts.position);
  const fallback = STATIC_FALLBACKS[opts.position];
  const visual = await imageForSignal(signal, opts.region, fallback.imageUrl);
  const topSub = topKey(profile.subCategories);
  const others = topN(profile.categories, 3).filter((c) => signal.kind !== "category" || c !== signal.category);

  const now = new Date();
  return {
    imageUrl: visual.imageUrl || fallback.imageUrl,
    headline: copy.headline,
    subheadline: copy.subheadline,
    ctaLabel: copy.ctaLabel,
    ctaAction: copy.ctaAction,
    ctaTarget: copy.ctaTarget,
    kicker: copy.kicker,
    usedName: Boolean(name),
    mode: "behavioral" as const,
    primarySignal:
      signal.kind === "product"
        ? "Returned the product they already engaged with."
        : signal.kind === "seller"
          ? "Returned the store they already spent time in."
          : signal.kind === "search"
            ? `Followed their search “${signal.query}”.`
            : `Followed their interest in ${signal.category}.`,
    supportingSignals: [
      ...(topSub.key ? [`Sub-focus: ${topSub.key}`] : []),
      ...others.map((c) => `Also active in ${c}`),
    ].slice(0, 4),
    categoryContext: signal.kind === "category" ? signal.category : signal.kind === "product" ? signal.category : "",
    subCategoryContext: topSub.key || "",
    visualSource: visual.visualSource,
    productId: copy.ctaAction === "product" ? copy.ctaTarget : visual.productId,
    signalScore: Math.round(signal.score * 10) / 10,
    cycleId: crypto.randomBytes(8).toString("hex"),
    generatedAt: now,
    expiresAt: new Date(now.getTime() + BANNER_CYCLE_MS),
  };
}

export async function ensureHeroSlots() {
  const specs: Array<{ position: number; controlType: "system" | "admin"; label: string }> = [
    { position: 1, controlType: "system", label: "Banner 1 — Personalized" },
    { position: 2, controlType: "admin", label: "Banner 2 — Admin Controlled" },
    { position: 3, controlType: "admin", label: "Banner 3 — Admin Controlled" },
    { position: 4, controlType: "system", label: "Banner 4 — Personalized" },
    { position: 5, controlType: "admin", label: "Banner 5 — Admin Controlled" },
    { position: 6, controlType: "admin", label: "Banner 6 — Admin Controlled" },
    { position: 7, controlType: "admin", label: "Banner 7 — Admin Controlled" },
  ];

  for (const s of specs) {
    const existing = await HeroBanner.findOne({ position: s.position });
    if (existing) continue;
    const def = CODED_FALLBACKS[s.position];
    const creative = {
      imageUrl: def?.imageUrl || "/hero/welcome.jpg",
      headline: def?.headline || "Plazore",
      subheadline: def?.subheadline || "",
      ctaLabel: def?.ctaLabel || "Explore",
      ctaAction: "scroll_showroom",
      ctaTarget: "",
      kicker: def?.kicker || "",
    };
    await HeroBanner.create({
      position: s.position,
      controlType: s.controlType,
      label: s.label,
      isActive: true,
      published: s.controlType === "admin" ? creative : {},
      publishedVersion: s.controlType === "admin" ? 1 : 0,
      draft: creative,
      history:
        s.controlType === "admin"
          ? [{ version: 1, creative, status: "published", publishedAt: new Date(), note: "Seeded from coded campaign assets" }]
          : [],
    });
  }

  const toggle = await HeroBanner.findOne({ position: MASTER_TOGGLE_POSITION });
  if (!toggle) {
    await HeroBanner.create({
      position: MASTER_TOGGLE_POSITION,
      controlType: "admin",
      label: "Master Toggle — Admin Banners",
      isActive: true,
      published: {},
      draft: {},
      publishedVersion: 0,
      history: [],
    });
  }
}

export async function resolvePersonalizedSlot(opts: {
  position: 1 | 4;
  userId?: string | null;
  sessionId?: string;
  region?: string;
  forceRefresh?: boolean;
}) {
  const position = opts.position;
  const userId = opts.userId ? String(opts.userId) : null;
  if (!userId) return guestStaticCreative(position);

  const filter = { position, user: userId };
  let state: any = null;
  try {
    state = await PersonalizedBannerState.findOne(filter).lean();
  } catch {
    state = null;
  }

  const stillValid =
    state &&
    state.mode === "behavioral" &&
    state.headline &&
    state.ctaAction &&
    state.ctaTarget &&
    state.expiresAt &&
    new Date(state.expiresAt).getTime() > Date.now() &&
    !opts.forceRefresh;

  if (stillValid) return { ...state, reuse: true, nextRefreshAt: state.expiresAt };

  let firstName: string | null = null;
  try {
    const u: any = await User.findById(userId).select("name").lean();
    firstName = u?.name || null;
  } catch {
    firstName = null;
  }

  const generated = await generatePersonalizedCreative({
    position,
    userId,
    sessionId: String(opts.sessionId || "").trim(),
    region: String(opts.region || "NG").toUpperCase(),
    firstName,
  });
  if (!generated) return guestStaticCreative(position);

  const payload = {
    user: userId,
    sessionId: "",
    position,
    region: String(opts.region || "NG").toUpperCase(),
    ...generated,
    productId: generated.productId || null,
  };

  try {
    await PersonalizedBannerState.findOneAndUpdate(filter, { $set: payload }, {
      upsert: true,
      new: true,
      returnDocument: "after",
      setDefaultsOnInsert: true,
    });
  } catch (err) {
    console.error("[resolvePersonalizedSlot] save failed", err);
  }

  return { ...payload, reuse: false, nextRefreshAt: generated.expiresAt };
}

export async function resolvePublicHero(opts: {
  userId?: string | null;
  sessionId?: string;
  region?: string;
  forceRefresh?: boolean;
}) {
  await ensureHeroSlots();
  const userId = opts.userId ? String(opts.userId) : null;
  const adminEnabled = await getAdminBannersEnabled();
  const slots = await HeroBanner.find({ position: { $gte: 1 } }).sort({ position: 1 }).lean();
  const banners = [];

  for (const slot of slots as any[]) {
    if (slot.controlType === "system") {
      const pers = await resolvePersonalizedSlot({
        position: slot.position as 1 | 4,
        userId,
        sessionId: userId ? String(opts.sessionId || "").trim() : "",
        region: opts.region,
        forceRefresh: opts.forceRefresh,
      });
      banners.push({
        position: slot.position,
        controlType: "system",
        isActive: slot.isActive !== false,
        imageUrl: pers.imageUrl,
        headline: pers.headline,
        subheadline: pers.subheadline,
        ctaLabel: pers.ctaLabel,
        ctaAction: pers.ctaAction,
        ctaTarget: pers.ctaTarget,
        kicker: pers.kicker,
        diagnostics: {
          mode: pers.mode,
          primarySignal: pers.primarySignal,
          supportingSignals: pers.supportingSignals,
          categoryContext: pers.categoryContext,
          generatedAt: pers.generatedAt,
          expiresAt: pers.expiresAt,
          cycleId: pers.cycleId,
          visualSource: pers.visualSource,
          usedName: pers.usedName,
          signalScore: pers.signalScore,
        },
      });
      continue;
    }

    if (adminEnabled) {
      const c = slot.published || {};
      banners.push({
        position: slot.position,
        controlType: "admin",
        isActive: slot.isActive !== false,
        imageUrl: c.imageUrl || "",
        headline: c.headline || "",
        subheadline: c.subheadline || "",
        ctaLabel: c.ctaLabel || "Explore",
        ctaAction: c.ctaAction || "scroll_showroom",
        ctaTarget: c.ctaTarget || "",
        kicker: c.kicker || "",
        publishedVersion: slot.publishedVersion || 0,
        updatedAt: slot.updatedAt,
      });
    } else {
      const coded = CODED_FALLBACKS[slot.position] || CODED_FALLBACKS[1];
      banners.push({
        position: slot.position,
        controlType: "admin",
        isActive: true,
        imageUrl: coded.imageUrl,
        headline: coded.headline,
        subheadline: coded.subheadline,
        ctaLabel: coded.ctaLabel,
        ctaAction: "scroll_showroom",
        ctaTarget: "",
        kicker: coded.kicker,
        publishedVersion: 0,
        source: "coded_fallback",
      });
    }
  }

  return banners.sort((a, b) => a.position - b.position);
}