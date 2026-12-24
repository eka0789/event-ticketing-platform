/** Payment provider adapters. Pure outbound HTTP + env; no database access here.
 *  Midtrans and Xendit adapters follow their public Snap / Invoice APIs but have not been
 *  exercised against live sandbox credentials in this repository. Manual is fully tested. */

export type ProviderName = "manual" | "midtrans" | "xendit";

export type PaymentIntentInput = {
  orderId: string;
  amount: number;
  currency: string;
  customer: { name: string; email: string };
};

export type PaymentIntent = { providerRef: string; redirectUrl?: string; instructions: string };

export interface PaymentProviderAdapter {
  name: ProviderName;
  createPayment(input: PaymentIntentInput): Promise<PaymentIntent>;
}

export class ProviderNotConfiguredError extends Error {}
export class ProviderRequestError extends Error {
  constructor(message: string, public status?: number) {
    super(message);
  }
}

export const manualProvider: PaymentProviderAdapter = {
  name: "manual",
  async createPayment(input) {
    const suffix = createHashSuffix(input.orderId);
    return {
      providerRef: `MANUAL-${input.orderId}`,
      instructions: `Transfer manual ke Virtual Account demo 88${suffix} sebesar Rp${input.amount.toLocaleString("id-ID")}. Admin mencocokkan dana masuk lalu menandai lunas.`,
    };
  },
};

function createHashSuffix(input: string): string {
  // Tiny deterministic reference for display only; not a security primitive.
  let h = 0;
  for (let i = 0; i < input.length; i++) h = (h * 31 + input.charCodeAt(i)) >>> 0;
  return h.toString(16).toUpperCase().padStart(8, "0").slice(0, 8) + input.length.toString(16).toUpperCase().padStart(4, "0");
}

export const midtransProvider: PaymentProviderAdapter = {
  name: "midtrans",
  async createPayment(input) {
    const key = process.env.MIDTRANS_SERVER_KEY;
    if (!key) throw new ProviderNotConfiguredError("MIDTRANS_SERVER_KEY belum diatur");
    const base = process.env.MIDTRANS_IS_PRODUCTION === "true" ? "https://app.midtrans.com" : "https://app.sandbox.midtrans.com";
    const res = await fetch(`${base}/snap/v1/transactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` },
      body: JSON.stringify({
        transaction_details: { order_id: input.orderId, gross_amount: input.amount },
        customer_details: { first_name: input.customer.name, email: input.customer.email },
        credit_card: { secure: true },
      }),
    });
    if (!res.ok) throw new ProviderRequestError(`Midtrans menolak pembuatan transaksi (HTTP ${res.status})`, res.status);
    const data = (await res.json().catch(() => ({}))) as { token?: string; redirect_url?: string };
    if (!data.token && !data.redirect_url) throw new ProviderRequestError("Respons Midtrans tidak berisi token pembayaran");
    return { providerRef: data.token ?? input.orderId, redirectUrl: data.redirect_url, instructions: "Selesaikan pembayaran di halaman Midtrans Snap." };
  },
};

export const xenditProvider: PaymentProviderAdapter = {
  name: "xendit",
  async createPayment(input) {
    const key = process.env.XENDIT_SECRET_KEY;
    if (!key) throw new ProviderNotConfiguredError("XENDIT_SECRET_KEY belum diatur");
    const res = await fetch("https://api.xendit.co/v2/invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` },
      body: JSON.stringify({ external_id: input.orderId, amount: input.amount, currency: input.currency, payer_email: input.customer.email, description: `Order ${input.orderId}` }),
    });
    if (!res.ok) throw new ProviderRequestError(`Xendit menolak pembuatan invoice (HTTP ${res.status})`, res.status);
    const data = (await res.json().catch(() => ({}))) as { id?: string; invoice_url?: string };
    if (!data.id) throw new ProviderRequestError("Respons Xendit tidak berisi id invoice");
    return { providerRef: data.id, redirectUrl: data.invoice_url, instructions: "Selesaikan pembayaran di halaman invoice Xendit." };
  },
};

const PROVIDERS: Record<ProviderName, PaymentProviderAdapter> = { manual: manualProvider, midtrans: midtransProvider, xendit: xenditProvider };

export function configuredProviderName(): ProviderName {
  const raw = (process.env.PAYMENT_PROVIDER ?? "manual").trim().toLowerCase();
  return raw === "midtrans" || raw === "xendit" ? raw : "manual";
}

export function providerFor(name: string): PaymentProviderAdapter {
  if (name !== "manual" && name !== "midtrans" && name !== "xendit") throw new ProviderNotConfiguredError(`Provider pembayaran tidak dikenal: ${name}`);
  return PROVIDERS[name];
}
