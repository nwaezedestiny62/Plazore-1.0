/**
 * Plazore Hero Banner personalization
 * Same behavioral foundation as Adaptive Showroom.
 *
 * RULES:
 * - Slots 1 & 4 = always system adaptive (never depend on admin toggle)
 * - Slots 2, 3, 5, 6, 7 = admin-controlled when master toggle is ON
 * - When master toggle is OFF → coded fallbacks for 2,3,5,6,7
 * - Guests never get personalized banners
 * - Signed-in users with no real showroom activity also stay on the coded slides
 * - Personalized cycle = 2 hours (smooth, not abrupt)
 * - CTA follows the signal: product, category, or search
 */

import crypto from "crypto";
import Product from "../models/Products.js";
import ShowroomEvent from "../models/ShowroomEvent.js";
import HeroBanner from "../models/HeroBanner.js";
import PersonalizedBannerState from "../models/PersonalizedBannerState.js";
import User from "../models/User.js";

/** 2 hours — personalization refresh window */
export const BANNER_CYCLE_MS = 1000 * 60 * 60 * 2;

const MIN_BEHAVIORAL_SCORE = 2.5;

/** Master toggle key stored as a special HeroBanner doc (position 0) */
const MASTER_TOGGLE_POSITION = 0;

const REAL_ACTIVITY = ["open", "cart", "wishlist", "purchase", "search"] as const;

/** Coded fallbacks (match web heroCampaigns) — used when toggle OFF */
const CODED_FALLBACKS: Record<
  number,
  {
    imageUrl: string;
    headline: string;
    subheadline: string;
    ctaLabel: string;
    kicker: string;
  }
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

/** Adaptive static fallbacks for system slots when there is no activity */
const STATIC_FALLBACKS: Record<
  number,
  {
    imageUrl: string;
    headline: string;
    subheadline: string;
    ctaLabel: string;
    kicker: string;
  }
> = {
  1: CODED_FALLBACKS[1],
  4: CODED_FALLBACKS[4],
};

type InterestProfile = {
  categories: Map<string, number>;
  subCategories: Map<string, number>;
  sellers: Map<string, number>;
  products: Map<string, number>;
  searchQuery: string;
  searchScore: number;
  totalWeight: number;
};

function topKey(map: Map<string, number>): { key: string; score: number } {
  let key = "";
  let score = 0;
  for (const [k, v] of map) {
    if (v > score) {
      key = k;
      score = v;
    }
  }
  return { key, score };
}

function topN(map: Map<string, number>, n = 3): string[] {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .filter(([, s]) => s > 0)
    .map(([k]) => k);
}

function firstNameOnly(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const part = String(raw).trim().split(/\s+/)[0] || "";
  if (part.length < 2 || part.length > 16) return null;
  return part.charAt(0).toUpperCase() + part.slice(1);
}

function softCat(category: string): string {
  const c = String(category || "").trim();
  return c || "pieces";
}

function eventWeight(type: string): number {
  switch (type) {
    case "purchase":
      return 12;
    case "cart":
      return 7;
    case "wishlist":
      return 5;
    case "search":
      return 4;
    case "open":
      return 3;
    case "impression":
      return 0;
    case "skip":
      return -2;
    default:
      return 0;
  }
}

/** Read master toggle (default ON so admin content shows if never set) */
export async function getAdminBannersEnabled(): Promise<boolean> {
  const doc: any = await HeroBanner.findOne({
    position: MASTER_TOGGLE_POSITION,
  }).lean();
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

async function buildInterestProfile(
  userId: string | null,
  sessionId: string
): Promise<InterestProfile> {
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

  const query: any = sessionId
    ? { $or: [{ user: userId }, { sessionId }] }
    : { user: userId };

  const events = await ShowroomEvent.find(query)
    .sort({ createdAt: -1 })
    .limit(120)
    .populate("product", "category subCategory seller price")
    .lean();

  const now = Date.now();

  for (const ev of events as any[]) {
    const product = ev.product;
    if (!product) continue;

    const ageHours = (now - new Date(ev.createdAt).getTime()) / (1000 * 60 * 60);
    const decay = Math.exp(-ageHours / 72);
    const w = eventWeight(ev.type) * decay;
    if (!w) continue;

    const cat = String(product.category || "").trim();
    const sub = String(product.subCategory || "").trim();
    const seller = String(product.seller?._id || product.seller || "").trim();
    const pid = String(product._id || "");

    if (w > 0 && (REAL_ACTIVITY as readonly string[]).includes(ev.type)) {
      if (cat) profile.categories.set(cat, (profile.categories.get(cat) || 0) + w);
      if (sub) profile.subCategories.set(sub, (profile.subCategories.get(sub) || 0) + w);
      if (seller) profile.sellers.set(seller, (profile.sellers.get(seller) || 0) + w);
      if (pid) profile.products.set(pid, (profile.products.get(pid) || 0) + w);
      profile.totalWeight += w;

      const q = String(ev.query || "").trim();
      if (ev.type === "search" && q && w > profile.searchScore) {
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

type Wording = {
  headline: string;
  subheadline: string;
  ctaLabel: string;
  kicker: string;
  usedName: boolean;
};

function pickWording(
  category: string,
  firstName: string | null,
  position: 1 | 4,
  intensity: "strong" | "medium" | "weak"
): Wording {
  const cat = softCat(category);
  const name = firstNameOnly(firstName);

  const useName =
    !!name &&
    (intensity === "strong"
      ? crypto.randomInt(0, 10) < 5
      : intensity === "medium"
        ? crypto.randomInt(0, 10) < 4
        : crypto.randomInt(0, 10) < 5);

  const framesStrong: Wording[] = [
    {
      headline: useName ? `${name}, more ${cat}` : `More in ${cat}`,
      subheadline: "A clear next step from what you already liked.",
      ctaLabel: "Continue",
      kicker: "FOR YOU",
      usedName: useName,
    },
    {
      headline: useName ? `${cat} for you, ${name}` : `Worth a second look`,
      subheadline: `${cat} — gathered simply, without the noise.`,
      ctaLabel: "Browse",
      kicker: cat.toUpperCase().slice(0, 18),
      usedName: useName,
    },
    {
      headline: `Keep exploring ${cat}`,
      subheadline: useName
        ? `${name}, a short edit that follows your interest.`
        : "A short edit that follows your interest.",
      ctaLabel: "See the edit",
      kicker: "FOR YOU",
      usedName: useName,
    },
  ];

  const framesMedium: Wording[] = [
    {
      headline: useName ? `${name}, try ${cat}` : `Exploring ${cat}`,
      subheadline: "A few pieces that match where you’ve been looking.",
      ctaLabel: "Take a look",
      kicker: "DISCOVERY",
      usedName: useName,
    },
    {
      headline: `Ideas in ${cat}`,
      subheadline: useName
        ? `${name}, curated to feel useful — not pushy.`
        : "Curated to feel useful — not pushy.",
      ctaLabel: "View",
      kicker: cat.toUpperCase().slice(0, 18),
      usedName: useName,
    },
  ];

  const framesWeakNamed: Wording[] = name
    ? [
        {
          headline: position === 1 ? `Welcome, ${name}` : `Hello, ${name}`,
          subheadline:
            position === 1
              ? "The mall is calm on purpose. Start anywhere."
              : "New pieces are on the floor when you’re ready.",
          ctaLabel: position === 1 ? "Enter the mall" : "See what's new",
          kicker: position === 1 ? "PLAZORE" : "ARRIVALS",
          usedName: true,
        },
      ]
    : [];

  const framesWeak: Wording[] = [
    {
      headline: position === 1 ? "There's More to Shopping." : "Know Before You Buy.",
      subheadline:
        position === 1
          ? "Discover products, explore businesses, and experience a digital mall built to take commerce further."
          : "Make more informed purchasing decisions with Plazore AI.",
      ctaLabel: position === 1 ? "Explore the Showroom" : "Discover Plazore AI",
      kicker: position === 1 ? "PLAZORE" : "PLAZORE AI",
      usedName: false,
    },
    ...framesWeakNamed,
  ];

  const pool =
    intensity === "strong"
      ? framesStrong
      : intensity === "medium"
        ? framesMedium
        : framesWeak;

  return pool[crypto.randomInt(0, pool.length)];
}

async function pickVisual(
  category: string,
  region: string
): Promise<{
  imageUrl: string;
  productId: string | null;
  visualSource: string;
}> {
  if (category) {
    const esc = category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const product: any = await Product.findOne({
      isActive: true,
      category: { $regex: `^${esc}$`, $options: "i" },
      ...(region ? { region: { $regex: region, $options: "i" } } : {}),
      "images.0": { $exists: true },
    })
      .sort({ updatedAt: -1 })
      .select("images")
      .lean();

    if (product?.images?.[0]) {
      return {
        imageUrl: String(product.images[0]),
        productId: String(product._id),
        visualSource: "product_image",
      };
    }

    const any: any = await Product.findOne({
      isActive: true,
      category: { $regex: `^${esc}$`, $options: "i" },
      "images.0": { $exists: true },
    })
      .sort({ updatedAt: -1 })
      .select("images")
      .lean();

    if (any?.images?.[0]) {
      return {
        imageUrl: String(any.images[0]),
        productId: String(any._id),
        visualSource: "product_image",
      };
    }
  }

  return {
    imageUrl: "",
    productId: null,
    visualSource: "static_hero",
  };
}

function intensityFromScore(score: number): "strong" | "medium" | "weak" {
  if (score >= 12) return "strong";
  if (score >= MIN_BEHAVIORAL_SCORE) return "medium";
  return "weak";
}

function planCta(opts: {
  productId: string | null;
  productScore: number;
  category: string;
  categoryScore: number;
  searchQuery: string;
  searchScore: number;
  fallbackLabel: string;
}) {
  const { productId, productScore, category, categoryScore, searchQuery, searchScore, fallbackLabel } = opts;

  if (
    productId &&
    productScore >= MIN_BEHAVIORAL_SCORE &&
    productScore >= categoryScore &&
    productScore >= searchScore
  ) {
    return { ctaAction: "product", ctaTarget: productId, ctaLabel: "View product" };
  }

  if (searchQuery && searchScore >= MIN_BEHAVIORAL_SCORE && searchScore >= categoryScore) {
    return { ctaAction: "search", ctaTarget: searchQuery, ctaLabel: "See results" };
  }

  if (category && categoryScore >= MIN_BEHAVIORAL_SCORE) {
    return { ctaAction: "category", ctaTarget: category, ctaLabel: fallbackLabel || "Shop this" };
  }

  return { ctaAction: "scroll_showroom", ctaTarget: "", ctaLabel: fallbackLabel || "Explore" };
}

async function generatePersonalizedCreative(opts: {
  position: 1 | 4;
  userId: string;
  sessionId: string;
  region: string;
  firstName: string | null;
}) {
  const { position, userId, sessionId, region, firstName } = opts;
  const profile = await buildInterestProfile(userId, sessionId);
  const topCat = topKey(profile.categories);
  const topSub = topKey(profile.subCategories);
  const topProduct = topKey(profile.products);

  const hasSignal =
    profile.totalWeight >= MIN_BEHAVIORAL_SCORE &&
    ((topCat.score >= MIN_BEHAVIORAL_SCORE && !!topCat.key) ||
      topProduct.score >= MIN_BEHAVIORAL_SCORE ||
      profile.searchScore >= MIN_BEHAVIORAL_SCORE);

  if (!hasSignal) return null;

  const intensity = intensityFromScore(Math.max(topCat.score, topProduct.score, profile.searchScore));
  const fallback = STATIC_FALLBACKS[position] || CODED_FALLBACKS[position];
  const wording = pickWording(topCat.key || "", firstName, position, intensity === "weak" ? "medium" : intensity);

  let imageUrl = fallback.imageUrl;
  let productId: string | null = null;
  let visualSource = "static_hero";

  if (topProduct.key && topProduct.score >= MIN_BEHAVIORAL_SCORE) {
    const touched: any = await Product.findById(topProduct.key).select("images").lean();
    if (touched?.images?.[0]) {
      imageUrl = String(touched.images[0]);
      productId = topProduct.key;
      visualSource = "product_image";
    }
  }

  if (!productId && topCat.key) {
    const visual = await pickVisual(topCat.key, region);
    if (visual.imageUrl) {
      imageUrl = visual.imageUrl;
      productId = visual.productId;
      visualSource = visual.visualSource;
    }
  }

  const cta = planCta({
    productId: topProduct.score >= MIN_BEHAVIORAL_SCORE ? topProduct.key : productId,
    productScore: topProduct.score,
    category: topCat.key,
    categoryScore: topCat.score,
    searchQuery: profile.searchQuery,
    searchScore: profile.searchScore,
    fallbackLabel: wording.ctaLabel,
  });

  const supporting = topN(profile.categories, 3)
    .filter((c) => c !== topCat.key)
    .map((c) => `Also active in ${c}`);
  if (topSub.key) supporting.unshift(`Sub-focus: ${topSub.key}`);

  const now = new Date();

  return {
    imageUrl,
    headline: wording.headline,
    subheadline: wording.subheadline,
    ctaLabel: cta.ctaLabel,
    ctaAction: cta.ctaAction,
    ctaTarget: cta.ctaTarget,
    kicker: wording.kicker,
    usedName: wording.usedName,
    mode: "behavioral" as const,
    primarySignal:
      cta.ctaAction === "product"
        ? "Opened from a product they already engaged with."
        : cta.ctaAction === "search"
          ? `Opened from their search “${profile.searchQuery}”.`
          : `Opened from their interest in ${topCat.key}.`,
    supportingSignals: supporting.slice(0, 4),
    categoryContext: topCat.key,
    subCategoryContext: topSub.key || "",
    visualSource,
    productId: cta.ctaAction === "product" ? cta.ctaTarget : productId,
    signalScore: Math.round(Math.max(topCat.score, topProduct.score, profile.searchScore) * 10) / 10,
    cycleId: crypto.randomBytes(8).toString("hex"),
    generatedAt: now,
    expiresAt: new Date(now.getTime() + BANNER_CYCLE_MS),
  };
}

export async function ensureHeroSlots() {
  const specs: Array<{
    position: number;
    controlType: "system" | "admin";
    label: string;
  }> = [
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
          ? [
              {
                version: 1,
                creative,
                status: "published",
                publishedAt: new Date(),
                note: "Seeded from coded campaign assets",
              },
            ]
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
  const sessionId = String(opts.sessionId || "").trim();
  const region = String(opts.region || "NG").toUpperCase();
  const force = Boolean(opts.forceRefresh);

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
    state.expiresAt &&
    new Date(state.expiresAt).getTime() > Date.now() &&
    !force;

  if (stillValid) {
    return { ...state, reuse: true, nextRefreshAt: state.expiresAt };
  }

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
    sessionId,
    region,
    firstName,
  });

  if (!generated) return guestStaticCreative(position);

  const payload = {
    user: userId,
    sessionId: "",
    position,
    region,
    imageUrl: generated.imageUrl,
    headline: generated.headline,
    subheadline: generated.subheadline,
    ctaLabel: generated.ctaLabel,
    ctaAction: generated.ctaAction,
    ctaTarget: generated.ctaTarget,
    kicker: generated.kicker,
    usedName: generated.usedName,
    mode: "behavioral" as const,
    primarySignal: generated.primarySignal,
    supportingSignals: generated.supportingSignals,
    categoryContext: generated.categoryContext,
    subCategoryContext: generated.subCategoryContext,
    visualSource: generated.visualSource,
    productId: generated.productId || null,
    signalScore: generated.signalScore,
    cycleId: generated.cycleId,
    generatedAt: generated.generatedAt,
    expiresAt: generated.expiresAt,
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
  const sessionId = userId ? String(opts.sessionId || "").trim() : "";
  const adminEnabled = await getAdminBannersEnabled();

  const slots = await HeroBanner.find({ position: { $gte: 1 } })
    .sort({ position: 1 })
    .lean();

  const banners = [];

  for (const slot of slots as any[]) {
    if (slot.controlType === "system") {
      const pers = await resolvePersonalizedSlot({
        position: slot.position as 1 | 4,
        userId,
        sessionId,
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
    } else if (adminEnabled) {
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