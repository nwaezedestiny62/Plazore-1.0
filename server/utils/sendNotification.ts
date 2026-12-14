/**
 * Plazore — multi-channel notify.
 *
 * Indoor Notification.create failure must NOT cancel push.
 * Push failure must NOT cancel email.
 * Email / WhatsApp failures never throw to callers.
 *
 * Seller-critical helpers also email the seller (Resend).
 * WhatsApp is stubbed until Business API is configured (from 08139944160).
 */

import Notification, {
  NOTIFICATION_TYPES,
  type NotificationType,
} from "../models/Notification.js";
import User from "../models/User.js";
import { sendPushToToken } from "./sendExpoPush.js";
import {
  sendSellerTransactionalEmail,
  sendSellerWhatsAppStub,
  type SellerEmailKind,
} from "../services/sellerTransactionalEmail.js";

export type { NotificationType };
export { NOTIFICATION_TYPES };

export interface SendNotificationOptions {
  userId: string;
  type?: NotificationType | string;
  title: string;
  message: string;
  orderId?: string;
  orderNumber?: string;
  conversationId?: string;
  productId?: string;
  productName?: string;
  link?: string;
  contactId?: string;
  reportId?: string;
  announcementId?: string;
  releaseAt?: string | Date | null;
  skipPush?: boolean;
  /** When true, also attempt seller email (+ future WhatsApp). */
  alsoEmailSeller?: boolean;
  emailKind?: SellerEmailKind;
  amountLabel?: string;
}

function normalizeType(raw: string | undefined): NotificationType {
  const t = String(raw || "general").trim();
  if ((NOTIFICATION_TYPES as readonly string[]).includes(t)) {
    return t as NotificationType;
  }
  return "general";
}

function formatReleaseTiming(releaseAt?: string | Date | null): string {
  if (!releaseAt) return "";
  const d = new Date(releaseAt);
  if (Number.isNaN(d.getTime())) return "";
  const ms = d.getTime() - Date.now();
  if (ms <= 0) return "Payment can release now";
  const hours = Math.floor(ms / (1000 * 60 * 60));
  const mins = Math.floor((ms % (1000 * 60 * 60)) / (1000 * 60));
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    return `~${days}d ${hours % 24}h until payment release`;
  }
  if (hours > 0) return `~${hours}h ${mins}m until payment release`;
  return `~${mins}m until payment release`;
}

function isObjectIdLike(value?: string): boolean {
  return !!value && /^[a-fA-F0-9]{24}$/.test(value);
}

async function deliverSellerEmailAndWhatsApp(opts: {
  userId: string;
  kind: SellerEmailKind;
  title: string;
  message: string;
  orderId?: string;
  orderNumber?: string;
  productName?: string;
  amountLabel?: string;
}) {
  if (!isObjectIdLike(opts.userId)) return;

  try {
    const user = await User.findById(opts.userId)
      .select("email phone name storeName")
      .lean();

    if (!user) {
      console.warn("[seller-channel] user not found", opts.userId);
      return;
    }

    const email = String((user as any).email || "").trim();
    const phone = String((user as any).phone || "").trim();

    if (email) {
      await sendSellerTransactionalEmail({
        to: email,
        sellerName: String((user as any).name || ""),
        storeName: String((user as any).storeName || ""),
        kind: opts.kind,
        title: opts.title,
        message: opts.message,
        orderId: opts.orderId,
        orderNumber: opts.orderNumber,
        productName: opts.productName,
        amountLabel: opts.amountLabel,
      });
    } else {
      console.warn("[seller-channel] no email on seller", opts.userId);
    }

    if (phone) {
      await sendSellerWhatsAppStub({
        phone,
        kind: opts.kind,
        text: `${opts.title}\n\n${opts.message}${
          opts.orderNumber ? `\nOrder: ${opts.orderNumber}` : ""
        }`,
      });
    }
  } catch (err) {
    console.error("[seller-channel] delivery error:", err);
  }
}

export async function sendNotification(opts: SendNotificationOptions) {
  const userId = String(opts.userId || "").trim();
  if (!userId) return null;

  const type = normalizeType(opts.type);
  let fullMessage = opts.message || "";
  const timing = formatReleaseTiming(opts.releaseAt);
  if (
    timing &&
    !fullMessage.includes("payment release") &&
    !fullMessage.includes("until")
  ) {
    fullMessage = `${fullMessage} ${timing}`.trim();
  }

  // Indoor record — never block the push
  let doc: unknown = null;
  try {
    const base: Record<string, unknown> = {
      user: userId,
      type,
      title: opts.title,
      message: fullMessage,
      isRead: false,
      link: opts.link || "",
    };
    if (isObjectIdLike(opts.orderId)) base.order = opts.orderId;
    if (opts.orderNumber) base.orderNumber = opts.orderNumber;
    if (isObjectIdLike(opts.conversationId))
      base.conversation = opts.conversationId;
    if (isObjectIdLike(opts.productId)) base.product = opts.productId;
    if (opts.productName) base.productName = opts.productName;
    if (isObjectIdLike(opts.contactId)) base.contact = opts.contactId;
    if (isObjectIdLike(opts.reportId)) base.report = opts.reportId;
    if (isObjectIdLike(opts.announcementId))
      base.announcement = opts.announcementId;

    try {
      doc = await Notification.create(base);
    } catch (firstErr) {
      console.error("[notify] indoor create failed, retry general:", firstErr);
      doc = await Notification.create({
        user: userId,
        type: "general",
        title: opts.title,
        message: fullMessage,
        isRead: false,
        link: opts.link || "",
        orderNumber: opts.orderNumber || undefined,
        productName: opts.productName || undefined,
      });
    }
  } catch (indoorErr) {
    console.error("[notify] indoor notification skipped:", indoorErr);
  }

  if (!opts.skipPush) {
    try {
      await pushNative({
        userId,
        type,
        title: opts.title,
        body: fullMessage,
        orderId: opts.orderId,
        orderNumber: opts.orderNumber,
        conversationId: opts.conversationId,
        productId: opts.productId,
        link: opts.link,
        releaseAt: opts.releaseAt
          ? new Date(opts.releaseAt).toISOString()
          : undefined,
      });
    } catch (err) {
      console.error("[notify] native push failed:", err);
    }
  }

  if (opts.alsoEmailSeller) {
    const kind: SellerEmailKind =
      opts.emailKind ||
      (type === "payment_released"
        ? "payment_released"
        : type === "ship_required"
          ? "ship_required"
          : type === "new_order"
            ? "new_order"
            : type === "order_delivered"
              ? "order_delivered"
              : "new_order");

    // Fire-and-forget style: already catch-inside
    await deliverSellerEmailAndWhatsApp({
      userId,
      kind,
      title: opts.title,
      message: fullMessage,
      orderId: opts.orderId,
      orderNumber: opts.orderNumber,
      productName: opts.productName,
      amountLabel: opts.amountLabel,
    });
  }

  return doc;
}

async function pushNative(opts: {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  orderId?: string;
  orderNumber?: string;
  conversationId?: string;
  productId?: string;
  link?: string;
  releaseAt?: string;
}) {
  if (!isObjectIdLike(opts.userId)) {
    console.warn("[pushNative] userId is not an ObjectId", opts.userId);
    return;
  }

  const user = await User.findById(opts.userId)
    .select("expoPushToken pushEnabled")
    .lean();

  const token = String((user as any)?.expoPushToken || "").trim();
  if (!user) {
    console.warn("[pushNative] user not found", opts.userId);
    return;
  }
  if ((user as any)?.pushEnabled === false) {
    console.warn("[pushNative] push disabled", opts.userId);
    return;
  }
  if (!token) {
    console.warn("[pushNative] no expoPushToken on user", opts.userId);
    return;
  }

  console.log(
    "[pushNative] sending",
    opts.type,
    "to",
    opts.userId,
    token.slice(0, 28)
  );

  await sendPushToToken({
    token,
    title: opts.title,
    body: opts.body,
    priority: "high",
    data: {
      type: opts.type,
      orderId: opts.orderId || "",
      orderNumber: opts.orderNumber || "",
      conversationId: opts.conversationId || "",
      productId: opts.productId || "",
      link: opts.link || "",
      releaseAt: opts.releaseAt || "",
    },
  });
}

/** Payment confirmed → seller must ship (indoor + push + email). */
export async function notifySellerShipRequired(opts: {
  sellerId: string;
  orderId: string;
  orderNumber: string;
  productName?: string;
  amountLabel?: string;
}) {
  const name = opts.productName ? ` | ${opts.productName}` : "";
  const amountBit = opts.amountLabel ? ` Paid ${opts.amountLabel}.` : "";
  return sendNotification({
    userId: opts.sellerId,
    type: "ship_required",
    title: "Ship this order now",
    message: `Payment confirmed for ${opts.orderNumber}${name}.${amountBit} Pack and ship as soon as you can.`,
    orderId: opts.orderId,
    orderNumber: opts.orderNumber,
    productName: opts.productName,
    link: `/seller/orders/${opts.orderId}`,
    alsoEmailSeller: true,
    emailKind: "ship_required",
    amountLabel: opts.amountLabel,
  });
}

/** New paid order summary for seller (indoor + push + email). */
export async function notifySellerNewOrder(opts: {
  sellerId: string;
  orderId: string;
  orderNumber: string;
  productName?: string;
  amountLabel?: string;
}) {
  const name = opts.productName ? ` (${opts.productName})` : "";
  const amt = opts.amountLabel ? ` · ${opts.amountLabel}` : "";
  return sendNotification({
    userId: opts.sellerId,
    type: "new_order",
    title: "Payment confirmed — ship now",
    message: `You have a paid order ${opts.orderNumber}${name}${amt}. Open your seller dashboard to fulfil it.`,
    orderId: opts.orderId,
    orderNumber: opts.orderNumber,
    productName: opts.productName,
    link: `/seller/orders/${opts.orderId}`,
    alsoEmailSeller: true,
    emailKind: "new_order",
    amountLabel: opts.amountLabel,
  });
}

/** Payout completed (indoor + push + email). */
export async function notifySellerPaymentReleased(opts: {
  sellerId: string;
  orderId: string;
  orderNumber: string;
  amountLabel?: string;
}) {
  const amt = opts.amountLabel ? ` (${opts.amountLabel})` : "";
  return sendNotification({
    userId: opts.sellerId,
    type: "payment_released",
    title: "Payout released",
    message: `Your payout for ${opts.orderNumber}${amt} has been released to your payout account.`,
    orderId: opts.orderId,
    orderNumber: opts.orderNumber,
    link: `/seller/orders/${opts.orderId}`,
    alsoEmailSeller: true,
    emailKind: "payment_released",
    amountLabel: opts.amountLabel,
  });
}

/** Payout failed or blocked (indoor + push + email). */
export async function notifySellerPayoutFailed(opts: {
  sellerId: string;
  orderId: string;
  orderNumber: string;
  reason?: string;
  amountLabel?: string;
}) {
  const reason = String(opts.reason || "Transfer could not be completed")
    .trim()
    .slice(0, 200);
  const amt = opts.amountLabel ? ` (${opts.amountLabel})` : "";
  return sendNotification({
    userId: opts.sellerId,
    type: "general",
    title: "Payout needs attention",
    message: `We could not complete the payout for ${opts.orderNumber}${amt}. ${reason}. Check your bank / Connect details in seller settings, then contact Plazore if it persists.`,
    orderId: opts.orderId,
    orderNumber: opts.orderNumber,
    link: `/seller/orders/${opts.orderId}`,
    alsoEmailSeller: true,
    emailKind: "payout_failed",
    amountLabel: opts.amountLabel,
  });
}

export async function notifyBuyerConfirmDelivery(opts: {
  buyerId: string;
  orderId: string;
  orderNumber: string;
  productName?: string;
  releaseAt?: Date | string | null;
}) {
  const name = opts.productName ? ` (${opts.productName})` : "";
  return sendNotification({
    userId: opts.buyerId,
    type: "confirm_delivery",
    title: "Confirm you received your order",
    message: `Order ${opts.orderNumber}${name} was delivered. Confirm receipt so the seller can get paid.`,
    orderId: opts.orderId,
    orderNumber: opts.orderNumber,
    productName: opts.productName,
    releaseAt: opts.releaseAt,
    link: `/orders/${opts.orderId}`,
  });
}

export async function notifyBuyerPaymentTiming(opts: {
  buyerId: string;
  orderId: string;
  orderNumber: string;
  releaseAt?: Date | string | null;
}) {
  return sendNotification({
    userId: opts.buyerId,
    type: "payment_pending_release",
    title: "Thanks — delivery confirmed",
    message: `You confirmed ${opts.orderNumber}. Seller payout is on the way.`,
    orderId: opts.orderId,
    orderNumber: opts.orderNumber,
    releaseAt: opts.releaseAt,
    link: `/orders/${opts.orderId}`,
  });
}

export async function notifyShowroomRefresh(opts: {
  userId: string;
  rooms: number[];
}) {
  const labels: string[] = [];
  if (opts.rooms.includes(1)) labels.push("Expanded View");
  if (opts.rooms.includes(2)) labels.push("Private Selection");
  const roomText = labels.length ? labels.join(" & ") : "Showroom";

  return sendNotification({
    userId: opts.userId,
    type: "showroom_refresh",
    title: "Showroom updated",
    message: `${roomText} has new picks for you. Take a look.`,
    link: "/showroom",
  });
}

export default sendNotification;