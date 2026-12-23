"use client";

import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { clearCart } from "@/lib/cart";

const BASE =
  process.env.NEXT_PUBLIC_API_URL || "https://plazore-api.onrender.com/api";

type Phase = "checking" | "paid" | "failed";

function CallbackInner() {
  const params = useSearchParams();
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const [phase, setPhase] = useState<Phase>("checking");
  const [message, setMessage] = useState("Holding the floor while we confirm.");
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderNumber, setOrderNumber] = useState<string | null>(null);

  useEffect(() => {
    if (!isLoaded) return;

    const reference = params.get("reference") || params.get("trxref") || "";

    if (!reference) {
      setPhase("failed");
      setMessage("Paystack did not return a payment reference.");
      return;
    }

    if (!isSignedIn) {
      setPhase("failed");
      setMessage("Sign in again so this payment can be attached to your order.");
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
            body.message || "This payment was not completed. The order is not paid."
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
        setMessage("The payment landed. Your order is now with the seller.");
      } catch (err: any) {
        if (cancelled) return;
        setPhase("failed");
        setMessage(err?.message || "We could not confirm this payment.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, getToken, params]);

  const title =
    phase === "paid"
      ? "Order placed"
      : phase === "failed"
        ? "Not completed"
        : "Confirming";

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#090B0F] text-[#F5F7FA]">
      <style>{`
        @keyframes plazore-drift {
          0% { transform: translate3d(-8%, -6%, 0) scale(1); }
          50% { transform: translate3d(6%, 4%, 0) scale(1.08); }
          100% { transform: translate3d(-8%, -6%, 0) scale(1); }
        }
        @keyframes plazore-arc {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes plazore-rise {
          from { opacity: 0; transform: translateY(18px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .plazore-rise { animation: plazore-rise 900ms cubic-bezier(0.22, 1, 0.36, 1) both; }
      `}</style>

      <div
        className="pointer-events-none absolute -left-32 top-[-10%] h-[520px] w-[520px] rounded-full opacity-80 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(0,229,117,0.28), rgba(20,184,166,0.05) 55%, transparent 70%)",
          animation: "plazore-drift 18s cubic-bezier(0.45, 0, 0.55, 1) infinite",
        }}
      />
      <div
        className="pointer-events-none absolute -right-24 bottom-[-12%] h-[560px] w-[560px] rounded-full opacity-80 blur-3xl"
        style={{
          background:
            "radial-gradient(circle, rgba(37,99,235,0.32), rgba(20,184,166,0.06) 50%, transparent 72%)",
          animation: "plazore-drift 22s cubic-bezier(0.45, 0, 0.55, 1) infinite reverse",
        }}
      />

      <div className="relative z-10 flex min-h-screen flex-col items-center justify-center px-6 py-16">
        <img
          src="/logo-4.png"
          alt="Plazore"
          draggable={false}
          className="plazore-rise mb-10 h-9 w-auto object-contain"
        />

        <div
          className="plazore-rise relative flex h-28 w-28 items-center justify-center"
          style={{ animationDelay: "120ms" }}
        >
          <div
            className="absolute inset-0 rounded-full"
            style={{
              background:
                "conic-gradient(from 120deg, transparent 0 62%, #00E575 78%, #14B8A6 88%, #2563EB 100%)",
              animation:
                phase === "checking"
                  ? "plazore-arc 2.8s cubic-bezier(0.45, 0.05, 0.55, 0.95) infinite"
                  : "none",
              opacity: phase === "failed" ? 0.35 : 1,
              mask: "radial-gradient(farthest-side, transparent calc(100% - 2px), #000 0)",
              WebkitMask:
                "radial-gradient(farthest-side, transparent calc(100% - 2px), #000 0)",
            }}
          />
          <div className="absolute inset-[14px] rounded-full bg-[#090B0F]" />
          <span
            className="relative font-[family-name:var(--font-space)] text-[11px] tracking-[0.22em]"
            style={{
              backgroundImage: "linear-gradient(90deg,#00E575,#14B8A6,#2563EB)",
              WebkitBackgroundClip: "text",
              color: "transparent",
            }}
          >
            {phase === "paid" ? "PAID" : phase === "failed" ? "HOLD" : "LIVE"}
          </span>
        </div>

        <div
          className="plazore-rise mt-10 max-w-md text-center"
          style={{ animationDelay: "220ms" }}
        >
          <p className="font-[family-name:var(--font-space)] text-[11px] font-medium uppercase tracking-[0.28em] text-white/45">
            Checkout
          </p>
          <h1 className="mt-3 font-[family-name:var(--font-space)] text-4xl font-medium tracking-[-0.03em] sm:text-5xl">
            {title}
          </h1>
          <p className="mx-auto mt-4 max-w-sm font-[family-name:var(--font-manrope)] text-[15px] leading-7 text-[#A7ADB8]">
            {message}
          </p>
          {orderNumber ? (
            <p className="mt-5 font-[family-name:var(--font-space)] text-sm tracking-[0.16em] text-white/80">
              {orderNumber}
            </p>
          ) : null}
        </div>

        <div
          className="plazore-rise mt-10 flex flex-wrap items-center justify-center gap-3"
          style={{ animationDelay: "340ms" }}
        >
          {phase === "paid" && orderId ? (
            <Link
              href={`/orders/${orderId}`}
              className="rounded-full px-6 py-3 font-[family-name:var(--font-space)] text-[13px] tracking-wide text-[#07110C]"
              style={{ backgroundImage: "linear-gradient(90deg,#00E575,#14B8A6 55%,#2563EB)" }}
            >
              View order
            </Link>
          ) : null}
          <Link
            href={phase === "paid" ? "/orders" : phase === "failed" ? "/checkout" : "/"}
            className="rounded-full border border-white/10 bg-white/[0.03] px-6 py-3 font-[family-name:var(--font-space)] text-[13px] tracking-wide text-[#F5F7FA] transition duration-500 hover:border-white/25"
          >
            {phase === "paid"
              ? "All orders"
              : phase === "failed"
                ? "Return to checkout"
                : "Back to the mall"}
          </Link>
        </div>
      </div>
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