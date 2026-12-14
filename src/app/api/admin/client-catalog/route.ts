import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongodb";
import { getAdminSession } from "@/lib/adminAuth";
import AuditLog from "@/models/AuditLog";
import ManagedRentalCatalog from "@/models/ManagedRentalCatalog";
import {
  getManagedRentalCatalog,
  normalizeManagedRentalCatalog,
} from "@/lib/managedRentalCatalog";

export const dynamic = "force-dynamic";

async function superAdmin() {
  const session = await getAdminSession();
  if (!session) {
    return { session: null, response: NextResponse.json({ success: false, message: "Unauthorized admin request" }, { status: 401 }) };
  }
  if (session.role !== "super") {
    return { session, response: NextResponse.json({ success: false, message: "Only super admin can change the public rental catalogue." }, { status: 403 }) };
  }
  return { session, response: null };
}

export async function GET() {
  const gate = await superAdmin();
  if (gate.response) return gate.response;
  try {
    await connectDB();
    const [data, historyDoc] = await Promise.all([
      getManagedRentalCatalog(),
      ManagedRentalCatalog.findOne({ key: "public-v1" }).select("history").lean(),
    ]);
    const history = (historyDoc as { history?: unknown[] } | null)?.history || [];
    return NextResponse.json({ success: true, data, history }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ success: false, message: "Could not load catalogue settings." }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const gate = await superAdmin();
  if (gate.response || !gate.session) return gate.response;
  try {
    await connectDB();
    const body = await req.json();
    const expectedRevision = Number(body?.expectedRevision);
    const normalized = normalizeManagedRentalCatalog(body?.catalog);
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || !normalized) {
      return NextResponse.json({ success: false, message: "Invalid catalogue values. Rates must be whole rupee amounts from ₹1 to ₹100,000, with all four existing plans." }, { status: 400 });
    }

    const values = {
      hourlyRate: normalized.hourlyRate,
      planRates: normalized.planRates,
      features: normalized.features,
      updatedBy: gate.session.username.slice(0, 80),
    };
    let saved: Record<string, unknown> | null = null;

    if (expectedRevision === 0) {
      try {
        const created = await ManagedRentalCatalog.create({
          key: "public-v1",
          revision: 1,
          ...values,
          history: [{ revision: 1, ...values }],
        });
        saved = created.toObject() as Record<string, unknown>;
      } catch (error) {
        if ((error as { code?: number })?.code !== 11000) throw error;
        return NextResponse.json({ success: false, message: "Catalogue settings changed in another session. Reload and try again." }, { status: 409 });
      }
    } else {
      saved = (await ManagedRentalCatalog.findOneAndUpdate(
        { key: "public-v1", revision: expectedRevision },
        {
          $set: values,
          $inc: { revision: 1 },
          $push: {
            history: {
              $each: [{ revision: expectedRevision + 1, ...values }],
              $slice: -10,
            },
          },
        },
        { new: true, runValidators: true }
      ).lean()) as Record<string, unknown> | null;
      if (!saved) {
        return NextResponse.json({ success: false, message: "Catalogue settings changed in another session. Reload and try again." }, { status: 409 });
      }
    }

    try {
      await AuditLog.create({
        actor: gate.session.username,
        action: "update_public_rental_catalog",
        entity: "ManagedRentalCatalog",
        entityId: "public-v1",
        detail: `revision=${String(saved.revision)} hourly=${normalized.hourlyRate} rentToOwnPromo=${normalized.features.showRentToOwnPromo} planRates=${normalized.planRates.map((row) => `${row.id}:${row.daily}/${row.weekly}/${row.monthly}`).join(",")}`,
      });
    } catch (error) {
      console.error("RENTAL CATALOG AUDIT LOG ERROR:", error);
    }

    const [data, historyDoc] = await Promise.all([
      getManagedRentalCatalog(),
      ManagedRentalCatalog.findOne({ key: "public-v1" }).select("history").lean(),
    ]);
    const history = (historyDoc as { history?: unknown[] } | null)?.history || [];
    return NextResponse.json({ success: true, data, history }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("MANAGED RENTAL CATALOG WRITE ERROR:", error);
    return NextResponse.json({ success: false, message: "Could not save catalogue settings." }, { status: 500 });
  }
}

