"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

import DashboardSidebar from "../DashboardSidebar/DashboardSidebar";
import OpsDeskRibbon from "../DashboardUI/OpsDeskRibbon";
import "../DashboardUI/ops-shell.css";
import { ALL_DASHBOARDS } from "@/lib/adminRoles";
import { OPEN_OPS_DESK_EVENT } from "@/lib/opsFocus";

const deskFallback = (
  <p className="rounded-3xl bg-white p-8 text-slate-600">Loading desk…</p>
);

const AdminDashboard = dynamic(() => import("../AdminDashboard/AdminDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const FleetDashboard = dynamic(() => import("../FleetDashboard/FleetDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const HubDashboard = dynamic(() => import("../HubDashboard/HubDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const BatteryDashboard = dynamic(() => import("../BatteryDashboard/BatteryDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const BatterySwapDashboard = dynamic(
  () => import("../BatterySwapDashboard/BatterySwapDashboard"),
  { ssr: false, loading: () => deskFallback }
);
const IoTDashboard = dynamic(() => import("../IoTDashboard/IoTDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const RevenueDashboard = dynamic(() => import("../RevenueDashboard/RevenueDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const WalletDashboard = dynamic(() => import("../WalletDashboard/WalletDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const PartnerDashboard = dynamic(() => import("../PartnerDashboard/PartnerDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const SupportDashboard = dynamic(() => import("../SupportDashboard/SupportDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const KYCDashboard = dynamic(() => import("../KYCDashboard/KYCDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const UserManagement = dynamic(() => import("../UserManagement/UserManagement"), {
  ssr: false,
  loading: () => deskFallback,
});
const VehicleManagement = dynamic(() => import("../VehicleManagement/VehicleManagement"), {
  ssr: false,
  loading: () => deskFallback,
});
const HubManagement = dynamic(() => import("../HubManagement/HubManagement"), {
  ssr: false,
  loading: () => deskFallback,
});
const CityManagement = dynamic(() => import("../CityManagement/CityManagement"), {
  ssr: false,
  loading: () => deskFallback,
});
const BookingDashboard = dynamic(() => import("../BookingDashboard/BookingDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const TransactionDashboard = dynamic(
  () => import("../TransactionDashboard/TransactionDashboard"),
  { ssr: false, loading: () => deskFallback }
);
const AnalyticsDashboard = dynamic(
  () => import("../AnalyticsDashboard/AnalyticsDashboard"),
  { ssr: false, loading: () => deskFallback }
);
const RefundDashboard = dynamic(() => import("../RefundDashboard/RefundDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const ReviewsDashboard = dynamic(() => import("../ReviewsDashboard/ReviewsDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const RentToOwnDashboard = dynamic(
  () => import("../RentToOwnDashboard/RentToOwnDashboard"),
  { ssr: false, loading: () => deskFallback }
);
const AuditLogsDashboard = dynamic(
  () => import("../AuditLogsDashboard/AuditLogsDashboard"),
  { ssr: false, loading: () => deskFallback }
);
const TeamAccess = dynamic(() => import("../TeamAccess/TeamAccess"), {
  ssr: false,
  loading: () => deskFallback,
});
const StaffOperationsDashboard = dynamic(() => import("../StaffOperations/StaffOperationsDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const RiderReferralsDashboard = dynamic(() => import("../RiderReferralsDashboard/RiderReferralsDashboard"), {
  ssr: false,
  loading: () => deskFallback,
});
const BrandCalendarDashboard = dynamic(
  () => import("../BrandCalendarDashboard/BrandCalendarDashboard"),
  { ssr: false, loading: () => deskFallback }
);
const ManagedCatalogDashboard = dynamic(
  () => import("../ManagedCatalogDashboard/ManagedCatalogDashboard"),
  { ssr: false, loading: () => deskFallback }
);
const OpsAssistant = dynamic(() => import("../OpsAssistant/OpsAssistant"), {
  ssr: false,
});

type SessionInfo = {
  role: "super" | "staff";
  username: string;
  dashboards: string[];
  displayName?: string;
  phone?: string;
  department?: string;
  jobTitle?: string;
};

export default function DashboardContainer() {
  const [activeDashboard, setActiveDashboard] = useState("admin");
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    let active = true;
    const load = async () => {
      try {
        const res = await fetch("/api/admin/me", { cache: "no-store", signal: controller.signal });
        const data = await res.json();
        if (!res.ok || !data.success || !data.data) throw new Error("Dashboard could not be loaded");
        if (active) {
          setSession(data.data);
          setSessionReady(true);
        }
      } catch {
        if (active) setLoadError(true);
      } finally {
        window.clearTimeout(timeout);
      }
    };
    void load();
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [loadAttempt]);

  useEffect(() => {
    const onOpen = (event: Event) => {
      const dashboard = String(
        (event as CustomEvent<{ dashboard?: string }>).detail?.dashboard || ""
      );
      if (dashboard) setActiveDashboard(dashboard);
    };
    window.addEventListener(OPEN_OPS_DESK_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_OPS_DESK_EVENT, onOpen);
  }, []);

  const isSuper = session?.role === "super";
  const allowed = isSuper ? [...ALL_DASHBOARDS] : session?.dashboards || [];
  const allowedKey = allowed.join(",");

  useEffect(() => {
    if (!session || isSuper) return;
    if (!allowed.includes(activeDashboard)) {
      setActiveDashboard(allowed[0] || "");
    }
  }, [session, activeDashboard, allowedKey, isSuper]);

  const show = (id: string) => isSuper || allowed.includes(id);

  return (
    <div className="ops-shell min-h-screen">
      <DashboardSidebar
        activeDashboard={activeDashboard}
        setActiveDashboard={setActiveDashboard}
        allowedDashboards={isSuper ? null : allowed}
        canManageTeam={isSuper}
        canManageBrandCalendar={isSuper}
        canManageClientCatalog={isSuper}
        sessionUsername={session?.username}
        sessionRole={session?.role}
      />

      <main className="min-h-screen pt-14 lg:ml-[272px] lg:pt-0">
        <div className="mx-auto max-w-[1680px] px-3 py-4 sm:px-5 sm:py-6 lg:px-7 lg:py-7">
          {sessionReady ? (
            <OpsDeskRibbon
              onOpen={setActiveDashboard}
              allowedIds={isSuper ? null : allowed}
            />
          ) : null}
          {loadError ? (
            <section role="alert" className="rounded-3xl bg-white p-8 text-slate-700">
              <h2 className="text-lg font-bold text-slate-950">Dashboard could not be loaded</h2>
              <p className="mt-2">The dashboard request failed or took too long. Please try again.</p>
              <button type="button" className="mt-4 rounded-xl bg-slate-900 px-4 py-2 font-semibold text-white"
                onClick={() => { setLoadError(false); setSessionReady(false); setLoadAttempt(attempt => attempt + 1); }}>
                Retry dashboard
              </button>
            </section>
          ) : !sessionReady ? (
            <p className="rounded-3xl bg-white p-8 text-slate-600">Loading ops access…</p>
          ) : (
            <div key={activeDashboard} className="ops-desk-stage">
              <p className="ops-live-pill mb-3">Live · desks refresh on their own</p>
          {activeDashboard === "admin" && show("admin") && (
            <AdminDashboard setActiveDashboard={setActiveDashboard} />
          )}
          {activeDashboard === "fleet" && show("fleet") && <FleetDashboard />}
          {activeDashboard === "hub" && show("hub") && <HubDashboard />}
          {activeDashboard === "hubmanagement" && show("hubmanagement") && (
            <HubManagement
              canOpenYardDesk={show("hub")}
              onOpenYardDesk={() => setActiveDashboard("hub")}
            />
          )}
          {activeDashboard === "citymanagement" && show("citymanagement") && (
            <CityManagement />
          )}
          {activeDashboard === "battery" && show("battery") && <BatteryDashboard />}
          {activeDashboard === "swap" && show("swap") && <BatterySwapDashboard />}
          {activeDashboard === "iot" && show("iot") && <IoTDashboard />}
          {activeDashboard === "wallet" && show("wallet") && <WalletDashboard />}
          {activeDashboard === "revenue" && show("revenue") && <RevenueDashboard />}
          {activeDashboard === "partner" && show("partner") && <PartnerDashboard />}
          {activeDashboard === "support" && show("support") && <SupportDashboard />}
          {activeDashboard === "users" && show("users") && <UserManagement />}
          {activeDashboard === "vehicles" && show("vehicles") && (
            <VehicleManagement />
          )}
          {activeDashboard === "kyc" && show("kyc") && (
            <KYCDashboard canOpenUsers={show("users")} />
          )}
          {activeDashboard === "bookings" && show("bookings") && <BookingDashboard />}
          {activeDashboard === "renttoown" && show("renttoown") && (
            <RentToOwnDashboard />
          )}
          {activeDashboard === "audit" && show("audit") && <AuditLogsDashboard />}
          {activeDashboard === "transactions" && show("transactions") && (
            <TransactionDashboard />
          )}
          {activeDashboard === "analytics" && show("analytics") && (
            <AnalyticsDashboard />
          )}
          {activeDashboard === "refunds" && show("refunds") && <RefundDashboard />}
          {activeDashboard === "reviews" && show("reviews") && <ReviewsDashboard />}
          {activeDashboard === "team" && isSuper && <TeamAccess />}
          {activeDashboard === "staffops" && show("staffops") && (
            <StaffOperationsDashboard session={session} />
          )}
          {activeDashboard === "referrals" && show("referrals") && <RiderReferralsDashboard />}
          {activeDashboard === "brandcalendar" && isSuper && <BrandCalendarDashboard />}
          {activeDashboard === "clientcatalog" && isSuper && <ManagedCatalogDashboard />}
          {!isSuper && allowed.length === 0 ? (
            <p className="rounded-3xl bg-white p-8 text-slate-600">
              This login has no dashboards assigned. Ask super admin to grant access.
            </p>
          ) : null}
            </div>
          )}
        </div>
      </main>
      <OpsAssistant onOpenDashboard={setActiveDashboard} />
    </div>
  );
}
