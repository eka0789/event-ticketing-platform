/**
 * Transactional email sink for the outbox dispatcher.
 * Sends via Resend REST API when RESEND_API_KEY and MAIL_FROM are configured;
 * otherwise reports `mode: "audit_sink"` without fabricating delivery.
 */

export type OutboxEmail = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type MailDispatchResult = {
  delivered: boolean;
  mode: "resend" | "audit_sink";
  providerId?: string;
  error?: string;
};

export function isMailerConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim() && process.env.MAIL_FROM?.trim());
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatRupiah(amount: unknown): string {
  const n = Number(amount);
  if (!Number.isFinite(n)) return "-";
  return "Rp" + Math.round(n).toLocaleString("id-ID");
}

function wrapHtml(title: string, lines: string[]): string {
  const body = lines
    .map((line) => `<p style="margin:0 0 12px;color:#1d2925;font-size:14px;line-height:1.6;">${escapeHtml(line)}</p>`)
    .join("");
  return [
    `<div style="font-family:Arial,Helvetica,sans-serif;background:#f7f6f0;padding:24px;">`,
    `<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #d8d8ce;border-radius:12px;padding:24px;">`,
    `<div style="font-size:12px;font-weight:700;letter-spacing:0.08em;color:#3d5412;margin-bottom:8px;">RUANG</div>`,
    `<h1 style="margin:0 0 16px;font-size:20px;color:#1d2925;">${escapeHtml(title)}</h1>`,
    body,
    `<p style="margin:20px 0 0;font-size:12px;color:#525c54;">Email ini dikirim otomatis oleh sistem Ruang.</p>`,
    `</div></div>`,
  ].join("");
}

export function buildOutboxEmail(topic: string, payload: Record<string, unknown>): OutboxEmail | null {
  const adminEmail = process.env.ADMIN_ALERT_EMAIL?.trim() || "";
  const userEmail = typeof payload.email === "string" ? payload.email.trim() : "";
  const orderId = typeof payload.orderId === "string" ? payload.orderId : "-";
  const refundId = typeof payload.refundId === "string" ? payload.refundId : "-";

  switch (topic) {
    case "order.paid": {
      if (!userEmail) return null;
      const lines = [
        `Halo ${typeof payload.name === "string" ? payload.name : "Pembeli"},`,
        `Pembayaran untuk order ${orderId} sebesar ${formatRupiah(payload.total)} telah terverifikasi.`,
        `Tiket QR Anda sudah tersedia di menu Dompet Tiket pada akun Ruang Anda.`,
      ];
      return {
        to: userEmail,
        subject: `Tiket QR terbit — Order ${orderId}`,
        text: lines.join("\n\n"),
        html: wrapHtml(`Pembayaran Berhasil (${orderId})`, lines),
      };
    }
    case "refund.requested": {
      const to = adminEmail || userEmail;
      if (!to) return null;
      const lines = [
        `Permintaan refund ${refundId} telah dibuat untuk order ${orderId} sebesar ${formatRupiah(payload.amount)}.`,
        `Silakan tinjau antrean refund pada dashboard Super Admin Ruang.`,
      ];
      return {
        to,
        subject: `Permintaan refund baru — ${refundId}`,
        text: lines.join("\n\n"),
        html: wrapHtml(`Permintaan Refund ${refundId}`, lines),
      };
    }
    case "refund.approved": {
      if (!userEmail) return null;
      const lines = [
        `Permintaan refund ${refundId} untuk order ${orderId} telah disetujui.`,
        `Tim admin sedang memproses pengembalian dana melalui kanal pembayaran asal.`,
      ];
      return {
        to: userEmail,
        subject: `Refund disetujui — ${refundId}`,
        text: lines.join("\n\n"),
        html: wrapHtml(`Refund Disetujui (${refundId})`, lines),
      };
    }
    case "refund.rejected": {
      const to = userEmail || adminEmail;
      if (!to) return null;
      const lines = [
        `Permintaan refund ${refundId} untuk order ${orderId} ditolak dan tiket Anda kembali berstatus aktif.`,
      ];
      return {
        to,
        subject: `Update refund — ${refundId}`,
        text: lines.join("\n\n"),
        html: wrapHtml(`Refund Ditolak (${refundId})`, lines),
      };
    }
    case "refund.succeeded": {
      const to = userEmail || adminEmail;
      if (!to) return null;
      const lines = [
        `Refund ${refundId} untuk order ${orderId} sebesar ${formatRupiah(payload.amount)} telah selesai diproses.`,
      ];
      return {
        to,
        subject: `Refund selesai — ${refundId}`,
        text: lines.join("\n\n"),
        html: wrapHtml(`Refund Selesai (${refundId})`, lines),
      };
    }
    case "payment.reconciliation_required": {
      if (!adminEmail) return null;
      const lines = [
        `Perlu rekonsiliasi manual untuk order ${orderId}.`,
        `Provider: ${String(payload.provider ?? "-")}, Referensi: ${String(payload.providerRef ?? "-")}, Nominal: ${formatRupiah(payload.amount)}.`,
        `Detail: ${String(payload.outcome ?? "late_paid atau selisih nominal")}.`,
      ];
      return {
        to: adminEmail,
        subject: `Rekonsiliasi pembayaran diperlukan — ${orderId}`,
        text: lines.join("\n\n"),
        html: wrapHtml(`Rekonsiliasi Pembayaran (${orderId})`, lines),
      };
    }
    default:
      return null;
  }
}

export async function sendOutboxNotification(
  topic: string,
  payload: Record<string, unknown>,
): Promise<MailDispatchResult> {
  if (!isMailerConfigured()) {
    return { delivered: false, mode: "audit_sink" };
  }

  const email = buildOutboxEmail(topic, payload);
  if (!email) {
    return { delivered: false, mode: "audit_sink" };
  }

  const apiKey = process.env.RESEND_API_KEY!.trim();
  const from = process.env.MAIL_FROM!.trim();

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [email.to],
        subject: email.subject,
        text: email.text,
        html: email.html,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return {
        delivered: false,
        mode: "resend",
        error: `Resend HTTP ${res.status}: ${body.slice(0, 160)}`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return {
      delivered: true,
      mode: "resend",
      providerId: data.id,
    };
  } catch (err) {
    return {
      delivered: false,
      mode: "resend",
      error: err instanceof Error ? err.message : "Network error sending email",
    };
  }
}
