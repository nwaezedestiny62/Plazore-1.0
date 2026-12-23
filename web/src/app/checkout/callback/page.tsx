"use client";

import Link from "next/link";
import { useAuth } from "@clerk/nextjs";
import { Suspense, useEffect, useLayoutEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { clearCart } from "@/lib/cart";

const BASE =
  process.env.NEXT_PUBLIC_API_URL || "https://plazore-api.onrender.com/api";

type Phase = "checking" | "paid" | "failed";

type Saved = {
  orderId: string | null;
  orderNumber: string | null;
  message: string;
};

function storageKey(reference: string) {
  return `plazore_cb_paid_${reference}`;
}

function readSaved(reference: string): Saved | null {
  if (!reference || typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(storageKey(reference));
    if (!raw) return null;
    return JSON.parse(raw) as Saved;
  } catch {
    return null;
  }
}

function writeSaved(reference: string, saved: Saved) {
  try {
    sessionStorage.setItem(storageKey(reference), JSON.stringify(saved));
  } catch {
    /* ignore */
  }
}

function CallbackInner() {
  const params = useSearchParams();
  const { getToken, isLoaded, isSignedIn } = useAuth();
  const reference = params.get("reference") || params.get("trxref") || "";

  const [phase, setPhase] = useState<Phase>("checking");
  const [seenBefore, setSeenBefore] = useState(false);
  const [message, setMessage] = useState(
    "The floor is quiet. Confirming the payment."
  );
  const [orderId, setOrderId] = useState<string | null>(null);
  const [orderNumber, setOrderNumber] = useState<string | null>(null);

  useLayoutEffect(() => {
    const saved = readSaved(reference);
    if (!saved) return;
    setSeenBefore(true);
    setPhase("paid");
    setMessage(saved.message);
    setOrderId(saved.orderId);
    setOrderNumber(saved.orderNumber);
  }, [reference]);

  useEffect(() => {
    if (!isLoaded || !reference) {
      if (isLoaded && !reference && !seenBefore) {
        setPhase("failed");
        setMessage("Paystack did not return a payment reference.");
      }
      return;
    }

    if (!isSignedIn) {
      if (!seenBefore) {
        setPhase("failed");
        setMessage(
          "Sign in again so this payment can be attached to your order."
        );
      }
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
          if (!readSaved(reference)) {
            setPhase("failed");
            setMessage(
              body.message ||
                "This payment was not completed. The order is not paid."
            );
          }
          return;
        }

        try {
          clearCart();
        } catch {
          /* ignore */
        }

        const next: Saved = {
          orderId: data.orderId ? String(data.orderId) : null,
          orderNumber: data.orderNumber ? String(data.orderNumber) : null,
          message: "The payment landed. Your order is now with the seller.",
        };

        writeSaved(reference, next);
        setOrderId(next.orderId);
        setOrderNumber(next.orderNumber);
        setMessage(next.message);
        setPhase("paid");
      } catch (err: any) {
        if (cancelled || readSaved(reference)) return;
        setPhase("failed");
        setMessage(err?.message || "We could not confirm this payment.");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn, getToken, reference, seenBefore]);

  const title =
    phase === "paid"
      ? "Order placed"
      : phase === "failed"
        ? "Not completed"
        : "Confirming";

  const live = phase === "checking" && !seenBefore;

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#07090C] text-[#F5F7FA]">
      <style>{`
        @keyframes plazore-veil {
          0%   { transform: translate3d(-12%, 0, 0) scaleX(0.78); opacity: 0.28; }
          50%  { transform: translate3d(8%, 0, 0) scaleX(1); opacity: 0.85; }
          100% { transform: translate3d(-12%, 0, 0) scaleX(0.78); opacity: 0.28; }
        }

        @keyframes plazore-sheen {
          0%   { transform: translateX(-130%) skewX(-14deg); opacity: 0; }
          15%  { opacity: 0.95; }
          45%  { opacity: 0.4; }
          100% { transform: translateX(160%) skewX(-14deg); opacity: 0; }
        }

        @keyframes plazore-open {
          0%   {
            clip-path: inset(48% 22% 48% 22%);
            filter: blur(10px);
            opacity: 0.15;
            transform: scale(0.985);
          }
          100% {
            clip-path: inset(0 0 0 0);
            filter: blur(0);
            opacity: 1;
            transform: scale(1);
          }
        }

        @keyframes plazore-rise {
          0%   { opacity: 0; transform: translateY(28px); }
          100% { opacity: 1; transform: translateY(0); }
        }

        @keyframes plazore-line {
          0%   { transform: scaleX(0); opacity: 0; }
          100% { transform: scaleX(1); opacity: 1; }
        }

        .plazore-stage {
          animation: plazore-open 1.75s cubic-bezier(0.16, 1, 0.3, 1) both;
        }

        .plazore-rise {
          animation: plazore-rise 1.2s cubic-bezier(0.16, 1, 0.3, 1) both;
        }

        .plazore-rise-delay {
          animation: plazore-rise 1.25s cubic-bezier(0.16, 1, 0.3, 1) 0.18s both;
        }

        .plazore-line-in {
          transform-origin: left center;
          animation: plazore-line 1.35s cubic-bezier(0.16, 1, 0.3, 1) 0.35s both;
        }
      `}</style>

      {/* Ambient background */}
      <div className="pointer-events-none absolute inset-0">
        <div
          className="absolute left-1/2 top-[16%] h-[540px] w-[960px] -translate-x-1/2 rounded-full blur-3xl"
          style={{
            background:
              "radial-gradient(ellipse at center, rgba(0,229,117,0.18), rgba(20,184,166,0.07) 38%, rgba(37,99,235,0.12) 64%, transparent 76%)",
            animation: live
              ? "plazore-veil 8.2s cubic-bezier(0.45, 0, 0.55, 1) infinite"
              : "none",
            opacity: phase === "failed" ? 0.22 : 1,
            transition: "opacity 1.1s ease",
          }}
        />

        <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/12 to-transparent" />

        {live ? (
          <div
            className="absolute left-0 top-[41%] h-px w-[55%]"
            style={{
              background:
                "linear-gradient(90deg, transparent, rgba(0,229,117,0), #00E575, #14B8A6, #2563EB, transparent)",
              animation:
                "plazore-sheen 3.6s cubic-bezier(0.65, 0, 0.35, 1) infinite",
            }}
          />
        ) : null}
      </div>

      <div
        className={`relative z-10 flex min-h-screen flex-col items-center justify-center px-6 py-20 ${
          seenBefore ? "" : "plazore-stage"
        }`}
      >
        <img
          src="/logo.png"
          alt="Plazore"
          draggable={false}
          className="mb-14 h-9 w-auto object-contain sm:h-10"
        />

        {/* Progress line */}
        <div className="relative mb-12 h-[2px] w-[min(520px,78vw)] overflow-hidden bg-white/[0.06]">
          <div
            className="absolute inset-y-0 left-0"
            style={{
              width:
                phase === "paid" ? "100%" : phase === "failed" ? "16%" : "44%",
              transition: seenBefore
                ? "none"
                : "width 1.5s cubic-bezier(0.16, 1, 0.3, 1)",
              background:
                phase === "failed"
                  ? "linear-gradient(90deg, transparent, rgba(239,98,98,0.9))"
                  : "linear-gradient(90deg, transparent, #00E575 18%, #14B8A6 55%, #2563EB)",
            }}
          />
        </div>

        {/* Copy */}
        <div
          className={`max-w-lg text-center ${
            seenBefore ? "" : "plazore-rise"
          }`}
        >
          <p className="font-[family-name:var(--font-space)] text-[11px] uppercase tracking-[0.34em] text-white/40">
            {phase === "paid"
              ? "Settled"
              : phase === "failed"
                ? "Unsettled"
                : "In the hall"}
          </p>

          <h1 className="mt-4 font-[family-name:var(--font-space)] text-[44px] font-medium leading-none tracking-[-0.045em] sm:text-[68px]">
            {title}
          </h1>

          <p className="mx-auto mt-6 max-w-sm font-[family-name:var(--font-manrope)] text-[15px] leading-7 text-[#A7ADB8]">
            {message}
          </p>

          {orderNumber ? (
            <p className="mt-7 font-[family-name:var(--font-space)] text-[13px] tracking-[0.22em] text-white/75">
              {orderNumber}
            </p>
          ) : null}
        </div>

        {/* Actions — sharp corners, no border radius */}
        <div
          className={`mt-12 flex flex-wrap items-center justify-center gap-3 ${
            seenBefore ? "" : "plazore-rise-delay"
          }`}
        >
          {phase === "paid" && orderId ? (
            <Link
              href={`/orders/${orderId}`}
              className="px-7 py-3.5 font-[family-name:var(--font-space)] text-[13px] tracking-[0.08em] text-[#06110C] transition duration-500 hover:brightness-110"
              style={{
                backgroundImage:
                  "linear-gradient(100deg, #00E575 0%, #14B8A6 48%, #2563EB 130%)",
              }}
            >
              View order
            </Link>
          ) : null}

          {phase === "paid" ? (
            <Link
              href="/orders"
              className="border border-white/10 bg-white/[0.03] px-7 py-3.5 font-[family-name:var(--font-space)] text-[13px] tracking-[0.08em] text-[#F5F7FA] transition duration-500 hover:border-white/30 hover:bg-white/[0.06]"
            >
              All orders
            </Link>
          ) : null}

          {phase === "failed" ? (
            <Link
              href="/checkout"
              className="border border-white/10 bg-white/[0.03] px-7 py-3.5 font-[family-name:var(--font-space)] text-[13px] tracking-[0.08em] text-[#F5F7FA] transition duration-500 hover:border-white/30 hover:bg-white/[0.06]"
            >
              Return to checkout
            </Link>
          ) : null}

          {/* Always available */}
          <Link
            href="/"
            className="border border-white/10 bg-white/[0.03] px-7 py-3.5 font-[family-name:var(--font-space)] text-[13px] tracking-[0.08em] text-[#F5F7FA] transition duration-500 hover:border-white/30 hover:bg-white/[0.06]"
          >
            Back to Showroom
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