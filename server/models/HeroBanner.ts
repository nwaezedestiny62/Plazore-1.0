import mongoose from "mongoose";

/**
 * One document per hero position.
 *
 * position 0        → master toggle document (not a visible slot)
 * Positions 1 & 4   → controlType "system" (always adaptive / personalized)
 * Positions 2, 3, 5, 6, 7 → controlType "admin" (full CMS)
 *
 * Master toggle (handled in service) decides whether admin slots
 * show published creatives (ON) or coded fallbacks from heroCampaigns (OFF).
 * Slots 1 & 4 are NEVER affected by the toggle.
 */

const creativeSchema = new mongoose.Schema(
  {
    imageUrl: { type: String, default: "" },
    headline: { type: String, default: "", maxlength: 80 },
    subheadline: { type: String, default: "", maxlength: 160 },
    ctaLabel: { type: String, default: "Explore", maxlength: 40 },
    ctaAction: {
      type: String,
      default: "scroll_showroom",
      // scroll_showroom | category | product | store | url | campaign
    },
    ctaTarget: { type: String, default: "" },
    kicker: { type: String, default: "", maxlength: 40 },
  },
  { _id: false }
);

const versionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true },
    creative: { type: creativeSchema, required: true },
    status: {
      type: String,
      enum: ["draft", "published", "archived"],
      default: "draft",
    },
    publishedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
    note: { type: String, default: "" },
  },
  { timestamps: true }
);

const heroBannerSchema = new mongoose.Schema(
  {
    position: {
      type: Number,
      required: true,
      unique: true,
      min: 0, // 0 = master toggle document
      max: 7, // visible slots 1–7
      index: true,
    },
    controlType: {
      type: String,
      enum: ["system", "admin"],
      required: true,
    },
    label: { type: String, default: "" },
    isActive: { type: Boolean, default: true },
    /** Current live creative (admin slots only). System slots leave this empty. */
    published: { type: creativeSchema, default: () => ({}) },
    publishedVersion: { type: Number, default: 0 },
    draft: { type: creativeSchema, default: () => ({}) },
    history: { type: [versionSchema], default: [] },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  { timestamps: true }
);

heroBannerSchema.index({ controlType: 1, position: 1 });

const HeroBanner = mongoose.model("HeroBanner", heroBannerSchema);
export default HeroBanner;