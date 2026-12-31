import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowUpRight, CalendarDays, Download, Percent, Ticket, TrendingUp, Users, Wallet } from "lucide-react";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getMemberships, hasOrgPerm, isOrgOwnerOrAdmin, isPlatformAdmin } from "@/lib/rbac";
import { idr } from "@/lib/core";
import { listOrgEvents, listOrgProducts } from "@/lib/catalog";
import { listEventStaff, listOrgMembers } from "@/lib/orgs";
import { listEventAttendees } from "@/lib/tickets";
import { orgFinance, orgOrders, settlementLines } from "@/lib/reporting";
import {
  OrganizerAttendeesTable,
  OrganizerConsole,
  OrganizerEventEditor,
  OrganizerEventStaffPanel,
  OrganizerEventStatus,
  OrganizerProductPanel,
  RemoveStaffButton,
} from "@/components/OrganizerConsole";

export const dynamic = "force-dynamic";

export default async function OrganizerPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/sign-in");
  const db = getDb();
  const admin = isPlatformAdmin(db, user.id);
  const memberships = getMemberships(db, user.id);
  const { org: requestedOrg } = await searchParams;
  const availableOrgs = admin
    ? db.all<{ id: string; name: string }>("select id, name from organizations order by name")
    : memberships.map((m) => ({ id: m.orgId, name: m.orgName }));
  let orgId = availableOrgs[0]?.id;
  if (requestedOrg && availableOrgs.some((o) => o.id === requestedOrg)) {
    orgId = requestedOrg;
  }

  if (!orgId) {
    return (
      <div className="ruang-page-narrow">
        <div className="ruang-card" style={{ padding: 28 }}>
          <p className="ruang-kicker">Dashboard Organizer</p>
          <h1 className="ruang-title" style={{ fontSize: 28 }}>Belum terhubung ke organisasi</h1>
          <p style={{ margin: "12px 0 0", color: "#3c463e", fontSize: 14, lineHeight: 1.6 }}>
            Akun <strong>{user.email}</strong> belum memiliki organisasi organizer. Daftar ulang sebagai organizer untuk membuat organisasi milik Anda, atau minta owner menambahkan email Anda sebagai staff.
          </p>
          <div style={{ marginTop: 20, display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link href="/sign-up" className="ruang-btn ruang-btn-primary">Daftar sebagai organizer</Link>
            {admin && <Link href="/admin" className="ruang-btn ruang-btn-outline">Buka Admin Platform</Link>}
          </div>
        </div>
      </div>
    );
  }

  const org = db.get<{ id: string; name: string; slug: string; fee_bps: number; status: string }>(
    "select id, name, slug, fee_bps, status from organizations where id = ?",
    orgId
  )!;
  const canFinance = admin || hasOrgPerm(db, user.id, orgId, "finance.read");
  const canOrders = admin || hasOrgPerm(db, user.id, orgId, "reports.read") || hasOrgPerm(db, user.id, orgId, "attendees.read");
  const canAttendees = admin || hasOrgPerm(db, user.id, orgId, "attendees.read");
  const canCatalog = admin || hasOrgPerm(db, user.id, orgId, "catalog.manage");
  const canTeam = admin || isOrgOwnerOrAdmin(db, user.id, orgId) || hasOrgPerm(db, user.id, orgId, "team.manage");
  const canEvents = admin || hasOrgPerm(db, user.id, orgId, "events.manage");
  const canCheckin = admin || hasOrgPerm(db, user.id, orgId, "checkin.validate");
  const hasAnyDashboardSection = canFinance || canOrders || canTeam || canEvents || canCatalog;

  const finance = canFinance ? orgFinance(db, orgId) : null;
  const events = canEvents || canOrders || canFinance || canTeam || canAttendees ? listOrgEvents(orgId, db) : [];
  const products = canCatalog || canEvents || canFinance ? listOrgProducts(orgId, db) : [];
  const orders = canOrders ? orgOrders(db, orgId) : [];
  const lines = canFinance ? settlementLines(db, orgId) : [];
  const members = canTeam ? listOrgMembers(db, orgId) : [];
  const eventStaff = canTeam ? listEventStaff(db, orgId) : [];
  const attendees = canAttendees
    ? events.flatMap((e) => listEventAttendees(e.id, db).map((a) => ({ ...a, eventTitle: e.title })))
    : [];

  const cards = finance ? [
    { icon: <TrendingUp size={18} aria-hidden="true" />, label: "Penjualan kotor (ledger)", value: idr(finance.grossSales), featured: false },
    { icon: <Percent size={18} aria-hidden="true" />, label: "Biaya platform", value: idr(finance.platformFees), featured: false },
    {
      icon: <Wallet size={18} aria-hidden="true" />,
      label: "Refund + pengembalian fee",
      value: idr(finance.refunds) + (finance.feeReturns ? ` (+${idr(finance.feeReturns)})` : ""),
      featured: false,
    },
    { icon: <Ticket size={18} aria-hidden="true" />, label: "Hak bersih organizer", value: idr(finance.net), featured: true },
  ] : [];
  const exportQuery = `orgId=${encodeURIComponent(orgId)}`;

  return (
    <div className="ruang-page">
      <header className="ruang-page-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6, flexWrap: "wrap" }}>
            <p className="ruang-kicker" style={{ margin: 0 }}>Dashboard Organizer</p>
            <span className={`ruang-badge ${org.status === "active" ? "ruang-badge-success" : "ruang-badge-warning"}`}>
              {org.status}
            </span>
          </div>
          <h1 className="ruang-title">{org.name}</h1>
          <p className="ruang-subtitle tabular-nums">
            Komisi platform {org.fee_bps / 100}%
            {finance ? ` · ${finance.paidOrders} order lunas` : ""}
            {events.length > 0 ? ` · ${events.length} event` : ""}
            {products.length > 0 ? ` · ${products.length} produk` : ""}
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {canOrders && (
            <Link href={`/api/organizer/export?${exportQuery}&type=orders`} className="ruang-btn ruang-btn-outline ruang-btn-sm">
              <Download size={14} aria-hidden="true" /> Order CSV
            </Link>
          )}
          {canAttendees && (
            <Link href={`/api/organizer/export?${exportQuery}&type=attendees`} className="ruang-btn ruang-btn-outline ruang-btn-sm">
              <Download size={14} aria-hidden="true" /> Peserta CSV
            </Link>
          )}
          {canFinance && (
            <Link href={`/api/organizer/export?${exportQuery}&type=settlement`} className="ruang-btn ruang-btn-outline ruang-btn-sm">
              <Download size={14} aria-hidden="true" /> Settlement CSV
            </Link>
          )}
        </div>
      </header>

      {availableOrgs.length > 1 && (
        <form className="ruang-card" style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", padding: 14, marginBottom: 20 }}>
          <label htmlFor="org-switcher" style={{ fontSize: 13, fontWeight: 600 }}>Lihat organisasi:</label>
          <select id="org-switcher" name="org" defaultValue={orgId} className="ruang-select" style={{ maxWidth: 320 }}>
            {availableOrgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
          <button type="submit" className="ruang-btn ruang-btn-primary ruang-btn-sm">Tampilkan</button>
        </form>
      )}

      {!hasAnyDashboardSection && (
        <div className="ruang-card" style={{ padding: 24, marginBottom: 20 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Akses terbatas ke operasional check-in</h2>
          <p className="ruang-hint" style={{ margin: "8px 0 0", fontSize: 13 }}>
            Akun Anda tidak memiliki izin keuangan, laporan, katalog, tim, atau pengelolaan event untuk organisasi ini.
          </p>
          {canCheckin && (
            <Link href="/checkin" className="ruang-btn ruang-btn-primary ruang-btn-sm" style={{ marginTop: 14 }}>
              Buka halaman Check-in
            </Link>
          )}
        </div>
      )}

      {cards.length > 0 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {cards.map((c) => (
            <div key={c.label} className={c.featured ? "ruang-kpi-featured ruang-reveal" : "ruang-kpi ruang-reveal"}>
              <span className="ruang-kpi-icon">{c.icon}</span>
              <p className="ruang-kpi-value">{c.value}</p>
              <p className="ruang-kpi-label">{c.label}</p>
            </div>
          ))}
        </div>
      )}

      {(canEvents || canOrders || canFinance) && (
      <div className="grid lg:grid-cols-2 gap-5 mt-6">
        <section className="ruang-card">
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
            <CalendarDays size={18} style={{ color: "#3d5412" }} aria-hidden="true" />
            Event Organisasi
          </h2>
          {!events.length && (
            <p style={{ margin: "12px 0 0", fontSize: 13, color: "#525c54" }}>
              Belum ada event.{canEvents ? " Gunakan formulir Buat Event Baru di bawah untuk menerbitkan event pertama Anda." : ""}
            </p>
          )}
          <div style={{ marginTop: 14, display: "grid", gap: 12 }}>
            {events.map((e) => (
              <div key={e.id} style={{ border: "1px solid #d8d8ce", borderRadius: 10, padding: 14, background: "#faf9f4" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <strong style={{ fontSize: 15, color: "#1d2925" }}><span aria-hidden="true">{e.emoji} </span>{e.title}</strong>
                  {canEvents ? (
                    <OrganizerEventStatus eventId={e.id} initialStatus={e.status} />
                  ) : (
                    <span className="ruang-badge ruang-badge-neutral">{e.status}</span>
                  )}
                </div>
                <div style={{ fontSize: 12, color: "#525c54", marginTop: 4 }}>{e.date} · {e.city}</div>
                <div style={{ marginTop: 10, display: "grid", gap: 8 }}>
                  {e.tickets.map((t) => {
                    const pct = t.quota ? Math.min(100, Math.round(((t.quota - t.remaining) / t.quota) * 100)) : 0;
                    return (
                      <div key={t.id} style={{ fontSize: 12 }}>
                        <div className="tabular-nums" style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                          <span style={{ fontWeight: 600, color: "#1d2925" }}>{t.name} · {idr(t.price)}</span>
                          <span style={{ color: "#525c54" }}>terjual {t.sold} · ditahan {t.reserved} · sisa <strong style={{ color: "#1d2925" }}>{t.remaining}</strong>/{t.quota}</span>
                        </div>
                        <div className="ruang-progress-track" aria-hidden="true">
                          <div className="ruang-progress-fill-accent" style={{ transform: `scaleX(${pct / 100})` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
                {canEvents && (
                  <OrganizerEventEditor event={e} />
                )}
                {e.status === "published" && (
                  <Link
                    href={`/events/${e.slug}`}
                    style={{ display: "inline-flex", alignItems: "center", gap: 4, marginTop: 10, fontSize: 12, fontWeight: 700, color: "#3d5412", textDecoration: "underline", textUnderlineOffset: 3 }}
                  >
                    Lihat halaman publik
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </Link>
                )}
              </div>
            ))}
          </div>
        </section>

        {canOrders && (
        <section className="ruang-card">
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
            <TrendingUp size={18} style={{ color: "#3d5412" }} aria-hidden="true" />
            Order Terbaru
          </h2>
          {!orders.length ? (
            <p style={{ margin: "12px 0 0", fontSize: 13, color: "#525c54" }}>Belum ada order untuk organisasi ini.</p>
          ) : (
            <div className="ruang-table-wrap" style={{ marginTop: 12 }}>
              <table className="ruang-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Pembeli</th>
                    <th style={{ textAlign: "right" }}>Total (org)</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 10).map((o) => (
                    <tr key={o.id}>
                      <td><span className="ruang-code" style={{ fontWeight: 700 }}>{o.id}</span></td>
                      <td>{o.name}</td>
                      <td className="tabular-nums" style={{ textAlign: "right", fontWeight: 600 }}>{idr(o.total)}</td>
                      <td><span className={`ruang-badge ${o.status === "paid" ? "ruang-badge-success" : "ruang-badge-neutral"}`}>{o.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        )}
      </div>
      )}

      {canAttendees && (
        <div style={{ marginTop: 20 }}>
          <OrganizerAttendeesTable attendees={attendees} />
        </div>
      )}

      {canCatalog && (
        <div style={{ marginTop: 20 }}>
          <OrganizerProductPanel orgId={orgId} products={products} />
        </div>
      )}

      {(canFinance || canTeam) && (
      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        {canFinance && finance && (
        <section className="ruang-card">
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Rekonsiliasi Settlement</h2>
          <p className="ruang-hint" style={{ margin: "6px 0 12px" }}>
            Setiap baris berasal dari ledger immutable. Pencairan dana ke rekening organizer masih diproses manual di luar aplikasi.
          </p>
          {!lines.length ? (
            <p style={{ margin: 0, fontSize: 13, color: "#525c54" }}>Belum ada transaksi lunas.</p>
          ) : (
            <div className="ruang-table-wrap">
              <table className="ruang-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th style={{ textAlign: "right" }}>Bruto</th>
                    <th style={{ textAlign: "right" }}>Fee</th>
                    <th style={{ textAlign: "right" }}>Refund</th>
                    <th style={{ textAlign: "right" }}>Net</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.slice(0, 12).map((l) => (
                    <tr key={l.orderId}>
                      <td><span className="ruang-code" style={{ fontWeight: 700 }}>{l.orderId}</span></td>
                      <td className="tabular-nums" style={{ textAlign: "right" }}>{idr(l.sales)}</td>
                      <td className="tabular-nums" style={{ textAlign: "right" }}>{idr(l.platformFees)}</td>
                      <td className="tabular-nums" style={{ textAlign: "right" }}>{idr(l.refunds - l.feeReturns)}</td>
                      <td className="tabular-nums" style={{ textAlign: "right", fontWeight: 700 }}>{idr(l.net)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>Total</td>
                    <td className="tabular-nums" style={{ textAlign: "right" }}>{idr(finance.grossSales)}</td>
                    <td className="tabular-nums" style={{ textAlign: "right" }}>{idr(finance.platformFees)}</td>
                    <td className="tabular-nums" style={{ textAlign: "right" }}>{idr(finance.refunds - finance.feeReturns)}</td>
                    <td className="tabular-nums" style={{ textAlign: "right" }}>{idr(finance.net)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
        )}

        {canTeam && (
        <section className="ruang-card">
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
            <Users size={18} style={{ color: "#3d5412" }} aria-hidden="true" />
            Tim Organisasi
          </h2>
          <div style={{ marginTop: 14, display: "grid", gap: 10 }}>
            {members.map((m) => (
              <div key={m.userId} style={{ border: "1px solid #d8d8ce", borderRadius: 10, padding: "12px 14px", background: "#faf9f4" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <strong style={{ fontSize: 14, color: "#1d2925" }}>{m.name}</strong>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className={`ruang-badge ${m.role === "owner" ? "ruang-badge-accent" : "ruang-badge-neutral"}`}>
                      {m.role}
                    </span>
                    {m.role === "staff" && <RemoveStaffButton orgId={orgId} userId={m.userId} name={m.name} />}
                  </div>
                </div>
                <p style={{ margin: "4px 0 0", fontSize: 12, color: "#525c54" }}>
                  {m.email}
                  {m.role === "staff" && <> · izin: {m.permissions.length ? m.permissions.join(", ") : "belum ada"}</>}
                </p>
              </div>
            ))}
          </div>
        </section>
        )}
      </div>
      )}

      {(canEvents || canTeam) && (
        <OrganizerConsole
          orgId={orgId}
          events={events.map((e) => ({ id: e.id, title: e.title }))}
          canEvents={canEvents}
          canTeam={canTeam}
        />
      )}

      {canTeam && (
        <div style={{ marginTop: 20 }}>
          <OrganizerEventStaffPanel
            events={events.map((e) => ({ id: e.id, title: e.title }))}
            assignments={eventStaff}
          />
        </div>
      )}
    </div>
  );
}
