/** Client-safe permission catalogue. Authorization checks live in rbac.ts on the server. */
export const PERMISSIONS = [
  { key: "events.manage", label: "Kelola event & tiket" },
  { key: "catalog.manage", label: "Kelola merchandise" },
  { key: "attendees.read", label: "Lihat daftar peserta" },
  { key: "reports.read", label: "Lihat laporan & ekspor" },
  { key: "finance.read", label: "Lihat laporan keuangan" },
  { key: "finance.manage", label: "Kelola refund & settlement" },
  { key: "checkin.validate", label: "Validasi check-in" },
  { key: "team.manage", label: "Kelola staff & peran" },
] as const;

export type Permission = (typeof PERMISSIONS)[number]["key"];
export const ALL_PERMISSIONS: Permission[] = PERMISSIONS.map((p) => p.key);

export type OrgRole = "owner" | "staff";

export const RBAC_MATRIX: { role: string; scope: string; description: string }[] = [
  { role: "Super Admin", scope: "Platform", description: "Semua modul, moderasi organizer, refund, komisi, audit" },
  { role: "Organizer Owner", scope: "Tenant", description: "Profil org, event, tiket, produk, staff, finance, settlement" },
  { role: "Organizer Staff", scope: "Tenant", description: "Hanya izin eksplisit yang diberikan owner" },
  { role: "Check-in Staff", scope: "Event ditugaskan", description: "Hanya validasi tiket event yang ditugaskan" },
  { role: "Customer", scope: "Milik sendiri", description: "Checkout, dompet tiket, order, refund milik sendiri" },
];
