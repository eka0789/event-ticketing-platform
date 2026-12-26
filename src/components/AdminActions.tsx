"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { idr } from "@/lib/core";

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
  const [mode, setMode] = useState<"idle" | "confirm_execute" | "input_ref">("idle");
  const [refInput, setRefInput] = useState("");

  async function act(action: "approve" | "reject" | "execute" | "mark_succeeded", providerRef?: string) {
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
      setMode("idle");
      setRefInput("");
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
    <div style={{ display: "grid", gap: 6 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
        {refund.status === "requested" && (
          <button type="button" disabled={busy} onClick={() => act("approve")} className="ruang-btn ruang-btn-success ruang-btn-sm">
            Setujui
          </button>
        )}
        {canComplete && provider === "manual" && mode === "idle" && (
          <button type="button" disabled={busy} onClick={() => setMode("confirm_execute")} className="ruang-btn ruang-btn-primary ruang-btn-sm">
            Catat Refund Manual Selesai
          </button>
        )}
        {canComplete && provider !== "manual" && mode === "idle" && (
          <button type="button" disabled={busy} onClick={() => setMode("input_ref")} className="ruang-btn ruang-btn-primary ruang-btn-sm">
            Catat Refund {provider.toUpperCase()} Selesai
          </button>
        )}
        {(refund.status === "requested" || refund.status === "approved") && mode === "idle" && (
          <button type="button" disabled={busy} onClick={() => act("reject")} className="ruang-btn ruang-btn-danger ruang-btn-sm">
            Tolak
          </button>
        )}
      </div>

      {mode === "confirm_execute" && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          <span style={{ fontSize: 11, color: "#9a3412", fontWeight: 600 }}>Konfirmasi dana sudah ditransfer?</span>
          <button type="button" disabled={busy} onClick={() => act("execute")} className="ruang-btn ruang-btn-primary ruang-btn-sm">
            {busy ? "Memproses..." : "Ya, selesai"}
          </button>
          <button type="button" disabled={busy} onClick={() => setMode("idle")} className="ruang-btn ruang-btn-outline ruang-btn-sm">
            Batal
          </button>
        </div>
      )}

      {mode === "input_ref" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!refInput.trim()) return;
            void act("mark_succeeded", refInput.trim());
          }}
          style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}
        >
          <input
            required
            value={refInput}
            onChange={(e) => setRefInput(e.target.value)}
            placeholder={`Ref refund ${provider}`}
            className="ruang-input"
            style={{ minHeight: 34, fontSize: 12, width: 170 }}
          />
          <button type="submit" disabled={busy} className="ruang-btn ruang-btn-primary ruang-btn-sm">
            Simpan
          </button>
          <button type="button" disabled={busy} onClick={() => setMode("idle")} className="ruang-btn ruang-btn-outline ruang-btn-sm">
            Batal
          </button>
        </form>
      )}

      {canComplete && provider !== "manual" && mode === "idle" && (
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
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function confirm() {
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
      setConfirming(false);
      router.refresh();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Gagal konfirmasi");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      {!confirming ? (
        <button type="button" disabled={busy} onClick={() => setConfirming(true)} className="ruang-btn ruang-btn-primary ruang-btn-sm">
          Dana masuk, terbitkan tiket
        </button>
      ) : (
        <>
          <button type="button" disabled={busy} onClick={confirm} className="ruang-btn ruang-btn-success ruang-btn-sm">
            {busy ? "Memproses..." : "Ya, konfirmasi"}
          </button>
          <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="ruang-btn ruang-btn-outline ruang-btn-sm">
            Batal
          </button>
        </>
      )}
      {msg && (
        <span role="alert" style={{ fontSize: 12, color: "#991b1b", fontWeight: 600 }}>
          {msg}
        </span>
      )}
    </span>
  );
}

export function OrgAdminRow({
  org,
}: {
  org: { id: string; name: string; slug: string; fee_bps: number; status: string };
}) {
  const router = useRouter();
  const [feePct, setFeePct] = useState(String(org.fee_bps / 100));
  const [status, setStatus] = useState(org.status === "suspended" ? "suspended" : "active");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(false);

  async function save(nextStatus: "active" | "suspended", nextFeeBps: number) {
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch("/api/admin/organizations", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId: org.id, status: nextStatus, feeBps: nextFeeBps }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal menyimpan organisasi");
      setStatus(data.organization.status);
      setFeePct(String(data.organization.feeBps / 100));
      setMsg("Tersimpan");
      router.refresh();
    } catch (e) {
      setErr(true);
      setMsg(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 8, border: "1px solid #d8d8ce", borderRadius: 10, padding: "12px 14px", background: "#faf9f4" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 14 }}>{org.name}</div>
          <div className="ruang-code" style={{ marginTop: 2 }}>{org.slug}</div>
        </div>
        <span className={`ruang-badge ${status === "active" ? "ruang-badge-success" : "ruang-badge-danger"}`}>
          {status}
        </span>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 600 }}>
          Fee %
          <input
            type="number"
            min={0}
            max={30}
            step={0.1}
            value={feePct}
            onChange={(e) => setFeePct(e.target.value)}
            className="ruang-input tabular-nums"
            style={{ minHeight: 34, width: 76, fontSize: 12, padding: "0 8px" }}
          />
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => save(status as "active" | "suspended", Math.round(Number(feePct) * 100))}
          className="ruang-btn ruang-btn-outline ruang-btn-sm"
        >
          Simpan Fee
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => save(status === "active" ? "suspended" : "active", Math.round(Number(feePct) * 100))}
          className={`ruang-btn ruang-btn-sm ${status === "active" ? "ruang-btn-danger" : "ruang-btn-success"}`}
        >
          {status === "active" ? "Suspend" : "Aktifkan"}
        </button>
        {msg && (
          <span role={err ? "alert" : "status"} style={{ fontSize: 11, fontWeight: 600, color: err ? "#991b1b" : "#166534" }}>
            {msg}
          </span>
        )}
      </div>
    </div>
  );
}

export function AdminCouponPanel({
  coupons,
}: {
  coupons: { code: string; kind: "percent" | "fixed"; value: number; maxDiscount: number | null; active: boolean; maxRedemptions: number | null; redemptions: number }[];
}) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"percent" | "fixed">("percent");
  const [value, setValue] = useState("10");
  const [maxDiscount, setMaxDiscount] = useState("100000");
  const [maxRedemptions, setMaxRedemptions] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          kind,
          value: Number(value),
          maxDiscount: kind === "percent" && maxDiscount.trim() ? Number(maxDiscount) : null,
          maxRedemptions: maxRedemptions.trim() ? Number(maxRedemptions) : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal membuat kupon");
      setCode("");
      setMsg(`Kupon ${data.coupon.code} berhasil dibuat.`);
      router.refresh();
    } catch (e2) {
      setErr(true);
      setMsg(e2 instanceof Error ? e2.message : "Gagal membuat kupon");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(couponCode: string, active: boolean) {
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch("/api/admin/coupons", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: couponCode, active }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal mengubah status kupon");
      router.refresh();
    } catch (e2) {
      setErr(true);
      setMsg(e2 instanceof Error ? e2.message : "Gagal mengubah kupon");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ruang-card" style={{ display: "grid", gap: 14 }}>
      <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Manajemen Kupon</h2>
      <div className="ruang-table-wrap">
        <table className="ruang-table">
          <thead>
            <tr>
              <th>Kode</th>
              <th>Diskon</th>
              <th>Pemakaian</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            {coupons.map((c) => (
              <tr key={c.code}>
                <td><span className="ruang-code" style={{ fontWeight: 700 }}>{c.code}</span></td>
                <td className="tabular-nums">
                  {c.kind === "percent" ? `${c.value}%` : idr(c.value)}
                  {c.maxDiscount ? <span style={{ color: "#525c54", fontSize: 11 }}> (maks {idr(c.maxDiscount)})</span> : null}
                </td>
                <td className="tabular-nums">
                  {c.redemptions} / {c.maxRedemptions ?? "∞"}
                </td>
                <td>
                  <span className={`ruang-badge ${c.active ? "ruang-badge-success" : "ruang-badge-neutral"}`}>
                    {c.active ? "aktif" : "nonaktif"}
                  </span>
                </td>
                <td>
                  <button type="button" disabled={busy} onClick={() => toggle(c.code, !c.active)} className="ruang-btn ruang-btn-outline ruang-btn-sm">
                    {c.active ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form onSubmit={create} style={{ display: "grid", gap: 10, paddingTop: 12, borderTop: "1px solid #d8d8ce" }}>
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <label className="ruang-label">
            Kode
            <input required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} className="ruang-input" placeholder="PROMO25" style={{ textTransform: "uppercase" }} />
          </label>
          <label className="ruang-label">
            Jenis
            <select value={kind} onChange={(e) => setKind(e.target.value as "percent" | "fixed")} className="ruang-select">
              <option value="percent">Persen (%)</option>
              <option value="fixed">Nominal (Rp)</option>
            </select>
          </label>
          <label className="ruang-label">
            Nilai
            <input required type="number" min={1} value={value} onChange={(e) => setValue(e.target.value)} className="ruang-input tabular-nums" />
          </label>
          <label className="ruang-label">
            Maks Diskon (Rp)
            <input type="number" min={1} value={maxDiscount} disabled={kind !== "percent"} onChange={(e) => setMaxDiscount(e.target.value)} className="ruang-input tabular-nums" placeholder="Opsional" />
          </label>
          <label className="ruang-label">
            Kuota Pakai
            <input type="number" min={1} value={maxRedemptions} onChange={(e) => setMaxRedemptions(e.target.value)} className="ruang-input tabular-nums" placeholder="Tanpa batas" />
          </label>
        </div>
        {msg && (
          <div role={err ? "alert" : "status"} className={`ruang-alert ${err ? "ruang-alert-error" : "ruang-alert-success"}`}>
            <span>{msg}</span>
          </div>
        )}
        <div>
          <button type="submit" disabled={busy} className="ruang-btn ruang-btn-primary ruang-btn-sm">
            {busy ? "Menyimpan..." : "Buat Kupon"}
          </button>
        </div>
      </form>
    </section>
  );
}

export function AdminMaintenancePanel({ pendingOutbox }: { pendingOutbox: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(false);

  async function run() {
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch("/api/admin/maintenance", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal menjalankan maintenance");
      setMsg(`Selesai: ${data.expiredOrders} order kedaluwarsa dibersihkan, ${data.dispatched} outbox dikirim.`);
      router.refresh();
    } catch (e) {
      setErr(true);
      setMsg(e instanceof Error ? e.message : "Gagal menjalankan maintenance");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ruang-card" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Operasional &amp; Antrean Outbox</h2>
        <p className="ruang-hint" style={{ margin: "4px 0 0" }}>
          Outbox menunggu pengiriman: <strong className="tabular-nums">{pendingOutbox}</strong> event.
        </p>
        {msg && (
          <p role={err ? "alert" : "status"} style={{ margin: "6px 0 0", fontSize: 12, fontWeight: 600, color: err ? "#991b1b" : "#166534" }}>
            {msg}
          </p>
        )}
      </div>
      <button type="button" disabled={busy} onClick={run} className="ruang-btn ruang-btn-primary ruang-btn-sm">
        {busy ? "Menjalankan..." : "Jalankan Maintenance & Dispatch Outbox"}
      </button>
    </section>
  );
}
