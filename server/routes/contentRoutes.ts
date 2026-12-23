/**
 * Plazore Content Routes — Hero Banners
 *
 * Public: /hero (auth optional) + /hero/public (anonymous)
 * Admin: slots 1–7 + master toggle (ON = admin creatives for 2/3/5/6/7)
 */

import express from "express";
import { protect, authorize } from "../middleware/auth.js";
import {
  getPublicHero,
  getAdminContent,
  getAdminBannerSlot,
  saveAdminBannerDraft,
  publishAdminBanner,
  setAdminBannerActive,
  getAdminPersonalDiagnostics,
  setMasterToggle,
  uploadBannerImage,
} from "../controllers/contentController.js";
// If you use multer for image upload, import it:
// import { upload } from "../middleware/upload.js";

const ContentRouter = express.Router();

const adminOnly = [protect, authorize("admin")] as const;

/* -------------------------------------------------------------------------- */
/*  PUBLIC — hero resolution                                                  */
/*  Auth optional: logged-in users get personalized slots 1 & 4               */
/* -------------------------------------------------------------------------- */

// Authenticated (or protect middleware that tolerates missing token)
ContentRouter.get("/hero", protect, getPublicHero);

// Fully public (sessionId query still works for light personalization)
ContentRouter.get("/hero/public", getPublicHero);

/* -------------------------------------------------------------------------- */
/*  ADMIN — content workspace                                                 */
/* -------------------------------------------------------------------------- */

// Full payload: all slots + recent personal + counts + master toggle state
ContentRouter.get("/admin", ...adminOnly, getAdminContent);

// Master toggle: ON → admin creatives for slots 2,3,5,6,7
//                OFF → coded fallbacks for those slots
//                Slots 1 & 4 always adaptive (never affected)
ContentRouter.patch("/admin/master-toggle", ...adminOnly, setMasterToggle);

// Single slot detail (+ sample personal diagnostics for system slots)
ContentRouter.get(
  "/admin/slots/:position",
  ...adminOnly,
  getAdminBannerSlot
);

// Save draft (admin slots only: 2, 3, 5, 6, 7)
ContentRouter.put(
  "/admin/slots/:position/draft",
  ...adminOnly,
  saveAdminBannerDraft
);

// Publish draft → live + history
ContentRouter.post(
  "/admin/slots/:position/publish",
  ...adminOnly,
  publishAdminBanner
);

// Toggle isActive on an admin slot
ContentRouter.patch(
  "/admin/slots/:position/active",
  ...adminOnly,
  setAdminBannerActive
);

// Personalization diagnostics (positions 1 & 4 only)
ContentRouter.get(
  "/admin/diagnostics",
  ...adminOnly,
  getAdminPersonalDiagnostics
);

/* -------------------------------------------------------------------------- */
/*  IMAGE UPLOAD (optional — wire multer if you use it)                       */
/* -------------------------------------------------------------------------- */

// Example if you have multer middleware:
// ContentRouter.post(
//   "/admin/upload",
//   ...adminOnly,
//   upload.single("image"),
//   uploadBannerImage
// );

// Or keep the controller export available for a separate upload route
ContentRouter.post(
  "/admin/upload",
  ...adminOnly,
  uploadBannerImage
);

export default ContentRouter;