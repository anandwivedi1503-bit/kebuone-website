import assert from "node:assert/strict";

import {
  getStaffReportEmailConfiguration,
  sendStaffReportEmail,
} from "../src/lib/staffReportEmail";

const envNames = ["STAFF_REPORTS_RESEND_API_KEY", "STAFF_REPORTS_FROM_EMAIL", "RESEND_API_KEY", "NOTIFY_FROM_EMAIL"] as const;
const previousEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]));
const previousFetch = globalThis.fetch;
const report = {
  reportId: "report-test-1",
  employeeName: "Sales test",
  username: "sales.test",
  managerEmail: "manager@example.com",
  ccEmails: ["copy@example.com", "copy@example.com", "invalid-address"],
  reportType: "DAILY",
  periodStart: new Date("2026-12-02T00:00:00+05:30"),
  periodEnd: new Date("2026-12-02T00:00:00+05:30"),
  summary: "Email pipeline self-test",
};

async function main() {
  try {
    delete process.env.STAFF_REPORTS_RESEND_API_KEY;
    delete process.env.STAFF_REPORTS_FROM_EMAIL;
    delete process.env.RESEND_API_KEY;
    delete process.env.NOTIFY_FROM_EMAIL;
    const unconfigured = getStaffReportEmailConfiguration();
    assert.equal(unconfigured.ready, false);
    assert.deepEqual(unconfigured.missingSettings, ["STAFF_REPORTS_RESEND_API_KEY", "STAFF_REPORTS_FROM_EMAIL"]);
    const missingKey = await sendStaffReportEmail(report);
    assert.equal(missingKey.status, "NOT_CONFIGURED");
    assert.equal(missingKey.issue, "MISSING_API_KEY");

    process.env.RESEND_API_KEY = "re_legacy_test_secret";
    process.env.NOTIFY_FROM_EMAIL = "EVUDDY <reports@example.com>";
    assert.equal(getStaffReportEmailConfiguration().ready, true);
    const calls: Array<{ url: string; init?: RequestInit; payload?: Record<string, unknown> }> = [];
    globalThis.fetch = async (input, init) => {
      const url = String(input);
      const payload = JSON.parse(String(init?.body || "{}")) as Record<string, unknown>;
      calls.push({ url, init, payload });
      return new Response(JSON.stringify({ id: "re_test_message" }), { status: 200 });
    };
    const accepted = await sendStaffReportEmail(report);
    assert.equal(accepted.status, "SENT");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.resend.com/emails");
    assert.equal(calls[0].payload?.from, "EVUDDY <reports@example.com>");
    assert.deepEqual(calls[0].payload?.to, ["manager@example.com"]);
    assert.deepEqual(calls[0].payload?.cc, ["copy@example.com"]);

    process.env.STAFF_REPORTS_RESEND_API_KEY = "re_dedicated_test_secret";
    process.env.STAFF_REPORTS_FROM_EMAIL = "reports-dedicated@example.com";
    await sendStaffReportEmail(report);
    assert.equal(calls.length, 2);
    assert.equal(new Headers(calls[1].init?.headers).get("Authorization"), "Bearer re_dedicated_test_secret");
    assert.equal(calls[1].payload?.from, "reports-dedicated@example.com");

    globalThis.fetch = async () => new Response(JSON.stringify({ message: "sender is not verified" }), { status: 403 });
    const rejected = await sendStaffReportEmail(report);
    assert.equal(rejected.status, "FAILED");
    assert.equal(rejected.issue, "PROVIDER_REJECTED");
    console.log("staff-report-email-selftest: ok");
  } finally {
    globalThis.fetch = previousFetch;
    for (const name of envNames) {
      const value = previousEnv[name];
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
