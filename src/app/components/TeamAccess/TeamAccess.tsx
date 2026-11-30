"use client";

import { FormEvent, useEffect, useState } from "react";

import PageContainer from "../DashboardUI/PageContainer";
import DashboardHeader from "../DashboardUI/DashboardHeader";
import DashboardCard from "../DashboardUI/DashboardCard";
import { DASHBOARD_LABELS, STAFF_DASHBOARDS } from "@/lib/adminRoles";

type StaffRow = {
  _id: string;
  username: string;
  displayName?: string;
  phone?: string;
  email?: string;
  department?: string;
  jobTitle?: string;
  workArea?: string;
  reportingManagerEmail?: string;
  reportCcEmails?: string[];
  dashboards: string[];
  hubs?: string[];
  staffRole?: string;
  totpEnabled?: boolean;
  isActive: boolean;
};
type StaffProfileDraft = {
  _id: string;
  username: string;
  displayName: string;
  phone: string;
  email: string;
  department: string;
  jobTitle: string;
  workArea: string;
  reportingManagerEmail: string;
  reportCcEmails: string;
};

const jsonHeaders = { "Content-Type": "application/json" };

export default function TeamAccess() {
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [department, setDepartment] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [workArea, setWorkArea] = useState("");
  const [reportingManagerEmail, setReportingManagerEmail] = useState("");
  const [reportCcEmails, setReportCcEmails] = useState("");
  const [dashboards, setDashboards] = useState<string[]>(["bookings"]);
  const [hubs, setHubs] = useState("");
  const [namedSuper, setNamedSuper] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffProfileDraft | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const load = async () => {
    try {
      const res = await fetch("/api/admin/staff", {
        cache: "no-store",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setError(
          data.message ||
            (res.status === 401
              ? "Sign in as super admin to open Team Access."
              : res.status === 403
                ? "Only super admin can manage team logins."
                : "Could not load team access.")
        );
        setStaff([]);
        return;
      }
      setError("");
      setStaff(data.data || []);
    } catch {
      setError("Could not load team access. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const toggleDashboard = (id: string) => {
    setDashboards((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setMessage("");
    setSaving(true);
    try {
      const res = await fetch("/api/admin/staff", {
        method: "POST",
        credentials: "include",
        headers: jsonHeaders,
        body: JSON.stringify({
          username,
          password,
          displayName,
          phone,
          email,
          department,
          jobTitle,
          workArea,
          reportingManagerEmail,
          reportCcEmails,
          dashboards,
          hubs,
          staffRole: namedSuper ? "super" : "staff",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!data.success) {
        setError(data.message || "Could not create staff login.");
        return;
      }
      setUsername("");
      setPassword("");
      setDisplayName("");
      setPhone("");
      setEmail("");
      setDepartment("");
      setJobTitle("");
      setWorkArea("");
      setReportingManagerEmail("");
      setReportCcEmails("");
      setDashboards(["bookings"]);
      setHubs("");
      setNamedSuper(false);
      setMessage("Staff login created. They can add and update on assigned dashboards, but cannot delete.");
      await load();
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (!confirm("Remove this staff login?")) return;
    const res = await fetch(`/api/admin/staff/${id}`, {
      method: "DELETE",
      credentials: "include",
    });
    const data = await res.json().catch(() => ({}));
    if (!data.success) {
      setError(data.message || "Could not remove this login.");
      return;
    }
    await load();
  };

  const toggleActive = async (row: StaffRow) => {
    const res = await fetch(`/api/admin/staff/${row._id}`, {
      method: "PATCH",
      credentials: "include",
      headers: jsonHeaders,
      body: JSON.stringify({ isActive: !row.isActive }),
    });
    const data = await res.json().catch(() => ({}));
    if (!data.success) {
      setError(data.message || "Could not update this login.");
      return;
    }
    await load();
  };

  const saveDashboards = async (row: StaffRow, next: string[]) => {
    if (row.staffRole === "super") return;
    if (next.length === 0) {
      setError("Select at least one dashboard.");
      return;
    }
    const res = await fetch(`/api/admin/staff/${row._id}`, {
      method: "PATCH",
      credentials: "include",
      headers: jsonHeaders,
      body: JSON.stringify({ dashboards: next }),
    });
    const data = await res.json().catch(() => ({}));
    if (!data.success) {
      setError(data.message || "Could not update dashboards.");
      return;
    }
    await load();
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingStaff) return;
    setSavingProfile(true);
    setError("");
    setMessage("");
    try {
      const res = await fetch(`/api/admin/staff/${editingStaff._id}`, {
        method: "PATCH",
        credentials: "include",
        headers: jsonHeaders,
        body: JSON.stringify({
          displayName: editingStaff.displayName,
          phone: editingStaff.phone,
          email: editingStaff.email,
          department: editingStaff.department,
          jobTitle: editingStaff.jobTitle,
          workArea: editingStaff.workArea,
          reportingManagerEmail: editingStaff.reportingManagerEmail,
          reportCcEmails: editingStaff.reportCcEmails.split(/[;,\n]/).map((value) => value.trim()).filter(Boolean),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setError(data.message || "Could not update the staff profile.");
        return;
      }
      setEditingStaff(null);
      setMessage("Staff profile updated.");
      await load();
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <PageContainer>
      <DashboardHeader
        title="Team access"
        subtitle="Super admin only. Assign which desks a login can open. Staff can add and update on those desks, never delete. Username + password is enough — no extra authenticator step."
      />
      <DashboardCard>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <input
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="Username"
              className="h-12 rounded-2xl border border-slate-200 px-4"
            />
            <input
              required
              type="password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password (min 8)"
              className="h-12 rounded-2xl border border-slate-200 px-4"
            />
            <input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Display name"
              className="h-12 rounded-2xl border border-slate-200 px-4"
            />
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              inputMode="numeric"
              maxLength={10}
              placeholder="Mobile number (for click to call)"
              className="h-12 rounded-2xl border border-slate-200 px-4"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Employee email"
              className="h-12 rounded-2xl border border-slate-200 px-4"
            />
            <input
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              placeholder="Department (Sales, IT, Design, etc.)"
              className="h-12 rounded-2xl border border-slate-200 px-4"
            />
            <input
              value={jobTitle}
              onChange={(e) => setJobTitle(e.target.value)}
              placeholder="Job title (optional)"
              className="h-12 rounded-2xl border border-slate-200 px-4"
            />
            <input value={workArea} onChange={(e) => setWorkArea(e.target.value)} placeholder="Assigned work area (Sales)" className="h-12 rounded-2xl border border-slate-200 px-4" />
            <input type="email" value={reportingManagerEmail} onChange={(e) => setReportingManagerEmail(e.target.value)} placeholder="Reporting manager email" className="h-12 rounded-2xl border border-slate-200 px-4" />
            <input value={reportCcEmails} onChange={(e) => setReportCcEmails(e.target.value)} placeholder="Report CC emails (comma-separated)" className="h-12 rounded-2xl border border-slate-200 px-4" />
          </div>
          <input
            value={hubs}
            onChange={(e) => setHubs(e.target.value)}
            placeholder="Hub codes (optional, comma-separated). Leave empty for all yards."
            className="h-12 w-full rounded-2xl border border-slate-200 px-4"
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={namedSuper}
              onChange={(e) => setNamedSuper(e.target.checked)}
            />
            Named super (full ops, no hub limit). Shared env password stays as emergency bootstrap.
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold"
              onClick={() => setDashboards([...STAFF_DASHBOARDS])}
            >
              Select all desks
            </button>
            <button
              type="button"
              className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold"
              onClick={() => setDashboards(["bookings"])}
            >
              Bookings only
            </button>
            <button
              type="button"
              className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold"
              onClick={() => setDashboards(["staffops"])}
            >
              Staff &amp; Sales Ops only
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
            {STAFF_DASHBOARDS.map((id) => (
              <label key={id} className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-sm">
                <input
                  type="checkbox"
                  checked={dashboards.includes(id)}
                  onChange={() => toggleDashboard(id)}
                />
                {DASHBOARD_LABELS[id] || id}
              </label>
            ))}
          </div>
          {error ? <p className="text-sm font-semibold text-red-600">{error}</p> : null}
          {message ? <p className="text-sm font-semibold text-[#18B368]">{message}</p> : null}
          <button
            type="submit"
            disabled={saving}
            className="h-12 rounded-full bg-[#18B368] px-8 font-bold text-white disabled:opacity-60"
          >
            {saving ? "Saving..." : "Add staff login"}
          </button>
        </form>
      </DashboardCard>

      <div className="mt-6 space-y-3 lg:hidden">
        {loading ? (
          <p className="rounded-[24px] bg-white p-6 text-sm text-slate-500 shadow-sm">
            Loading team logins...
          </p>
        ) : staff.length === 0 ? (
          <p className="rounded-[24px] bg-white p-6 text-sm text-slate-500 shadow-sm">
            {error
              ? "Team list is empty until super admin can load it."
              : "No staff logins yet. Super admin password still opens everything."}
          </p>
        ) : (
          staff.map((row) => (
            <article
              key={row._id}
              className="rounded-[24px] border border-slate-100 bg-white p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-[#0A1134]">{row.displayName || row.username}</p>
                  <p className="text-xs text-slate-400">{row.username}</p>
                  <p className="mt-1 text-xs text-slate-500">{[row.department, row.jobTitle].filter(Boolean).join(" · ")}</p>
                  {row.phone ? <a className="mt-1 inline-block text-sm font-semibold text-[#18B368]" href={`tel:${row.phone}`}>{row.phone}</a> : null}
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    row.isActive ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {row.isActive ? "Active" : "Off"}
                </span>
              </div>
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Hubs</p>
              <p className="mt-1 text-sm text-slate-700">
                {(row.hubs || []).length ? (row.hubs || []).join(", ") : "All yards"}
                {row.staffRole === "super" ? " · named super" : ""}
              </p>
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">
                Dashboards
              </p>
              {row.staffRole === "super" ? (
                <p className="mt-1 text-sm text-slate-700">All desks</p>
              ) : (
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {STAFF_DASHBOARDS.map((id) => (
                    <label
                      key={id}
                      className="flex min-w-0 items-center gap-2 rounded-xl bg-slate-50 px-3 py-2 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={(row.dashboards || []).includes(id)}
                        onChange={() => {
                          const current = row.dashboards || [];
                          const next = current.includes(id)
                            ? current.filter((item) => item !== id)
                            : [...current, id];
                          void saveDashboards(row, next);
                        }}
                      />
                      <span className="min-w-0 break-words">{DASHBOARD_LABELS[id] || id}</span>
                    </label>
                  ))}
                </div>
              )}
              <div className="mt-4 flex flex-wrap gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  className="font-bold text-[#18B368]"
                  onClick={() => setEditingStaff({
                    _id: row._id,
                    username: row.username,
                    displayName: row.displayName || "",
                    phone: row.phone || "",
                    email: row.email || "",
                    department: row.department || "",
                    jobTitle: row.jobTitle || "",
                    workArea: row.workArea || "",
                    reportingManagerEmail: row.reportingManagerEmail || "",
                    reportCcEmails: (row.reportCcEmails || []).join(", "),
                  })}
                >
                  Edit profile
                </button>
                <button
                  type="button"
                  className="font-bold text-[#18B368]"
                  onClick={() => void toggleActive(row)}
                >
                  {row.isActive ? "Disable" : "Enable"}
                </button>
                <button
                  type="button"
                  className="font-bold text-red-600"
                  onClick={() => void remove(row._id)}
                >
                  Remove
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      <div className="mt-6 hidden overflow-x-auto rounded-[24px] bg-white shadow-sm lg:block">
        <table className="min-w-full text-sm">
          <thead>
            <tr className="border-b text-left text-slate-500">
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Dashboards</th>
              <th className="px-4 py-3">Hubs</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td className="px-4 py-8 text-slate-500" colSpan={5}>
                  Loading team logins...
                </td>
              </tr>
            ) : staff.length === 0 ? (
              <tr>
                <td className="px-4 py-8 text-slate-500" colSpan={5}>
                  {error
                    ? "Team list is empty until super admin can load it."
                    : "No staff logins yet. Super admin password still opens everything."}
                </td>
              </tr>
            ) : (
              staff.map((row) => (
                <tr key={row._id} className="border-b border-slate-100 align-top">
                  <td className="px-4 py-3 font-semibold">
                    {row.displayName || row.username}
                    <div className="text-xs text-slate-400">{row.username}</div>
                    <div className="mt-1 text-xs font-normal text-slate-500">{[row.department, row.jobTitle].filter(Boolean).join(" · ")}</div>
                    {row.phone ? <a className="mt-1 inline-block text-xs text-[#18B368]" href={`tel:${row.phone}`}>{row.phone}</a> : null}
                  </td>
                  <td className="px-4 py-3">
                    {row.staffRole === "super" ? (
                      "All desks"
                    ) : (
                      <div className="grid max-w-xl grid-cols-2 gap-1 xl:grid-cols-3">
                        {STAFF_DASHBOARDS.map((id) => (
                          <label key={id} className="flex items-center gap-1 text-xs">
                            <input
                              type="checkbox"
                              checked={(row.dashboards || []).includes(id)}
                              onChange={() => {
                                const current = row.dashboards || [];
                                const next = current.includes(id)
                                  ? current.filter((item) => item !== id)
                                  : [...current, id];
                                void saveDashboards(row, next);
                              }}
                            />
                            {DASHBOARD_LABELS[id] || id}
                          </label>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {(row.hubs || []).length ? (row.hubs || []).join(", ") : "All yards"}
                    {row.staffRole === "super" ? " · named super" : ""}
                  </td>
                  <td className="px-4 py-3">{row.isActive ? "Active" : "Off"}</td>
                  <td className="px-4 py-3">
                    <button className="mr-3 font-bold text-[#18B368]" onClick={() => setEditingStaff({
                      _id: row._id,
                      username: row.username,
                      displayName: row.displayName || "",
                      phone: row.phone || "",
                      email: row.email || "",
                      department: row.department || "",
                      jobTitle: row.jobTitle || "",
                      workArea: row.workArea || "",
                      reportingManagerEmail: row.reportingManagerEmail || "",
                      reportCcEmails: (row.reportCcEmails || []).join(", "),
                    })}>
                      Edit profile
                    </button>
                    <button className="mr-3 font-bold text-[#18B368]" onClick={() => void toggleActive(row)}>
                      {row.isActive ? "Disable" : "Enable"}
                    </button>
                    <button className="font-bold text-red-600" onClick={() => void remove(row._id)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {editingStaff ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setEditingStaff(null); }}>
          <form onSubmit={saveProfile} className="w-full max-w-lg space-y-4 rounded-3xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="edit-staff-profile-title">
            <div><h2 id="edit-staff-profile-title" className="text-xl font-bold text-[#0A1134]">Edit staff profile</h2><p className="mt-1 text-sm text-slate-500">Login: {editingStaff.username}</p></div>
            <input required maxLength={80} value={editingStaff.displayName} onChange={(event) => setEditingStaff({ ...editingStaff, displayName: event.target.value })} placeholder="Display name" className="h-11 w-full rounded-xl border border-slate-200 px-3" />
            <input inputMode="numeric" maxLength={10} value={editingStaff.phone} onChange={(event) => setEditingStaff({ ...editingStaff, phone: event.target.value })} placeholder="10-digit mobile number" className="h-11 w-full rounded-xl border border-slate-200 px-3" />
            <input type="email" value={editingStaff.email} onChange={(event) => setEditingStaff({ ...editingStaff, email: event.target.value })} placeholder="Employee email" className="h-11 w-full rounded-xl border border-slate-200 px-3" />
            <input maxLength={60} value={editingStaff.department} onChange={(event) => setEditingStaff({ ...editingStaff, department: event.target.value })} placeholder="Department (Sales, IT, Design, etc.)" className="h-11 w-full rounded-xl border border-slate-200 px-3" />
            <input maxLength={80} value={editingStaff.jobTitle} onChange={(event) => setEditingStaff({ ...editingStaff, jobTitle: event.target.value })} placeholder="Job title" className="h-11 w-full rounded-xl border border-slate-200 px-3" />
            <input maxLength={120} value={editingStaff.workArea} onChange={(event) => setEditingStaff({ ...editingStaff, workArea: event.target.value })} placeholder="Assigned work area" className="h-11 w-full rounded-xl border border-slate-200 px-3" />
            <input type="email" value={editingStaff.reportingManagerEmail} onChange={(event) => setEditingStaff({ ...editingStaff, reportingManagerEmail: event.target.value })} placeholder="Reporting manager email" className="h-11 w-full rounded-xl border border-slate-200 px-3" />
            <input value={editingStaff.reportCcEmails} onChange={(event) => setEditingStaff({ ...editingStaff, reportCcEmails: event.target.value })} placeholder="Report CC emails (comma-separated)" className="h-11 w-full rounded-xl border border-slate-200 px-3" />
            <div className="flex justify-end gap-3"><button type="button" onClick={() => setEditingStaff(null)} className="rounded-full border border-slate-200 px-5 py-2 font-semibold text-slate-700">Cancel</button><button disabled={savingProfile} className="rounded-full bg-[#18B368] px-5 py-2 font-bold text-white disabled:opacity-60">{savingProfile ? "Saving…" : "Save profile"}</button></div>
          </form>
        </div>
      ) : null}
    </PageContainer>
  );
}
