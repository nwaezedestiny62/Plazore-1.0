/**
 * Plazore — seller transactional email (Resend).
 * Never throws to callers: returns { sent, error? }.
 * WhatsApp is intentionally not sent here yet (Business API required).
 */

export type SellerEmailKind =
  | "new_order"
  | "ship_required"
  | "payment_released"
  | "payout_failed"
  | "order_delivered";

export type SellerEmailPayload = {
  to: string;
  sellerName?: string;
  storeName?: string;
  kind: SellerEmailKind;
  title: string;
  message: string;
  orderNumber?: string;
  orderId?: string;
  amountLabel?: string;
  productName?: string;
};

const APP_URL = (
  process.env.PUBLIC_APP_URL ||
  process.env.WEB_APP_URL ||
  process.env.CLIENT_URL ||
  "https://plazorev1.vercel.app"
).replace(/\/$/, "");

function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sellerOrderUrl(orderId?: string) {
  if (!orderId) return `${APP_URL}/seller`;
  return `${APP_URL}/seller/orders/${orderId}`;
}

function kindAccent(kind: SellerEmailKind): string {
  switch (kind) {
    case "payment_released":
      return "#00E575";
    case "payout_failed":
      return "#F59E0B";
    case "ship_required":
    case "new_order":
      return "#3B82F6";
    default:
      return "#00E575";
  }
}

function buildHtml(payload: SellerEmailPayload): string {
  const accent = kindAccent(payload.kind);
  const name =
    payload.storeName || payload.sellerName || "Seller";
  const orderLine = payload.orderNumber
    ? `<p style="margin:0 0 8px;color:#444;font-size:14px">Order <strong>${escapeHtml(
        payload.orderNumber
      )}</strong>${
        payload.productName
          ? ` · ${escapeHtml(payload.productName)}`
          : ""
      }</p>`
    : "";
  const amountLine = payload.amountLabel
    ? `<p style="margin:0 0 16px;color:#111;font-size:15px;font-weight:600">${escapeHtml(
        payload.amountLabel
      )}</p>`
    : "";
  const ctaHref = sellerOrderUrl(payload.orderId);
  const ctaLabel =
    payload.kind === "payment_released"
      ? "View payout details"
      : payload.kind === "payout_failed"
        ? "Review payout status"
        : "Open order in seller dashboard";

  return `
  <div style="font-family:system-ui,-apple-system,sans-serif;max-width:560px;margin:0 auto;color:#111;background:#fff">
    <div style="padding:20px 24px;border-bottom:3px solid ${accent}">
      <p style="margin:0;font-size:11px;font-weight:700;letter-spacing:0.14em;color:${accent}">PLAZORE</p>
      <h1 style="margin:8px 0 0;font-size:20px;line-height:1.3">${escapeHtml(
        payload.title
      )}</h1>
    </div>
    <div style="padding:24px">
      <p style="margin:0 0 12px;color:#444;line-height:1.55">Hi ${escapeHtml(
        name
      )},</p>
      <p style="margin:0 0 16px;color:#333;line-height:1.55">${escapeHtml(
        payload.message
      )}</p>
      ${orderLine}
      ${amountLine}
      <p style="margin:28px 0 8px">
        <a href="${ctaHref}"
           style="display:inline-block;background:${accent};color:#041412;font-weight:700;
                  text-decoration:none;padding:12px 20px;border-radius:10px">
          ${escapeHtml(ctaLabel)}
        </a>
      </p>
      <p style="margin:24px 0 0;color:#999;font-size:12px;line-height:1.5">
        You are receiving this because you sell on Plazore.
        Indoor notifications and app push (if enabled) are also updated.
      </p>
    </div>
  </div>`;
}

/**
 * Send one transactional email to a seller.
 * Safe to call without RESEND_API_KEY — returns sent:false.
 */
export async function sendSellerTransactionalEmail(
  payload: SellerEmailPayload
): Promise<{ sent: boolean; error?: string }> {
  const to = String(payload.to || "")
    .trim()
    .toLowerCase();
  if (!to || !to.includes("@")) {
    return { sent: false, error: "Missing or invalid seller email" };
  }

  const apiKey = process.env.RESEND_API_KEY;
  const from =
    process.env.SELLER_NOTIFY_FROM_EMAIL ||
    process.env.RESEND_FROM_EMAIL ||
    process.env.ADMIN_INVITE_FROM_EMAIL ||
    "Plazore <onboarding@resend.dev>";

  if (!apiKey) {
    console.warn(
      "[seller-email] RESEND_API_KEY not set — skipped",
      payload.kind,
      to
    );
    return {
      sent: false,
      error: "Email provider not configured (RESEND_API_KEY)",
    };
  }

  const subject =
    payload.orderNumber != null && payload.orderNumber !== ""
      ? `${payload.title} · ${payload.orderNumber}`
      : payload.title;

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        html: buildHtml(payload),
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      console.error("[seller-email] Resend error:", res.status, body);
      return { sent: false, error: `Email failed (${res.status})` };
    }

    return { sent: true };
  } catch (e: any) {
    console.error("[seller-email] send failed:", e?.message || e);
    return { sent: false, error: e?.message || "Email send failed" };
  }
}

/**
 * Future WhatsApp Business API hook.
 * From number (business): 08139944160 — do not send until Cloud API / BSP is live.
 */
export async function sendSellerWhatsAppStub(_opts: {
  phone: string;
  kind: SellerEmailKind;
  text: string;
}): Promise<{ sent: boolean; error?: string }> {
  // Intentionally no-op until WhatsApp Business is configured.
  // Env example when ready:
  //   WHATSAPP_ENABLED=true
  //   WHATSAPP_FROM=2348139944160
  //   WHATSAPP_TOKEN=...
  if (process.env.WHATSAPP_ENABLED !== "true") {
    return { sent: false, error: "WhatsApp not enabled" };
  }
  console.warn(
    "[seller-whatsapp] enabled but provider not implemented — skipped"
  );
  return { sent: false, error: "WhatsApp provider not implemented" };
}