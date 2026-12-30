"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { consumeOpsFocus, openOpsDesk } from "@/lib/opsFocus";
import { startOpsPoll } from "@/lib/opsPoll";
import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import KPIGrid from "../DashboardUI/KPIGrid";
import KPICard from "../DashboardUI/KPICard";
import DashboardCard from "../DashboardUI/DashboardCard";
import DashboardActions from "../DashboardUI/DashboardActions";
import SectionHeader from "../DashboardUI/SectionHeader";
import StatusBadge from "../DashboardUI/StatusBadge";
import OpsContactRail from "../DashboardUI/OpsContactRail";
import {
  type PartnerSegmentId,
  RIDER_NETWORK_SEGMENTS,
  normalizeComingThrough,
  riderMatchesNetwork,
  riderSheetRows,
} from "@/lib/partnerSegments";

/* =========================================================
   TYPES
========================================================= */

type Rider = {
  _id: string;

  riderId: string;

  fullName: string;

  phone: string;

  email?: string;
  currentAddress?: string;
  instagramId?: string;
  facebookId?: string;
  reference1Name?: string;
  reference1Phone?: string;
  reference1Address?: string;
  reference1DocumentUrl?: string;
  reference2Name?: string;
  reference2Phone?: string;
  reference2Address?: string;
  reference2DocumentUrl?: string;
  referenceDataConsentAccepted?: boolean;
  referenceDataConsentAcceptedAt?: string;

  aadhaarNumber?: string;
  riderAgreementAccepted?: boolean;
  riderAgreementVersion?: string;
  riderAgreementAcceptedAt?: string;
  riderAgreementAcceptedName?: string;
  riderAgreementText?: string;
  activeRideLocationConsentAccepted?: boolean;
  activeRideLocationConsentVersion?: string;
  activeRideLocationConsentAcceptedAt?: string;
  activeRideLocationConsentAcceptedName?: string;
  activeRideLocationConsentText?: string;
  identityMatchVerified?: boolean;
  identityMatchVerifiedAt?: string;
  identityMatchVerifiedBy?: string;

  drivingLicense?: string;

  aadhaarFrontUrl?: string;

  aadhaarBackUrl?: string;

  licenseFrontUrl?: string;

  licenseBackUrl?: string;

  profilePhotoUrl?: string;

  kycStatus:
    | "Pending"
    | "Approved"
    | "Rejected"
    | string;

  approvalStatus:
    | "Under Review"
    | "Approved"
    | "Rejected"
    | "Suspended"
    | string;

  rejectedReason?: string;

  status?: string;

  createdAt?: string;

  updatedAt?: string;

  approvedAt?: string;

  comingThrough?: string;
  pickupCityAck?: string;

  helpdeskNotes?: string;
  latestBookingId?: string;
  latestBookingStatus?: string;
  securityDepositRequired?: number | null;
  securityDepositHeld?: number | null;
  securityDepositCollected?: number | null;
  securityDepositPending?: number | null;
  securityDepositShortfall?: number | null;
  securityDepositAccepted?: boolean;
  securityDepositRefunded?: boolean;
};

/* =========================================================
   API RESPONSE
========================================================= */

type RidersApiResponse = {
  success?: boolean;

  data?: unknown;

  pagination?: { hasMore?: boolean; nextCursor?: string };

  summary?: { total?: number; pendingKyc?: number; approvedKyc?: number; rejectedKyc?: number };

  message?: string;
};

function riderApiId(rider: { _id?: string; riderId?: string }) {
  return String(rider._id || rider.riderId || "").trim();
}

/* =========================================================
   NORMALIZE RIDER
========================================================= */

function normalizeRider(
  value: any
): Rider {
  return {
    _id: String(
      value?._id ??
        value?.id ??
        ""
    ),

    riderId: String(
      value?.riderId ??
        ""
    ),

    fullName: String(
      value?.fullName ??
        ""
    ),

    phone: String(
      value?.phone ??
        ""
    ),

    email: value?.email
      ? String(value.email)
      : "",

    currentAddress: String(value?.currentAddress ?? ""),
    instagramId: String(value?.instagramId ?? ""),
    facebookId: String(value?.facebookId ?? ""),
    reference1Name: String(value?.reference1Name ?? ""),
    reference1Phone: String(value?.reference1Phone ?? ""),
    reference1Address: String(value?.reference1Address ?? ""),
    reference1DocumentUrl: String(value?.reference1DocumentUrl ?? ""),
    reference2Name: String(value?.reference2Name ?? ""),
    reference2Phone: String(value?.reference2Phone ?? ""),
    reference2Address: String(value?.reference2Address ?? ""),
    reference2DocumentUrl: String(value?.reference2DocumentUrl ?? ""),
    referenceDataConsentAccepted: value?.referenceDataConsentAccepted === true,
    referenceDataConsentAcceptedAt: value?.referenceDataConsentAcceptedAt ? String(value.referenceDataConsentAcceptedAt) : "",

    pickupCityAck: value?.pickupCityAck ? String(value.pickupCityAck) : "",

    aadhaarNumber:
      value?.aadhaarNumber
        ? String(
            value.aadhaarNumber
          )
        : "",

    riderAgreementAccepted: value?.riderAgreementAccepted === true,
    riderAgreementVersion: String(value?.riderAgreementVersion ?? ""),
    riderAgreementAcceptedAt: value?.riderAgreementAcceptedAt ? String(value.riderAgreementAcceptedAt) : "",
    riderAgreementAcceptedName: String(value?.riderAgreementAcceptedName ?? ""),
    riderAgreementText: String(value?.riderAgreementText ?? ""),
    activeRideLocationConsentAccepted: value?.activeRideLocationConsentAccepted === true,
    activeRideLocationConsentVersion: String(value?.activeRideLocationConsentVersion ?? ""),
    activeRideLocationConsentAcceptedAt: value?.activeRideLocationConsentAcceptedAt ? String(value.activeRideLocationConsentAcceptedAt) : "",
    activeRideLocationConsentAcceptedName: String(value?.activeRideLocationConsentAcceptedName ?? ""),
    activeRideLocationConsentText: String(value?.activeRideLocationConsentText ?? ""),
    identityMatchVerified: value?.identityMatchVerified === true,
    identityMatchVerifiedAt: value?.identityMatchVerifiedAt ? String(value.identityMatchVerifiedAt) : "",
    identityMatchVerifiedBy: String(value?.identityMatchVerifiedBy ?? ""),

    drivingLicense:
      value?.drivingLicense
        ? String(
            value.drivingLicense
          )
        : "",

    aadhaarFrontUrl:
      value?.aadhaarFrontUrl
        ? String(
            value.aadhaarFrontUrl
          )
        : "",

    aadhaarBackUrl:
      value?.aadhaarBackUrl
        ? String(
            value.aadhaarBackUrl
          )
        : "",

    licenseFrontUrl:
      value?.licenseFrontUrl
        ? String(
            value.licenseFrontUrl
          )
        : "",

    licenseBackUrl:
      value?.licenseBackUrl
        ? String(
            value.licenseBackUrl
          )
        : "",

    profilePhotoUrl:
      value?.profilePhotoUrl
        ? String(
            value.profilePhotoUrl
          )
        : "",

    kycStatus: String(
      value?.kycStatus ??
        "Pending"
    ),

    approvalStatus: String(
      value?.approvalStatus ??
        "Under Review"
    ),

    rejectedReason:
      value?.rejectedReason
        ? String(
            value.rejectedReason
          )
        : "",

    status: value?.status
      ? String(
          value.status
        )
      : "",

    createdAt:
      value?.createdAt
        ? String(
            value.createdAt
          )
        : undefined,

    updatedAt:
      value?.updatedAt
        ? String(
            value.updatedAt
          )
        : undefined,

    approvedAt:
      value?.approvedAt
        ? String(
            value.approvedAt
          )
        : undefined,

    comingThrough: String(
      value?.comingThrough ??
        ""
    ),

    helpdeskNotes: value?.helpdeskNotes
      ? String(value.helpdeskNotes)
      : "",
    latestBookingId: value?.latestBookingId ? String(value.latestBookingId) : "",
    latestBookingStatus: value?.latestBookingStatus ? String(value.latestBookingStatus) : "",
    securityDepositRequired: value?.securityDepositRequired == null
      ? null
      : Number(value.securityDepositRequired),
    securityDepositHeld: value?.securityDepositHeld == null
      ? null
      : Number(value.securityDepositHeld),
    securityDepositCollected: value?.securityDepositCollected == null
      ? null
      : Number(value.securityDepositCollected),
    securityDepositPending: value?.securityDepositPending == null
      ? null
      : Number(value.securityDepositPending),
    securityDepositShortfall: value?.securityDepositShortfall == null
      ? null
      : Number(value.securityDepositShortfall),
    securityDepositAccepted: value?.securityDepositAccepted === true,
    securityDepositRefunded: value?.securityDepositRefunded === true,
  };
}

/* =========================================================
   DOCUMENT LINK COMPONENT
========================================================= */

function DocumentLink({
  url,
}: {
  url?: string;
}) {
  if (!url) {
    return (
      <span className="text-gray-400 text-sm">
        Not Uploaded
      </span>
    );
  }

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center justify-center rounded-xl bg-pink-50 px-4 py-2 text-sm font-semibold text-[#FF165E] hover:bg-pink-100 hover:underline transition"
    >
      View
    </a>
  );
}

/* =========================================================
   MAIN COMPONENT
========================================================= */

export default function KYCDashboard({ canOpenUsers = false }: { canOpenUsers?: boolean }) {
  const [riders, setRiders] =
    useState<Rider[]>([]);

  const [loading, setLoading] =
    useState(true);

  const [processingId, setProcessingId] =
    useState("");

  const [error, setError] =
    useState("");

  const [kycView, setKycView] =
    useState<"ALL" | "Pending" | "Approved" | "Rejected">("ALL");

  const [channel, setChannel] =
    useState<PartnerSegmentId>("ALL");

  const [search, setSearch] =
    useState(() => consumeOpsFocus());

  const [deskRider, setDeskRider] = useState<Rider | null>(null);
  const helpdeskPanelRef = useRef<HTMLDivElement>(null);
  const riderCursorRef = useRef("");
  const loadingMoreRef = useRef(false);
  const [hasMoreRiders, setHasMoreRiders] = useState(false);
  const [loadingMoreRiders, setLoadingMoreRiders] = useState(false);
  const [riderSummary, setRiderSummary] = useState<RidersApiResponse["summary"]>({});

  /* =======================================================
     LOAD RIDERS
  ======================================================= */

  const loadRiders =
    useCallback(
      async (append = false) => {
        if (append && (!riderCursorRef.current || loadingMoreRef.current)) return;
        if (append) {
          loadingMoreRef.current = true;
          setLoadingMoreRiders(true);
        }
        try {
          setError("");

          const params = new URLSearchParams({ limit: "100" });
          if (append) params.set("cursor", riderCursorRef.current);

          const response =
            await fetch(
              `/api/riders?${params.toString()}`,
              {
                method: "GET",

                cache: "no-store",

                credentials: "include",

                headers: {
                  Accept:
                    "application/json",
                },
              }
            );

          let result:
            RidersApiResponse = {};

          try {
            result =
              await response.json();
          } catch {
            result = {};
          }

          if (
            !response.ok ||
            result.success === false
          ) {
            throw new Error(
              result.message ||
                "Failed to fetch rider KYC records."
            );
          }

          const rawData =
            Array.isArray(
              result.data
            )
              ? result.data
              : [];

          const normalized =
            rawData
              .filter(
                (
                  item: any
                ) =>
                  item &&
                  typeof item ===
                    "object"
              )
              .map(
                (
                  item: any
                ) =>
                  normalizeRider(
                    item
                  )
              )
              .filter(
                (
                  rider
                ) =>
                  Boolean(
                    rider._id
                  ) ||
                  Boolean(
                    rider.riderId
                  )
              );

          setRiders((current) => {
            if (append) {
              const seen = new Set(current.map((rider) => rider._id));
              return [...current, ...normalized.filter((rider) => !seen.has(rider._id))];
            }
            const seen = new Set(normalized.map((rider) => rider._id));
            return [...normalized, ...current.filter((rider) => !seen.has(rider._id))];
          });
          if (append || !riderCursorRef.current) {
            riderCursorRef.current = String(result.pagination?.nextCursor || "");
          }
          setHasMoreRiders(Boolean(result.pagination?.hasMore));
          if (result.summary) setRiderSummary(result.summary);
        } catch (loadError) {
          console.error(
            "KYC LOAD RIDERS ERROR:",
            loadError
          );

          setError(
            loadError instanceof
              Error
              ? loadError.message
              : "Unable to load KYC records."
          );
        } finally {
          setLoading(false);
          if (append) {
            setLoadingMoreRiders(false);
            loadingMoreRef.current = false;
          }
        }
      },
      []
    );

  /* =======================================================
     INITIAL LOAD + AUTO REFRESH
  ======================================================= */

  useEffect(() => {
    void loadRiders();

    return startOpsPoll(loadRiders, 15_000);
  }, [loadRiders]);

  useEffect(() => {
    if (!deskRider || !helpdeskPanelRef.current) return;
    const frame = window.requestAnimationFrame(() =>
      helpdeskPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
    );
    return () => window.cancelAnimationFrame(frame);
  }, [deskRider]);

  /* =======================================================
     KYC KPI COUNTS
  ======================================================= */

  const totalApplications =
    Number(riderSummary?.total ?? riders.length);

  const pendingApplications =
    useMemo(
      () => riderSummary?.pendingKyc ??
        riders.filter(
          (rider) =>
            rider.kycStatus ===
            "Pending"
        ).length,
      [riders, riderSummary]
    );

  const approvedApplications =
    useMemo(
      () => riderSummary?.approvedKyc ??
        riders.filter(
          (rider) =>
            rider.kycStatus ===
            "Approved"
        ).length,
      [riders, riderSummary]
    );

  const rejectedApplications =
    useMemo(
      () => riderSummary?.rejectedKyc ??
        riders.filter(
          (rider) =>
            rider.kycStatus ===
            "Rejected"
        ).length,
      [riders, riderSummary]
    );

  const visibleRiders =
    useMemo(
      () =>
        riders.filter((rider) => {
          const matchesKyc =
            kycView === "ALL" ||
            rider.kycStatus === kycView;
          const matchesChannel = riderMatchesNetwork(rider, channel);
          const keyword = search.trim().toLowerCase();
          const matchesSearch =
            !keyword ||
            rider.riderId?.toLowerCase().includes(keyword) ||
            rider.fullName?.toLowerCase().includes(keyword) ||
            rider.phone?.toLowerCase().includes(keyword) ||
            rider.email?.toLowerCase().includes(keyword);
          return matchesKyc && matchesChannel && matchesSearch;
        }),
      [riders, kycView, channel, search]
    );

  const selectedNetwork =
    RIDER_NETWORK_SEGMENTS.find((item) => item.id === channel)?.label ||
    "All riders";
  const sheetName =
    channel === "ALL"
      ? "kyc-riders"
      : `kyc-${selectedNetwork.toLowerCase().replace(/\s+/g, "-")}`;

  /* =======================================================
     APPROVE KYC
  ======================================================= */

  const approveRider =
    async (
      rider: Rider
    ) => {
      if (
        processingId
      ) {
        return;
      }

      const id = riderApiId(rider);

      if (!id) {
        alert(
          "Rider ID is missing."
        );

        return;
      }

      if (
        rider.kycStatus ===
        "Approved"
      ) {
        return;
      }

      const verified = window.confirm(
        `Before approving ${rider.fullName || "this rider"}, compare the typed full name and Aadhaar number with the uploaded Aadhaar document. This is a manual document review; EVUDDY does not automatically verify Aadhaar with UIDAI. Continue only if both match.`
      );
      if (!verified) return;

      setProcessingId(id);

      try {
        const response =
          await fetch(
            `/api/riders/${encodeURIComponent(
              id
            )}`,
            {
              method:
                "PATCH",

              credentials: "include",

              headers: {
                "Content-Type":
                  "application/json",

                Accept:
                  "application/json",
              },

              body:
                JSON.stringify({
                  kycStatus:
                    "Approved",

                  approvalStatus:
                    "Approved",

                  status:
                    "Active",
                  identityMatchVerified: true,
                }),
            }
          );

        let result:
          RidersApiResponse = {};

        try {
          result =
            await response.json();
        } catch {
          result = {};
        }

        if (
          !response.ok ||
          result.success === false
        ) {
          throw new Error(
            result.message ||
              "Failed to approve KYC."
          );
        }

        /*
         * Reload the complete rider
         * collection immediately.
         *
         * This guarantees that:
         * - old riders remain visible
         * - new riders remain visible
         * - KPI counts update
         * - the approved rider gets
         *   the latest database state
         */

        await loadRiders();
      } catch (approveError) {
        console.error(
          "KYC APPROVAL ERROR:",
          approveError
        );

        alert(
          approveError instanceof
            Error
            ? approveError.message
            : "Failed to approve KYC."
        );
      } finally {
        setProcessingId("");
      }
    };

  /* =======================================================
     REJECT KYC
  ======================================================= */

  const rejectRider =
    async (
      rider: Rider
    ) => {
      if (
        processingId
      ) {
        return;
      }

      const id = riderApiId(rider);

      if (!id) {
        alert(
          "Rider ID is missing."
        );

        return;
      }

      if (
        rider.kycStatus ===
        "Rejected"
      ) {
        return;
      }

      const reason =
        window.prompt(
          "Enter KYC rejection reason:"
        );

      if (
        reason ===
          null ||
        !reason.trim()
      ) {
        return;
      }

      setProcessingId(id);

      try {
        const response =
          await fetch(
            `/api/riders/${encodeURIComponent(
              id
            )}`,
            {
              method:
                "PATCH",

              credentials: "include",

              headers: {
                "Content-Type":
                  "application/json",

                Accept:
                  "application/json",
              },

              body:
                JSON.stringify({
                  kycStatus:
                    "Rejected",

                  approvalStatus:
                    "Rejected",

                  rejectedReason:
                    reason.trim(),
                }),
            }
          );

        let result:
          RidersApiResponse = {};

        try {
          result =
            await response.json();
        } catch {
          result = {};
        }

        if (
          !response.ok ||
          result.success === false
        ) {
          throw new Error(
            result.message ||
              "Failed to reject KYC."
          );
        }

        await loadRiders();
      } catch (rejectError) {
        console.error(
          "KYC REJECTION ERROR:",
          rejectError
        );

        alert(
          rejectError instanceof
            Error
            ? rejectError.message
            : "Failed to reject KYC."
        );
      } finally {
        setProcessingId("");
      }
    };

  /* =======================================================
     LOADING
  ======================================================= */

  if (loading) {
    return (
      <PageContainer>
        <DashboardHeader
          title="KYC Verification Dashboard"
          subtitle="Loading KYC applications..."
        />
      </PageContainer>
    );
  }

  /* =======================================================
     RENDER
  ======================================================= */

  return (
    <PageContainer>
      <DashboardHeader
        title="KYC Verification Dashboard"
        subtitle="Live KYC from the same rider records as Users. Incomplete registrations never time out — they stay here until you approve or reject. Tap a count to filter; Open user jumps to Users."
      />
      <input
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search rider ID, name or phone (Ops Eva can jump here)"
        className="mb-6 h-12 w-full max-w-xl rounded-2xl border border-slate-200 bg-white px-4 text-sm outline-none focus:border-[#18B368]"
      />

      {/* ===================================================
          ERROR
      =================================================== */}

      {error && (
        <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-red-700">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <span>
              {error}
            </span>

            <button
              type="button"
              onClick={() =>
                void loadRiders()
              }
              className="rounded-xl bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-700"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* ===================================================
          KPI GRID
      =================================================== */}

      <KPIGrid>
        <KPICard
          title="Applications"
          value={
            totalApplications
          }
          subtitle={channel === "ALL" ? "Showing all riders" : "Tap to show all"}
          icon="🪪"
          color="pink"
          selected={channel === "ALL" && kycView === "ALL"}
          onClick={() => {
            setChannel("ALL");
            setKycView("ALL");
          }}
        />
        {RIDER_NETWORK_SEGMENTS.map((segment) => (
          <KPICard
            key={segment.id}
            title={segment.label}
            value={riders.filter((rider) => riderMatchesNetwork(rider, segment.id)).length}
            subtitle={
              channel === segment.id
                ? "Showing this list"
                : segment.id === "DIRECT"
                  ? "Normal riders"
                  : segment.subtitle
            }
            icon={segment.icon}
            color={segment.color}
            selected={channel === segment.id}
            onClick={() => setChannel(segment.id)}
          />
        ))}

        <KPICard
          title="Pending"
          value={
            pendingApplications
          }
          subtitle="Under Review"
          icon="⏳"
          color="yellow"
          selected={kycView === "Pending"}
          onClick={() => setKycView("Pending")}
        />

        <KPICard
          title="Approved"
          value={
            approvedApplications
          }
          subtitle="Verified"
          icon="✅"
          color="green"
          selected={kycView === "Approved"}
          onClick={() => setKycView("Approved")}
        />

        <KPICard
          title="Rejected"
          value={
            rejectedApplications
          }
          subtitle="Declined"
          icon="❌"
          color="red"
          selected={kycView === "Rejected"}
          onClick={() => setKycView("Rejected")}
        />
      </KPIGrid>

      {/* ===================================================
          SECTION
      =================================================== */}

      <SectionHeader
        title="KYC Applications"
        subtitle={`Sheet download uses ${selectedNetwork.toLowerCase()}. This list refreshes every 15 seconds and when you return to the tab.`}
        rightContent={
          <DashboardActions
            filename={sheetName}
            rows={riderSheetRows(visibleRiders)}
            onRefresh={() => void loadRiders()}
          />
        }
      />

      {/* ===================================================
          TABLE
      =================================================== */}

      {deskRider ? (
        <div ref={helpdeskPanelRef}>
        <OpsContactRail
          key={riderApiId(deskRider)}
          title={`KYC · ${deskRider.fullName || deskRider.riderId}`}
          phone={deskRider.phone}
          email={deskRider.email}
          entityLabel="Rider"
          entityId={deskRider.riderId || deskRider._id}
          notes={deskRider.helpdeskNotes || ""}
          onClose={() => setDeskRider(null)}
          onSaveNotes={async (notes) => {
            const res = await fetch(`/api/riders/${deskRider._id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ helpdeskNotes: notes }),
            });
            const data = await res.json();
            if (!res.ok || !data.success) {
              throw new Error(data.message || "Could not save helpdesk notes.");
            }
            setDeskRider({ ...deskRider, helpdeskNotes: notes });
            setRiders((rows) =>
              rows.map((r) =>
                riderApiId(r) === riderApiId(deskRider) ? { ...r, helpdeskNotes: notes } : r
              )
            );
          }}
        />
        </div>
      ) : null}

      <DashboardCard
        title="Verification Requests"
        subtitle="Live KYC Records"
      >
        <div className="mb-4">
          <select
            value={channel}
            onChange={(e) => setChannel(e.target.value as PartnerSegmentId)}
            className="rounded-xl border border-gray-200 px-4 py-3"
          >
            <option value="ALL">All riders</option>
            {RIDER_NETWORK_SEGMENTS.map((segment) => (
              <option key={segment.id} value={segment.id}>
                {segment.id === "DIRECT" ? "Normal riders (Direct / EVUDDY)" : segment.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-3 lg:hidden">
          {visibleRiders.length === 0 ? (
            <p className="rounded-2xl bg-slate-50 p-5 text-sm text-slate-500">
              No KYC records match these filters.
            </p>
          ) : visibleRiders.map((rider) => {
            const id = riderApiId(rider);
            const isProcessing = processingId === id;
            const statusClass = rider.kycStatus === "Approved"
              ? "bg-emerald-50 text-emerald-800"
              : rider.kycStatus === "Rejected"
                ? "bg-rose-50 text-rose-800"
                : rider.kycStatus === "Pending"
                  ? "bg-amber-50 text-amber-800"
                  : "bg-slate-100 text-slate-700";
            return (
              <article key={rider._id || rider.riderId} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-all text-xs font-bold text-pink-600">{rider.riderId || "—"}</p>
                    <h3 className="mt-1 truncate font-semibold text-slate-900">{rider.fullName || "—"}</h3>
                    <p className="mt-1 text-sm text-slate-600">{rider.phone || "—"}</p>
                    {rider.email ? <p className="break-all text-xs text-slate-500">{rider.email}</p> : null}
                    <p className="mt-1 text-xs font-semibold text-emerald-700">Pickup city: {rider.pickupCityAck || "Not confirmed"}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${statusClass}`}>
                    {rider.kycStatus || "Unknown"}
                  </span>
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  {normalizeComingThrough(rider)} · {rider.createdAt ? new Date(rider.createdAt).toLocaleDateString("en-IN") : "Date unavailable"}
                </p>
                {rider.latestBookingId ? (
                  <div className="mt-3 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-xs text-emerald-950">
                    <p className="font-bold">Latest booking · {rider.latestBookingId} · {rider.latestBookingStatus || "—"}</p>
                    <p className="mt-1">Deposit target ₹{Number(rider.securityDepositRequired || 0).toLocaleString("en-IN")} · collected ₹{Number(rider.securityDepositCollected || 0).toLocaleString("en-IN")} · held ₹{Number(rider.securityDepositHeld || 0).toLocaleString("en-IN")}</p>
                    <p className="mt-1 font-semibold">Pending to pickup minimum ₹{Number(rider.securityDepositPending || 0).toLocaleString("en-IN")}{rider.securityDepositRefunded ? " · collected deposit refunded" : ""}</p>
                    {rider.securityDepositAccepted && Number(rider.securityDepositShortfall || 0) > 0 ? <p className="mt-1 text-slate-500">Below ₹2,500 target · ₹{Number(rider.securityDepositShortfall || 0).toLocaleString("en-IN")} · accepted, not due</p> : null}
                  </div>
                ) : null}
                <details className="mt-3 rounded-xl bg-slate-50 p-3">
                  <summary className="cursor-pointer text-sm font-semibold text-slate-700">KYC documents</summary>
                  <div className="mt-3 rounded-xl border border-violet-200 bg-white p-3 text-xs leading-5">
                    <p className="font-bold text-slate-900">Identity comparison</p>
                    <p className="mt-1">Typed name: <strong>{rider.fullName || "—"}</strong></p>
                    <p>Typed Aadhaar number: <strong>{rider.aadhaarNumber || "Not recorded"}</strong></p>
                    <p className="mt-1 text-slate-600">Reviewer status: {rider.identityMatchVerified ? `Compared by ${rider.identityMatchVerifiedBy || "admin"} · ${rider.identityMatchVerifiedAt ? new Date(rider.identityMatchVerifiedAt).toLocaleString("en-IN") : "time unavailable"}` : "Not yet verified. Compare the name and number with the Aadhaar document before approval."}</p>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                    <div><dt className="text-slate-500">Aadhaar front</dt><dd className="mt-1"><DocumentLink url={rider.aadhaarFrontUrl} /></dd></div>
                    <div><dt className="text-slate-500">Aadhaar back</dt><dd className="mt-1"><DocumentLink url={rider.aadhaarBackUrl} /></dd></div>
                    <div><dt className="text-slate-500">License front</dt><dd className="mt-1"><DocumentLink url={rider.licenseFrontUrl} /></dd></div>
                    <div><dt className="text-slate-500">License back</dt><dd className="mt-1"><DocumentLink url={rider.licenseBackUrl} /></dd></div>
                    <div><dt className="text-slate-500">Profile photo</dt><dd className="mt-1"><DocumentLink url={rider.profilePhotoUrl} /></dd></div>
                    <div><dt className="text-slate-500">Reference 1 document</dt><dd className="mt-1"><DocumentLink url={rider.reference1DocumentUrl} /></dd></div>
                    <div><dt className="text-slate-500">Reference 2 document</dt><dd className="mt-1"><DocumentLink url={rider.reference2DocumentUrl} /></dd></div>
                  </dl>
                  <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-700">
                    <p className="font-bold text-slate-900">Addresses, references & social details</p>
                    <p className="mt-2"><strong>Current address:</strong> {rider.currentAddress || "Not recorded"}</p>
                    <p><strong>Instagram:</strong> {rider.instagramId || "Not recorded"} · <strong>Facebook:</strong> {rider.facebookId || "Not recorded"}</p>
                    <p className="mt-2"><strong>Reference 1:</strong> {rider.reference1Name || "Not recorded"} · {rider.reference1Phone || "No phone"}</p>
                    <p><strong>Home address:</strong> {rider.reference1Address || "Not recorded"}</p>
                    <p className="mt-2"><strong>Reference 2:</strong> {rider.reference2Name || "Not recorded"} · {rider.reference2Phone || "No phone"}</p>
                    <p><strong>Home address:</strong> {rider.reference2Address || "Not recorded"}</p>
                    <p className="mt-2 font-semibold">Reference sharing permission: {rider.referenceDataConsentAccepted ? `Confirmed${rider.referenceDataConsentAcceptedAt ? ` · ${new Date(rider.referenceDataConsentAcceptedAt).toLocaleString("en-IN")}` : ""}` : "Not recorded"}</p>
                  </div>
                  <details className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
                    <summary className="cursor-pointer font-semibold text-slate-800">Rider responsibility agreement · {rider.riderAgreementAccepted ? "accepted" : "not recorded"}</summary>
                    {rider.riderAgreementAccepted ? (
                      <>
                        <p className="mt-2 text-slate-600">Accepted by {rider.riderAgreementAcceptedName || rider.fullName} · {rider.riderAgreementAcceptedAt ? new Date(rider.riderAgreementAcceptedAt).toLocaleString("en-IN") : "time unavailable"} · version {rider.riderAgreementVersion || "—"}</p>
                        <p className="mt-2 whitespace-pre-wrap text-slate-700">{rider.riderAgreementText || "Agreement text snapshot is unavailable."}</p>
                      </>
                    ) : <p className="mt-2 text-amber-800">No acceptance evidence was captured for this account.</p>}
                  </details>
                  <details className="mt-2 rounded-lg border border-sky-200 bg-sky-50 p-3">
                    <summary className="cursor-pointer font-semibold text-slate-800">Active-ride location notice · {rider.activeRideLocationConsentAccepted ? "accepted" : "not recorded"}</summary>
                    {rider.activeRideLocationConsentAccepted ? (
                      <>
                        <p className="mt-2 text-slate-600">Accepted by {rider.activeRideLocationConsentAcceptedName || rider.fullName} · {rider.activeRideLocationConsentAcceptedAt ? new Date(rider.activeRideLocationConsentAcceptedAt).toLocaleString("en-IN") : "time unavailable"} · version {rider.activeRideLocationConsentVersion || "—"}</p>
                        <p className="mt-2 whitespace-pre-wrap text-slate-700">{rider.activeRideLocationConsentText || "Location notice snapshot is unavailable."}</p>
                      </>
                    ) : <p className="mt-2 text-sky-800">No acceptance evidence was captured for this account.</p>}
                  </details>
                  {rider.rejectedReason ? <p className="mt-3 text-xs text-rose-700">Reason: {rider.rejectedReason}</p> : null}
                </details>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setDeskRider(rider)} className="rounded-xl bg-violet-700 px-3 py-2.5 text-xs font-semibold text-white">Helpdesk</button>
                  {canOpenUsers ? (
                    <button type="button" onClick={() => openOpsDesk("users", rider.phone || rider.riderId)} className="rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white">Open user</button>
                  ) : (
                    <button type="button" disabled title="This login does not have Users dashboard access." className="rounded-xl bg-slate-100 px-3 py-2.5 text-xs font-semibold text-slate-400">Users access needed</button>
                  )}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {rider.kycStatus === "Approved" ? (
                    <span className="rounded-xl bg-emerald-50 px-3 py-2.5 text-center text-xs font-bold text-emerald-700">Approved</span>
                  ) : (
                    <button type="button" disabled={Boolean(processingId)} onClick={() => void approveRider(rider)} className="rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50">{isProcessing ? "Processing…" : "Approve"}</button>
                  )}
                  {rider.kycStatus === "Rejected" ? (
                    <span className="rounded-xl bg-rose-50 px-3 py-2.5 text-center text-xs font-bold text-rose-700">Rejected</span>
                  ) : (
                    <button type="button" disabled={Boolean(processingId)} onClick={() => void rejectRider(rider)} className="rounded-xl bg-rose-600 px-3 py-2.5 text-xs font-semibold text-white disabled:opacity-50">{isProcessing ? "Processing…" : "Reject"}</button>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <div className="hidden overflow-x-auto rounded-3xl lg:block">
          <table className="min-w-[1740px] w-full">
            <thead>
              <tr className="border-b border-pink-100 bg-pink-50">
                <th className="px-6 py-5 text-left font-bold text-[#0A1134]">
                  Rider ID
                </th>

                <th className="px-6 py-5 text-left font-bold text-[#0A1134]">
                  Rider
                </th>

                <th className="px-6 py-5 text-left font-bold text-[#0A1134]">
                  Phone
                </th>

                <th className="px-6 py-5 text-left font-bold text-[#0A1134]">
                  Coming through
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  Active deposit
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  Aadhaar Front
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  Aadhaar Back
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  DL Front
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  DL Back
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  Photo
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  Reference 1 doc
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  Reference 2 doc
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  Submitted On
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  Status
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  User
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  Approve
                </th>

                <th className="px-6 py-5 text-center font-bold text-[#0A1134]">
                  Reject
                </th>
              </tr>
            </thead>

            <tbody>
              {/* =================================================
                  EMPTY STATE
              ================================================= */}

              {visibleRiders.length ===
                0 && (
                <tr>
                  <td
                    colSpan={17}
                    className="py-12 text-center text-gray-500"
                  >
                    No KYC applications found.
                  </td>
                </tr>
              )}

              {/* =================================================
                  RIDERS
              ================================================= */}

              {visibleRiders.map(
                (
                  rider
                ) => {
                  const id = riderApiId(rider);

                  const isProcessing =
                    processingId ===
                    id;

                  return (
                    <tr
                      key={
                        rider._id ||
                        rider.riderId
                      }
                      className="border-b border-pink-50 transition hover:bg-pink-50/40"
                    >
                      {/* ================================
                          RIDER ID
                      ================================= */}

                      <td className="px-6 py-5 font-semibold text-[#FF165E]">
                        {
                          rider.riderId ||
                          "—"
                        }
                      </td>

                      {/* ================================
                          RIDER
                      ================================= */}

                      <td className="px-6 py-5">
                        <div className="font-semibold">
                          {
                            rider.fullName ||
                            "—"
                          }
                        </div>

                        {rider.email && (
                          <div className="mt-1 text-xs text-gray-500">
                            {
                              rider.email
                            }
                          </div>
                        )}
                      </td>

                      {/* ================================
                          PHONE
                      ================================= */}

                      <td className="px-6 py-5">
                        {
                          rider.phone ||
                          "—"
                        }
                      </td>

                      <td className="px-6 py-5 text-sm">
                        {normalizeComingThrough(rider)}
                      </td>

                      <td className="px-4 py-5 text-center text-xs">
                        {rider.latestBookingId ? (
                          <div className="min-w-[150px]">
                            <div className="font-bold text-slate-800">{rider.latestBookingId} · {rider.latestBookingStatus}</div>
                            <div className="mt-1 text-slate-600">Collected ₹{Number(rider.securityDepositCollected || 0).toLocaleString("en-IN")} · held ₹{Number(rider.securityDepositHeld || 0).toLocaleString("en-IN")}</div>
                            <div className="font-semibold text-amber-700">Pending to pickup minimum ₹{Number(rider.securityDepositPending || 0).toLocaleString("en-IN")}{rider.securityDepositRefunded ? " · refunded" : ""}</div>
                            {rider.securityDepositAccepted && Number(rider.securityDepositShortfall || 0) > 0 ? <div className="text-slate-500">Below target ₹{Number(rider.securityDepositShortfall || 0).toLocaleString("en-IN")} · accepted</div> : null}
                          </div>
                        ) : <span className="text-slate-400">No active booking</span>}
                      </td>

                      {/* ================================
                          AADHAAR FRONT
                      ================================= */}

                      <td className="px-6 py-5 text-center">
                        <DocumentLink
                          url={
                            rider.aadhaarFrontUrl
                          }
                        />
                      </td>

                      {/* ================================
                          AADHAAR BACK
                      ================================= */}

                      <td className="px-6 py-5 text-center">
                        <DocumentLink
                          url={
                            rider.aadhaarBackUrl
                          }
                        />
                      </td>

                      {/* ================================
                          DL FRONT
                      ================================= */}

                      <td className="px-6 py-5 text-center">
                        <DocumentLink
                          url={
                            rider.licenseFrontUrl
                          }
                        />
                      </td>

                      {/* ================================
                          DL BACK
                      ================================= */}

                      <td className="px-6 py-5 text-center">
                        <DocumentLink
                          url={
                            rider.licenseBackUrl
                          }
                        />
                      </td>

                      {/* ================================
                          PROFILE PHOTO
                      ================================= */}

                      <td className="px-6 py-5 text-center">
                        <DocumentLink
                          url={
                            rider.profilePhotoUrl
                          }
                        />
                        <div className="mt-2 max-w-[230px] text-left text-[11px] leading-4 text-slate-600">
                          <p><strong>Current:</strong> {rider.currentAddress || "Not recorded"}</p>
                          <p className="mt-1"><strong>Ref 1:</strong> {rider.reference1Name || "—"} · {rider.reference1Phone || "—"}</p>
                          <p>{rider.reference1Address || "Address not recorded"}</p>
                          <p className="mt-1"><strong>Ref 2:</strong> {rider.reference2Name || "—"} · {rider.reference2Phone || "—"}</p>
                          <p>{rider.reference2Address || "Address not recorded"}</p>
                        </div>
                        <details className="mx-auto mt-2 max-w-[230px] text-left text-xs">
                          <summary className="cursor-pointer font-semibold text-violet-700">Consent record</summary>
                          <div className="mt-2 rounded-lg bg-slate-50 p-2 leading-5">
                            <p>Typed name: <strong>{rider.fullName || "—"}</strong></p>
                            <p>Typed Aadhaar: <strong>{rider.aadhaarNumber || "Not recorded"}</strong></p>
                            <p>Identity comparison: <strong>{rider.identityMatchVerified ? "Verified" : "Pending"}</strong></p>
                            <p className="font-bold">Rider agreement: {rider.riderAgreementAccepted ? "Accepted" : "Not recorded"}</p>
                            {rider.riderAgreementAccepted ? <p>{rider.riderAgreementAcceptedName || rider.fullName} · {rider.riderAgreementAcceptedAt ? new Date(rider.riderAgreementAcceptedAt).toLocaleString("en-IN") : "time unavailable"}<br />{rider.riderAgreementText}</p> : null}
                            <p className="mt-2 font-bold">Location notice: {rider.activeRideLocationConsentAccepted ? "Accepted" : "Not recorded"}</p>
                            {rider.activeRideLocationConsentAccepted ? <p>{rider.activeRideLocationConsentAcceptedName || rider.fullName} · {rider.activeRideLocationConsentAcceptedAt ? new Date(rider.activeRideLocationConsentAcceptedAt).toLocaleString("en-IN") : "time unavailable"}<br />{rider.activeRideLocationConsentText}</p> : null}
                            <p className="mt-2 font-bold">Reference data permission: {rider.referenceDataConsentAccepted ? "Confirmed" : "Not recorded"}</p>
                            {rider.referenceDataConsentAcceptedAt ? <p>{new Date(rider.referenceDataConsentAcceptedAt).toLocaleString("en-IN")}</p> : null}
                            <p className="mt-2">Instagram: {rider.instagramId || "Not recorded"} · Facebook: {rider.facebookId || "Not recorded"}</p>
                          </div>
                        </details>
                      </td>

                      <td className="px-6 py-5 text-center"><DocumentLink url={rider.reference1DocumentUrl} /></td>
                      <td className="px-6 py-5 text-center"><DocumentLink url={rider.reference2DocumentUrl} /></td>

                      {/* ================================
                          CREATED AT
                      ================================= */}

                      <td className="px-6 py-5 text-center text-sm">
                        {rider.createdAt
                          ? new Date(
                              rider.createdAt
                            ).toLocaleString(
                              "en-IN",
                              {
                                day: "2-digit",
                                month:
                                  "short",
                                year:
                                  "numeric",
                                hour:
                                  "2-digit",
                                minute:
                                  "2-digit",
                              }
                            )
                          : "—"}
                      </td>

                      {/* ================================
                          KYC STATUS
                      ================================= */}

                      <td className="px-6 py-5 text-center">
                        {rider.kycStatus ===
                          "Approved" && (
                          <StatusBadge
                            status="active"
                          />
                        )}

                        {rider.kycStatus ===
                          "Pending" && (
                          <StatusBadge
                            status="warning"
                          />
                        )}

                        {rider.kycStatus ===
                          "Rejected" && (
                          <StatusBadge
                            status="inactive"
                          />
                        )}

                        {![
                          "Approved",
                          "Pending",
                          "Rejected",
                        ].includes(
                          rider.kycStatus
                        ) && (
                          <span className="text-xs font-semibold text-gray-500">
                            {
                              rider.kycStatus
                            }
                          </span>
                        )}

                        {rider.kycStatus ===
                          "Rejected" &&
                          rider.rejectedReason && (
                            <div className="mt-2 max-w-[180px] text-xs text-red-500">
                              {
                                rider.rejectedReason
                              }
                            </div>
                          )}
                      </td>

                      <td className="px-6 py-5 text-center">
                        <div className="flex flex-col gap-2">
                          <button
                            type="button"
                            onClick={() => setDeskRider(rider)}
                            className="rounded-xl bg-violet-700 px-4 py-2 text-xs font-semibold text-white"
                          >
                            Helpdesk
                          </button>
                          {canOpenUsers ? (
                            <button
                              type="button"
                              onClick={() => openOpsDesk("users", rider.phone || rider.riderId)}
                              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white"
                            >
                              Open user
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled
                              title="This login does not have Users dashboard access."
                              className="rounded-xl bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-400"
                            >
                              Users access needed
                            </button>
                          )}
                        </div>
                      </td>

                      {/* ================================
                          APPROVE
                      ================================= */}

                      <td className="px-6 py-5 text-center">
                        {rider.kycStatus ===
                          "Approved" ? (
                          <span className="font-bold text-green-600">
                            Approved
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              Boolean(
                                processingId
                              )
                            }
                            onClick={() =>
                              void approveRider(
                                rider
                              )
                            }
                            className="rounded-xl bg-green-600 px-5 py-2 font-semibold text-white transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isProcessing
                              ? "Processing..."
                              : "Approve"}
                          </button>
                        )}
                      </td>

                      {/* ================================
                          REJECT
                      ================================= */}

                      <td className="px-6 py-5 text-center">
                        {rider.kycStatus ===
                          "Rejected" ? (
                          <span className="font-bold text-red-600">
                            Rejected
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={
                              Boolean(
                                processingId
                              )
                            }
                            onClick={() =>
                              void rejectRider(
                                rider
                              )
                            }
                            className="rounded-xl bg-red-600 px-5 py-2 font-semibold text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isProcessing
                              ? "Processing..."
                              : "Reject"}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                }
              )}
            </tbody>
          </table>
        </div>
      </DashboardCard>
      {hasMoreRiders ? (
        <div className="mt-5 flex justify-center">
          <button
            type="button"
            disabled={loadingMoreRiders}
            onClick={() => void loadRiders(true)}
            className="rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-bold text-slate-700 disabled:opacity-60"
          >
            {loadingMoreRiders ? "Loading…" : "Load older KYC records"}
          </button>
        </div>
      ) : null}
    </PageContainer>
  );
}
