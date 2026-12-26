"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Refund = {
  id: string;
  orderId: string;
  requesterName?: string;
  requesterEmail?: string;
  amount: number;
  status: string;
  reason: string;
  provider?: string | null;
  providerRef: string | null;
};

export function RefundActions({ refund }: { refund: Refund }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function act(action: "approve" | "reject" | "execute" | "mark_succeeded") {
    let providerRef: string | undefined;
    if (action === "mark_succeeded") {
      providerRef = window.prompt("Tempel referensi refund dari dashboard provider (midtrans/xendit):") ?? undefined;
      if (!providerRef) return;
    }
    if (
      action === "execute" &&
      !window.confirm("Catat bahwa dana refund sudah ditransfer manual ke pembeli? Tindakan ini mengubah order menjadi refunded dan tidak bisa dibatalkan.")
    ) {
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/admin/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refundId: refund.id, action, providerRef }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Aksi gagal");
      router.refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Aksi gagal");
    } finally {
      setBusy(false);
    }
  }

  const provider = refund.provider ?? "manual";
  const canComplete = refund.status === "approved" || refund.status === "processing";

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
      {refund.status === "requested" && (
        <button type="button" disabled={busy} onClick={() => act("approve")} className="ruang-btn ruang-btn-success ruang-btn-sm">
          Setujui
        </button>
      )}
      {canComplete && provider === "manual" && (
        <button type="button" disabled={busy} onClick={() => act("execute")} className="ruang-btn ruang-btn-primary ruang-btn-sm">
          Catat Refund Manual Selesai
        </button>
      )}
      {canComplete && provider !== "manual" && (
        <button type="button" disabled={busy} onClick={() => act("mark_succeeded")} className="ruang-btn ruang-btn-primary ruang-btn-sm">
          Catat Refund {provider.toUpperCase()} Selesai
        </button>
      )}
      {(refund.status === "requested" || refund.status === "approved") && (
        <button type="button" disabled={busy} onClick={() => act("reject")} className="ruang-btn ruang-btn-danger ruang-btn-sm">
          Tolak
        </button>
      )}
      {canComplete && provider !== "manual" && (
        <span className="ruang-hint">Proses dulu di dashboard {provider}.</span>
      )}
      {msg && (
        <span role="alert" style={{ fontSize: 12, color: "#991b1b", fontWeight: 600 }}>
          {msg}
        </span>
      )}
    </div>
  );
}

export function ConfirmManualButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function confirm() {
    if (!window.confirm("Konfirmasi bahwa dana transfer manual untuk order ini sudah masuk? Tiket akan diterbitkan.")) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/admin/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal konfirmasi");
      router.refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Gagal konfirmasi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      <button type="button" disabled={busy} onClick={confirm} className="ruang-btn ruang-btn-primary ruang-btn-sm">
        {busy ? "Memproses..." : "Dana masuk, terbitkan tiket"}
      </button>
      {msg && (
        <span role="alert" style={{ fontSize: 12, color: "#991b1b", fontWeight: 600 }}>
          {msg}
        </span>
      )}
    </span>
  );
}
