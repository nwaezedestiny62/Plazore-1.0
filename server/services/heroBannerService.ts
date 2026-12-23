/**
 * Plazore Hero Banner personalization
 * Same behavioral foundation as Adaptive Showroom.
 *
 * RULES:
 * - Slots 1 & 4 = always system adaptive (never depend on admin toggle)
 * - Slots 2, 3, 5, 6, 7 = admin-controlled when master toggle is ON
 * - When master toggle is OFF → coded fallbacks for 2,3,5,6,7
 * - Guests never get personalized banners
 * - Personalized cycle = 2 hours (smooth, not abrupt)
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
    imageUrl: "/hero/featured-seller.jpg",
    headline: "Stores Worth Lingering In",
    subheadline:
      "Independent storefronts built with care. Browse makers who treat their craft like a conversation.",
    ctaLabel: "Visit Makers",
    kicker: "MAKERS",
  },
  7: {
    imageUrl: "/hero/summer-poster.jpg",
    headline: "Quiet Finds. Clear Choices.",
    subheadline:
      "A calmer way to browse — fewer noise, more signal. Discover pieces that feel intentional.",
    ctaLabel: "Browse the Edit",
    kicker: "CURATED",
  },
};

/** Adaptive static fallbacks for system slots when cold */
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
    { upsert: true, setDefaultsOnInsert: true },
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
    primarySignal: "Guest or unsigned — static hero only.",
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
  sessionId: string,
): Promise<InterestProfile> {
  const profile: InterestProfile = {
    categories: new Map(),
    subCategories: new Map(),
    sellers: new Map(),
    totalWeight: 0,
  };

  if (!userId) return profile;

  const query: any = {};
  if (sessionId) {
    query.$or = [{ user: userId }, { sessionId }];
  } else {
    query.user = userId;
  }

  const events = await ShowroomEvent.find(query)
    .sort({ createdAt: -1 })
    .limit(120)
    .populate("product", "category subCategory seller price")
    .lean();

  const now = Date.now();

  for (const ev of events as any[]) {
    const product = ev.product;
    if (!product) continue;

    const ageHours =
      (now - new Date(ev.createdAt).getTime()) / (1000 * 60 * 60);
    const decay = Math.exp(-ageHours / 72);

    let weight = 0;
    switch (ev.type) {
      case "purchase":
        weight = 12;
        break;
      case "cart":
        weight = 7;
        break;
      case "wishlist":
        weight = 5;
        break;
      case "open":
        weight = 3;
        break;
      case "impression":
        weight = 0.4;
        break;
      case "skip":
        weight = -2;
        break;
      default:
        weight = 0;
    }

    const w = weight * decay;
    if (!w) continue;

    const cat = String(product.category || "").trim();
    const sub = String(product.subCategory || "").trim();
    const seller = String(product.seller?._id || product.seller || "").trim();

    if (cat) profile.categories.set(cat, (profile.categories.get(cat) || 0) + w);
    if (sub)
      profile.subCategories.set(sub, (profile.subCategories.get(sub) || 0) + w);
    if (seller)
      profile.sellers.set(seller, (profile.sellers.get(seller) || 0) + w);
    if (w > 0) profile.totalWeight += w;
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
  intensity: "strong" | "medium" | "weak",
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
  region: string,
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
  const intensity = intensityFromScore(topCat.score);
  const mode =
    topCat.score >= MIN_BEHAVIORAL_SCORE && topCat.key
      ? "behavioral"
      : "cold_start";

  const fallback = STATIC_FALLBACKS[position] || CODED_FALLBACKS[position];
  let wording: Wording;
  let imageUrl = fallback.imageUrl;
  let productId: string | null = null;
  let visualSource = "static_hero";
  let primarySignal =
    "Limited behavioral data — using marketplace discovery logic.";
  let supporting: string[] = [];
  let categoryContext = "";
  let subCategoryContext = "";

  if (mode === "behavioral") {
    categoryContext = topCat.key;
    subCategoryContext = topSub.key || "";
    const visual = await pickVisual(topCat.key, region);
    if (visual.imageUrl) {
      imageUrl = visual.imageUrl;
      productId = visual.productId;
      visualSource = visual.visualSource;
    }
    wording = pickWording(topCat.key, firstName, position, intensity);
    primarySignal =
      intensity === "strong"
        ? `Strong recent engagement with ${topCat.key}.`
        : `Repeated exploration of ${topCat.key}.`;
    supporting = topN(profile.categories, 3)
      .filter((c) => c !== topCat.key)
      .map((c) => `Also active in ${c}`);
    if (topSub.key) supporting.unshift(`Sub-focus: ${topSub.key}`);
  } else {
    wording = pickWording("", firstName, position, "weak");
  }

  const now = new Date();
  const cycleId = crypto.randomBytes(8).toString("hex");

  return {
    imageUrl,
    headline: wording.headline,
    subheadline: wording.subheadline,
    ctaLabel: wording.ctaLabel,
    ctaAction: categoryContext ? "category" : "scroll_showroom",
    ctaTarget: categoryContext || "",
    kicker: wording.kicker,
    usedName: wording.usedName,
    mode,
    primarySignal,
    supportingSignals: supporting.slice(0, 4),
    categoryContext,
    subCategoryContext,
    visualSource,
    productId,
    signalScore: Math.round(topCat.score * 10) / 10,
    cycleId,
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

  // Ensure master toggle doc exists (default ON)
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

  if (!userId) {
    return guestStaticCreative(position);
  }

  let firstName: string | null = null;
  const u: any = await User.findById(userId).select("name").lean();
  firstName = u?.name || null;

  const filter: any = { position, user: userId };
  let state: any = await PersonalizedBannerState.findOne(filter).lean();

  const stillValid =
    state &&
    state.expiresAt &&
    new Date(state.expiresAt).getTime() > Date.now() &&
    !force;

  if (stillValid) {
    const isCold =
      state.mode === "cold_start" || state.mode === "weak" || !state.mode;

    if (isCold) {
      const probe = await buildInterestProfile(userId, sessionId);
      const top = topKey(probe.categories);
      if (!(top.score >= MIN_BEHAVIORAL_SCORE && top.key)) {
        return {
          ...state,
          reuse: true,
          nextRefreshAt: state.expiresAt,
        };
      }
    } else {
      return {
        ...state,
        reuse: true,
        nextRefreshAt: state.expiresAt,
      };
    }
  }

  const generated = await generatePersonalizedCreative({
    position,
    userId,
    sessionId,
    region,
    firstName,
  });

  const payload = {
    user: userId,
    sessionId: "",
    position,
    region,
    ...generated,
    productId: generated.productId || null,
  };

  state = await PersonalizedBannerState.findOneAndUpdate(
    filter,
    { $set: payload },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true },
  ).lean();

  return {
    ...state,
    reuse: false,
    nextRefreshAt: generated.expiresAt,
  };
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

  const slots = await HeroBanner.find({
    position: { $gte: 1 },
  })
    .sort({ position: 1 })
    .lean();

  const banners = [];

  for (const slot of slots as any[]) {
    if (slot.controlType === "system") {
      // 1 & 4 always adaptive — ignore master toggle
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
    } else {
      // Admin slots 2,3,5,6,7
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
        // Toggle OFF → coded fallback from heroCampaigns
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
  }

  return banners.sort((a, b) => a.position - b.position);
}