"use client";

import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { clearCart } from "@/lib/cart";

const BASE =
  process.env.NEXT_PUBLIC_API_URL || "https://plazore-api.onrender.com/api";

type Phase = "checking" | "paid" | "failed";

function CallbackInner() {
  const params = useSearchParams();
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const [phase, setPhase] = useState<Phase>("checking");
  const [message, setMessage] = useState("Confirming your payment…");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderNumber, setOrderNumber] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoaded) return;

    const reference =
      params.get("reference") || params.get("trxref") || "";

    if (!reference) {
      setPhase("failed");
      setMessage("No payment reference was returned.");
      return;
    }

    if (!isSignedIn) {
      setPhase("failed");
      setMessage("Sign in again so we can confirm this payment.");
      return;
    }

    let cancelled = false;

    (async () => {
      try {
        const token = await getToken();
        if (!token) throw new Error("Sign in required");

        const res = await fetch(`${BASE}/payments/verify`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ reference }),
        });
        const body = await res.json().catch(() => ({}));
        if (cancelled) return;

        const data = body.data || body;
        const paid =
          res.ok &&
          (data.verified === true ||
            data.orderPlaced === true ||
            data.paymentStatus === "paid" ||
            data.status === "success");

        if (!paid) {
          setPhase("failed");
          setMessage(
            body.message ||
              "Payment was not completed. Nothing was marked as paid."
          );
          return;
        }

        try {
          clearCart();
        } catch {
          /* ignore */
        }

        setOrderId(data.orderId ? String(data.orderId) : null);
        setOrderNumber(data.orderNumber ? String(data.orderNumber) : null);
        setPhase("paid");
        setMessage("Payment received. Your order is placed.");
      } catch (err: any) {
        if (cancelled) return;
        setPhase("failed");
        setMessage(err?.message || "Could not confirm the payment.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, getToken, params]);

  return (
    <main
      style={{
        minHeight: "100vh",
        background: "#090B0F",
        color: "#F4F4F5",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
        fontFamily: "inherit",
      }}
    >
      <section style={{ maxWidth: 420, textAlign: "center" }}>
        <p style={{ letterSpacing: "0.18em", fontSize: 12, color: "#00E575" }}>
          PLAZORE
        </p>
        <h1 style={{ fontSize: 28, margin: "12px 0" }}>
          {phase === "checking"
            ? "Confirming payment"
            : phase === "paid"
              ? "Order placed"
              : "Payment not completed"}
        </h1>
        <p style={{ color: "#A1A1AA", lineHeight: 1.5 }}>{message}</p>
        {orderNumber ? (
          <p style={{ marginTop: 12 }}>Order {orderNumber}</p>
        ) : null}
        <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 28 }}>
          {phase === "paid" && orderId ? (
            <Link href={`/orders/${orderId}`} style={{ color: "#00E575" }}>
              View order
            </Link>
          ) : null}
          <Link href={phase === "paid" ? "/orders" : "/checkout"} style={{ color: "#F4F4F5" }}>
            {phase === "paid" ? "All orders" : "Back to checkout"}
          </Link>
        </div>
      </section>
    </main>
  );
}

export default function CheckoutCallbackPage() {
  return (
    <Suspense fallback={null}>
      <CallbackInner />
    </Suspense>
  );
}