/**
 * Plazore — seller payout service.
 *
 * Success → notifySellerPaymentReleased (indoor + push + email).
 * Failure / incomplete bank → notifySellerPayoutFailed (indoor + push + email).
 * Notifications never block the payout transaction path.
 */

import crypto from "crypto";
import Order from "../models/Order.js";
import User from "../models/User.js";
import Payment from "../models/Payment.js";
import Payout from "../models/Payout.js";
import {
  calculateSellerPayout,
  PLAZORE_TRANSACTION_FEE_RATE,
  toPaystackAmount,
  currencyForRegion,
} from "../config/payment.js";
import {
  createTransferRecipient,
  initiateTransfer,
} from "./paystack/transfers.js";
import { isPaystackConfigured } from "./paystack/client.js";
import { isStripeConfigured } from "./stripe/client.js";
import { createTransfer as createStripeTransfer } from "./stripe/transfers.js";
import { writePaymentAudit } from "../utils/paymentAudit.js";
import {
  sendNotification,
  notifySellerPaymentReleased,
  notifySellerPayoutFailed,
} from "../utils/sendNotification.js";
import { formatMoney } from "../utils/formatMoney.js";

function generatePayoutRef(): string {
  return `PLZPO_${Date.now().toString(36).toUpperCase()}_${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;
}

/**
 * Mark delivery confirmed (buyer or auto) and make payout eligible.
 * Does NOT transfer money yet — that is processSellerPayout / job.
 */
export async function markDeliveryConfirmed(
  orderId: string,
  mode: "buyer" | "auto",
  actorId?: string
) {
  const order = await Order.findById(orderId);
  if (!order) {
    throw Object.assign(new Error("Order not found"), { statusCode: 404 });
  }

  if (order.orderStatus !== "Delivered") {
    throw Object.assign(new Error("Order is not in Delivered state"), {
      statusCode: 400,
    });
  }

  const conf = (order as any).buyerConfirmation || {};
  if (conf.status === "confirmed" || conf.status === "auto_confirmed") {
    return { order, already: true };
  }
  if (conf.status === "issue_reported") {
    throw Object.assign(new Error("Active delivery issue — cannot confirm"), {
      statusCode: 400,
    });
  }
  if ((order as any).paymentLifecycle === "DISPUTED") {
    throw Object.assign(new Error("Order is disputed"), { statusCode: 400 });
  }

  const fees =
    (order as any).feeBreakdown ||
    calculateSellerPayout(order.subtotal, order.shippingCost);

  (order as any).buyerConfirmation = {
    ...conf,
    status: mode === "auto" ? "auto_confirmed" : "confirmed",
    confirmedAt: new Date(),
  };
  (order as any).payout = {
    status: "eligible",
    eligibleAt: new Date(),
    blockedReason: "",
    amount: fees.sellerPayoutAmount,
    platformFee: fees.platformFee,
  };
  (order as any).paymentLifecycle = "DELIVERY_CONFIRMED";
  await order.save();

  await writePaymentAudit({
    order: order._id.toString(),
    payment: (order as any).paymentRef?.toString?.() || null,
    action:
      mode === "auto"
        ? "delivery.auto_confirmed"
        : "delivery.confirmed_by_buyer",
    actorType: mode === "auto" ? "system" : "buyer",
    actorId: actorId || null,
    toLifecycle: "DELIVERY_CONFIRMED",
    amount: fees.sellerPayoutAmount,
  });

  await sendNotification({
    userId: order.seller.toString(),
    type: "order_delivered",
    title: "Delivery confirmed — payout pending",
    message: `Delivery confirmed for ${order.orderNumber}. Payout will be processed shortly.`,
    orderId: order._id.toString(),
    orderNumber: order.orderNumber,
    link: `/seller/orders/${order._id}`,
  }).catch(() => {});

  return { order, already: false };
}

/**
 * Initiate seller payout for an eligible order.
 * - Paystack-paid → Paystack Transfer
 * - Stripe-paid → Stripe Connect Transfer (requires seller.stripeAccountId)
 * Guarded against double payout.
 */
export async function processSellerPayout(
  orderId: string,
  opts?: { triggeredBy?: "system" | "admin" | "manual"; adminId?: string }
) {
  const order = await Order.findById(orderId);
  if (!order) {
    throw Object.assign(new Error("Order not found"), { statusCode: 404 });
  }

  if (order.paymentStatus !== "paid") {
    throw Object.assign(new Error("Order is not paid"), { statusCode: 400 });
  }
  if ((order as any).paymentLifecycle === "DISPUTED") {
    throw Object.assign(new Error("Order is disputed"), { statusCode: 400 });
  }
  if ((order as any).paymentLifecycle === "SELLER_PAID") {
    throw Object.assign(new Error("Seller already paid"), { statusCode: 400 });
  }
  if ((order as any).paymentLifecycle === "REFUNDED") {
    throw Object.assign(new Error("Order was refunded"), { statusCode: 400 });
  }

  const payoutStatus = (order as any).payout?.status;
  if (!["eligible", "queued", "failed"].includes(String(payoutStatus))) {
    throw Object.assign(
      new Error(`Payout not eligible (status: ${payoutStatus})`),
      { statusCode: 400 }
    );
  }

  const existing = await Payout.findOne({
    order: order._id,
    status: { $in: ["success", "initiated"] },
  });
  if (existing) {
    throw Object.assign(new Error("Payout already initiated or completed"), {
      statusCode: 400,
    });
  }

  const seller = await User.findById(order.seller);
  if (!seller) {
    throw Object.assign(new Error("Seller not found"), { statusCode: 404 });
  }

  const payment = await Payment.findOne({ order: order._id });
  if (!payment) {
    throw Object.assign(new Error("Paid order has no payment record"), {
      statusCode: 400,
    });
  }

  const paymentProvider = String(
    payment.provider || order.paymentMethod || "paystack"
  ).toLowerCase();

  const fees =
    (order as any).feeBreakdown ||
    calculateSellerPayout(order.subtotal, order.shippingCost);
  const currency =
    fees.currency ||
    payment.currency ||
    currencyForRegion(String((order as any).region || "NG"));

  const amountLabel = formatMoney(fees.sellerPayoutAmount, currency);
  const reference = generatePayoutRef();

  // ── Stripe-paid orders → Connect transfer ──
  if (paymentProvider === "stripe") {
    if (!isStripeConfigured()) {
      throw Object.assign(
        new Error(
          "Stripe not configured — cannot process Stripe-order payouts"
        ),
        { statusCode: 503 }
      );
    }

    const stripeAccountId =
      (seller as any).stripeAccountId ||
      (seller as any).stripeConnectAccountId ||
      null;

    if (!stripeAccountId) {
      let payoutDoc = await Payout.findOne({ order: order._id });
      const note =
        "Seller has no Stripe Connect account (acct_…). Complete Connect onboarding, then retry.";
      if (!payoutDoc) {
        payoutDoc = await Payout.create({
          order: order._id,
          payment: payment._id,
          seller: order.seller,
          provider: "stripe",
          grossAmount: fees.grossAmount,
          platformFee: fees.platformFee,
          platformFeeRate: PLAZORE_TRANSACTION_FEE_RATE,
          shippingCost: order.shippingCost,
          subtotal: order.subtotal,
          amount: fees.sellerPayoutAmount,
          amountMinor: toPaystackAmount(fees.sellerPayoutAmount, currency),
          currency,
          status: "queued",
          reference,
          bankSnapshot: {
            bankName: (seller as any).payout?.bankName || "",
            accountName: (seller as any).payout?.accountName || "",
            accountNumberLast4: String(
              (seller as any).payout?.accountNumber || ""
            ).slice(-4),
            accountNumber: (seller as any).payout?.accountNumber || "",
          },
          triggeredBy: opts?.triggeredBy || "system",
          adminId: opts?.adminId || null,
          failureReason: note,
        });
      } else {
        payoutDoc.reference = reference;
        payoutDoc.status = "queued";
        payoutDoc.provider = "stripe";
        payoutDoc.failureReason = note;
        await payoutDoc.save();
      }

      (order as any).payout = {
        status: "queued",
        eligibleAt: (order as any).payout?.eligibleAt,
        blockedReason: note,
        amount: fees.sellerPayoutAmount,
        platformFee: fees.platformFee,
        reference,
        payoutDocId: payoutDoc._id,
      };
      (order as any).paymentLifecycle = "SELLER_PAYOUT_PENDING";
      await order.save();

      await writePaymentAudit({
        order: order._id.toString(),
        payment: payment._id.toString(),
        payout: payoutDoc._id.toString(),
        action: "payout.queued_stripe_no_connect",
        actorType: opts?.triggeredBy === "admin" ? "admin" : "system",
        actorId: opts?.adminId || null,
        toLifecycle: "SELLER_PAYOUT_PENDING",
        amount: fees.sellerPayoutAmount,
        currency,
        reference,
        meta: { provider: "stripe", note },
      });

      // Inform seller — Connect still required
      await notifySellerPayoutFailed({
        sellerId: order.seller.toString(),
        orderId: order._id.toString(),
        orderNumber: String(order.orderNumber || ""),
        reason: note,
        amountLabel,
      }).catch(() => {});

      return {
        payout: payoutDoc,
        order,
        transfer: null,
        provider: "stripe" as const,
        queuedOnly: true,
      };
    }

    let payoutDoc = await Payout.findOne({ order: order._id });
    if (!payoutDoc) {
      payoutDoc = await Payout.create({
        order: order._id,
        payment: payment._id,
        seller: order.seller,
        provider: "stripe",
        grossAmount: fees.grossAmount,
        platformFee: fees.platformFee,
        platformFeeRate: PLAZORE_TRANSACTION_FEE_RATE,
        shippingCost: order.shippingCost,
        subtotal: order.subtotal,
        amount: fees.sellerPayoutAmount,
        amountMinor: toPaystackAmount(fees.sellerPayoutAmount, currency),
        currency,
        status: "queued",
        reference,
        bankSnapshot: {
          bankName: "Stripe Connect",
          accountName: (seller as any).storeName || seller.name || "",
          accountNumberLast4: String(stripeAccountId).slice(-4),
          accountNumber: stripeAccountId,
        },
        triggeredBy: opts?.triggeredBy || "system",
        adminId: opts?.adminId || null,
      });
    } else {
      payoutDoc.reference = reference;
      payoutDoc.status = "queued";
      payoutDoc.provider = "stripe";
      await payoutDoc.save();
    }

    (order as any).payout = {
      status: "queued",
      eligibleAt: (order as any).payout?.eligibleAt,
      blockedReason: "",
      amount: fees.sellerPayoutAmount,
      platformFee: fees.platformFee,
      reference,
      payoutDocId: payoutDoc._id,
    };
    (order as any).paymentLifecycle = "SELLER_PAYOUT_PENDING";
    await order.save();

    try {
      const sourceCharge =
        (payment as any).stripeChargeId ||
        (payment as any).providerChargeId ||
        undefined;

      const transfer = await createStripeTransfer({
        amountMajor: fees.sellerPayoutAmount,
        currency,
        destination: stripeAccountId,
        reference,
        orderId: order._id.toString(),
        orderNumber: order.orderNumber,
        sourceTransaction: sourceCharge,
        description: `Plazore payout ${order.orderNumber}`,
      });

      payoutDoc.status = "initiated";
      payoutDoc.providerTransferCode = transfer.transferId;
      payoutDoc.providerTransferId = transfer.transferId;
      payoutDoc.initiatedAt = new Date();
      await payoutDoc.save();

      (order as any).payout.status = "initiated";
      await order.save();

      await writePaymentAudit({
        order: order._id.toString(),
        payment: payment._id.toString(),
        payout: payoutDoc._id.toString(),
        action: "payout.initiated",
        actorType: opts?.triggeredBy === "admin" ? "admin" : "system",
        actorId: opts?.adminId || null,
        toLifecycle: "SELLER_PAYOUT_PENDING",
        amount: fees.sellerPayoutAmount,
        currency,
        reference,
        meta: { provider: "stripe", transferId: transfer.transferId },
      });

      // Optimistic success; transfer.paid webhook also calls markPayoutSuccess (idempotent)
      await markPayoutSuccess(reference, {
        transferId: transfer.transferId,
        source: "stripe_transfer_create",
      }).catch(() => {});

      return {
        payout: payoutDoc,
        order,
        transfer,
        provider: "stripe" as const,
        queuedOnly: false,
      };
    } catch (err: any) {
      payoutDoc.status = "failed";
      payoutDoc.failureReason = err.message || "Stripe transfer failed";
      await payoutDoc.save();
      (order as any).payout.status = "failed";
      (order as any).payout.blockedReason = payoutDoc.failureReason;
      await order.save();

      await writePaymentAudit({
        order: order._id.toString(),
        payout: payoutDoc._id.toString(),
        action: "payout.failed",
        actorType: "system",
        note: payoutDoc.failureReason,
        reference,
        meta: { provider: "stripe" },
      });

      await notifySellerPayoutFailed({
        sellerId: order.seller.toString(),
        orderId: order._id.toString(),
        orderNumber: String(order.orderNumber || ""),
        reason: payoutDoc.failureReason,
        amountLabel,
      }).catch(() => {});

      throw err;
    }
  }

  // ── Paystack path ──
  const bank = (seller as any).payout || {};
  if (!bank.accountNumber || !bank.bankName || !bank.accountName) {
    const reason = "Seller bank details incomplete";
    (order as any).payout = {
      ...(order as any).payout,
      status: "failed",
      blockedReason: reason,
    };
    await order.save();

    await notifySellerPayoutFailed({
      sellerId: order.seller.toString(),
      orderId: order._id.toString(),
      orderNumber: String(order.orderNumber || ""),
      reason,
      amountLabel,
    }).catch(() => {});

    throw Object.assign(
      new Error("Seller has not completed payout bank details"),
      { statusCode: 400 }
    );
  }

  if (!isPaystackConfigured()) {
    throw Object.assign(
      new Error("Paystack not configured — cannot transfer"),
      { statusCode: 503 }
    );
  }

  const bankCode =
    (bank as any).bankCode || process.env.PAYSTACK_DEFAULT_BANK_CODE;
  if (!bankCode) {
    const reason =
      "Seller bank code missing. Add bankCode to seller payout profile or set PAYSTACK_DEFAULT_BANK_CODE for testing.";
    await notifySellerPayoutFailed({
      sellerId: order.seller.toString(),
      orderId: order._id.toString(),
      orderNumber: String(order.orderNumber || ""),
      reason,
      amountLabel,
    }).catch(() => {});

    throw Object.assign(new Error(reason), { statusCode: 400 });
  }

  let recipientCode = (seller as any).paystackRecipientCode;
  if (!recipientCode) {
    const recipient = await createTransferRecipient({
      name: bank.accountName,
      account_number: bank.accountNumber,
      bank_code: bankCode,
      currency,
    });
    recipientCode = recipient.recipient_code;
    await User.findByIdAndUpdate(seller._id, {
      $set: { paystackRecipientCode: recipientCode },
    });
  }

  let payoutDoc = await Payout.findOne({ order: order._id });
  if (!payoutDoc) {
    payoutDoc = await Payout.create({
      order: order._id,
      payment: payment._id,
      seller: order.seller,
      provider: "paystack",
      grossAmount: fees.grossAmount,
      platformFee: fees.platformFee,
      platformFeeRate: PLAZORE_TRANSACTION_FEE_RATE,
      shippingCost: order.shippingCost,
      subtotal: order.subtotal,
      amount: fees.sellerPayoutAmount,
      amountMinor: toPaystackAmount(fees.sellerPayoutAmount, currency),
      currency,
      status: "queued",
      reference,
      recipientCode,
      bankSnapshot: {
        bankName: bank.bankName || "",
        accountName: bank.accountName || "",
        accountNumberLast4: String(bank.accountNumber).slice(-4),
        accountNumber: bank.accountNumber,
      },
      triggeredBy: opts?.triggeredBy || "system",
      adminId: opts?.adminId || null,
    });
  } else {
    payoutDoc.reference = reference;
    payoutDoc.status = "queued";
    payoutDoc.recipientCode = recipientCode;
    payoutDoc.provider = "paystack";
    await payoutDoc.save();
  }

  (order as any).payout = {
    status: "queued",
    eligibleAt: (order as any).payout?.eligibleAt,
    blockedReason: "",
    amount: fees.sellerPayoutAmount,
    platformFee: fees.platformFee,
    reference,
    payoutDocId: payoutDoc._id,
  };
  (order as any).paymentLifecycle = "SELLER_PAYOUT_PENDING";
  await order.save();

  try {
    const transfer = await initiateTransfer({
      amountMajor: fees.sellerPayoutAmount,
      recipientCode,
      reference,
      reason: `Plazore payout ${order.orderNumber}`,
      currency,
    });

    payoutDoc.status = "initiated";
    payoutDoc.providerTransferCode = transfer.transfer_code;
    payoutDoc.providerTransferId = String(transfer.id);
    payoutDoc.initiatedAt = new Date();
    await payoutDoc.save();

    (order as any).payout.status = "initiated";
    await order.save();

    await writePaymentAudit({
      order: order._id.toString(),
      payment: payment._id.toString(),
      payout: payoutDoc._id.toString(),
      action: "payout.initiated",
      actorType: opts?.triggeredBy === "admin" ? "admin" : "system",
      actorId: opts?.adminId || null,
      toLifecycle: "SELLER_PAYOUT_PENDING",
      amount: fees.sellerPayoutAmount,
      currency,
      reference,
      meta: { provider: "paystack" },
    });

    return {
      payout: payoutDoc,
      order,
      transfer,
      provider: "paystack" as const,
      queuedOnly: false,
    };
  } catch (err: any) {
    payoutDoc.status = "failed";
    payoutDoc.failureReason = err.message || "Transfer failed";
    await payoutDoc.save();
    (order as any).payout.status = "failed";
    (order as any).payout.blockedReason = payoutDoc.failureReason;
    await order.save();

    await writePaymentAudit({
      order: order._id.toString(),
      payout: payoutDoc._id.toString(),
      action: "payout.failed",
      actorType: "system",
      note: payoutDoc.failureReason,
      reference,
    });

    await notifySellerPayoutFailed({
      sellerId: order.seller.toString(),
      orderId: order._id.toString(),
      orderNumber: String(order.orderNumber || ""),
      reason: payoutDoc.failureReason,
      amountLabel,
    }).catch(() => {});

    throw err;
  }
}

/** Called from transfer.success (Paystack) or transfer.paid (Stripe). Idempotent. */
export async function markPayoutSuccess(reference: string, payload?: any) {
  const payout = await Payout.findOne({ reference });
  if (!payout) return { ok: false, error: "Payout not found" };
  if (payout.status === "success") return { ok: true, duplicate: true };

  payout.status = "success";
  payout.completedAt = new Date();
  payout.failureReason = "";
  await payout.save();

  const order = await Order.findById(payout.order);
  if (order) {
    (order as any).payout = {
      ...(order as any).payout,
      status: "completed",
      reference: payout.reference,
      blockedReason: "",
    };
    (order as any).paymentLifecycle = "SELLER_PAID";
    await order.save();
  }

  await writePaymentAudit({
    order: payout.order.toString(),
    payout: payout._id.toString(),
    action: "payout.completed",
    actorType: "webhook",
    toLifecycle: "SELLER_PAID",
    amount: payout.amount,
    currency: payout.currency,
    reference,
    meta: payload || {},
  });

  if (order) {
    const amountLabel = formatMoney(
      payout.amount,
      payout.currency || (order as any).currency
    );
    await notifySellerPaymentReleased({
      sellerId: payout.seller.toString(),
      orderId: payout.order.toString(),
      orderNumber: String(order.orderNumber || ""),
      amountLabel,
    }).catch(() => {});
  } else {
    await notifySellerPaymentReleased({
      sellerId: payout.seller.toString(),
      orderId: payout.order.toString(),
      orderNumber: "",
      amountLabel: formatMoney(payout.amount, payout.currency),
    }).catch(() => {});
  }

  return { ok: true, duplicate: false };
}