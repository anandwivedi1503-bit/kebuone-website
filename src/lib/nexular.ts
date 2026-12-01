export const NEXULAR_GRAPHQL_ENDPOINT = "https://fleet.nexular.com/graphql";

const CURRENT_TELEMETRY_QUERY = `
  query EvuddyNexularCurrent($deviceId: DeviceId!) {
    characteristics(deviceId: $deviceId) {
      deviceCharacteristics {
        status { status timestamp }
        geolocation {
          current {
            timestamp latitude longitude altitude velocity directionDegrees
            hdop satellitesUsed positionHeld fixAgeSeconds
          }
        }
        power {
          current {
            timestamp
            internalBattery { voltage }
            externalBattery { voltage }
          }
        }
      }
      vehicleCharacteristics {
        status { status timestamp }
        lock { current { timestamp state } }
      }
    }
  }
`;

const SET_LOCK_MUTATION = `
  mutation EvuddySetLock($id: DeviceId!, $locked: Boolean!) {
    setLock(id: $id, locked: $locked) { requestId }
  }
`;

export type NexularCurrentCharacteristics = {
  deviceCharacteristics?: {
    status?: { status?: string | null; timestamp?: string | null } | null;
    geolocation?: {
      current?: {
        timestamp?: string | null;
        latitude?: string | number | null;
        longitude?: string | number | null;
        altitude?: string | number | null;
        velocity?: string | number | null;
        directionDegrees?: string | number | null;
        hdop?: string | number | null;
        satellitesUsed?: string | number | null;
        positionHeld?: boolean | null;
        fixAgeSeconds?: string | number | null;
      } | null;
    } | null;
    power?: {
      current?: {
        timestamp?: string | null;
        internalBattery?: { voltage?: string | number | null } | null;
        externalBattery?: { voltage?: string | number | null } | null;
      } | null;
    } | null;
  } | null;
  vehicleCharacteristics?: {
    status?: { status?: string | null; timestamp?: string | null } | null;
    lock?: {
      current?: { timestamp?: string | null; state?: string | null } | null;
    } | null;
  } | null;
};

export class NexularRequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
    this.name = "NexularRequestError";
  }
}

export function parseNexularNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function parseNexularDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export async function fetchNexularCurrent(
  deviceId: string
): Promise<NexularCurrentCharacteristics> {
  const payload = await postNexularGraphql<{
    characteristics?: NexularCurrentCharacteristics | null;
  }>(CURRENT_TELEMETRY_QUERY, { deviceId });

  if (!payload || !("characteristics" in payload)) {
    throw new NexularRequestError("Nexular response did not include characteristics.", 502);
  }

  return payload.characteristics || {};
}

async function postNexularGraphql<T>(query: string, variables?: Record<string, unknown>) {
  const apiKey = process.env.NEXULAR_API_KEY;
  if (!apiKey) {
    throw new NexularRequestError("Nexular API key is not configured.", 503);
  }

  const response = await fetch(NEXULAR_GRAPHQL_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      query,
      ...(variables ? { variables } : {}),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    throw new NexularRequestError(
      response.status === 429
        ? "Nexular rate limit reached."
        : `Nexular returned HTTP ${response.status}.`,
      response.status
    );
  }

  const payload = (await response.json()) as {
    data?: T;
    errors?: Array<{ message?: string }>;
  };

  if (payload.errors?.length) {
    const details = payload.errors
      .map((error) => safeNexularErrorMessage(error.message))
      .filter(Boolean)
      .slice(0, 3)
      .join("; ")
      .slice(0, 400);
    throw new NexularRequestError(
      details ? `Nexular GraphQL query failed: ${details}` : "Nexular GraphQL query failed.",
      502
    );
  }

  if (!payload.data) throw new NexularRequestError("Nexular response did not include data.", 502);
  return payload.data;
}

function safeNexularErrorMessage(value: unknown): string {
  let message = String(value || "").replace(/\s+/g, " ").trim();
  const apiKey = process.env.NEXULAR_API_KEY;
  if (apiKey) message = message.split(apiKey).join("[redacted]");
  return message
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\bs:[a-z\d._~+/-]+(?::[a-z\d._~+/-]+)*/gi, "[redacted]")
    .slice(0, 180);
}

export async function requestNexularLock(deviceId: string, locked: boolean): Promise<string> {
  const payload = await postNexularGraphql<{
    setLock?: { requestId?: string | null } | null;
  }>(SET_LOCK_MUTATION, { id: deviceId, locked });
  const requestId = String(payload.setLock?.requestId || "").trim();
  if (!requestId) throw new NexularRequestError("Nexular did not return a lock request ID.", 502);
  return requestId;
}

export type NexularDeviceRequestStatus =
  | "PENDING"
  | "COMPLETED"
  | "FAILED_DEVICE_REJECT"
  | "FAILED_MAX_RETRIES_EXCEEDED"
  | "FAILED_BAD_REQUEST"
  | "FAILED_BAD_RESPONSE"
  | "CANCELLED"
  | "EXPIRED"
  | "UNKNOWN";

export async function fetchNexularDeviceRequestStatus(
  requestId: string
): Promise<NexularDeviceRequestStatus> {
  // The provider's supplied schema describes the requestId argument but not its GraphQL scalar.
  // JSON string encoding safely creates a GraphQL string literal without guessing that scalar.
  const query = `query EvuddyDeviceRequest { deviceRequest(requestId: ${JSON.stringify(requestId)}) { status } }`;
  const payload = await postNexularGraphql<{
    deviceRequest?: { status?: string | null } | null;
  }>(query);
  const status = String(payload.deviceRequest?.status || "").trim().toUpperCase();
  const valid = new Set<NexularDeviceRequestStatus>([
    "PENDING",
    "COMPLETED",
    "FAILED_DEVICE_REJECT",
    "FAILED_MAX_RETRIES_EXCEEDED",
    "FAILED_BAD_REQUEST",
    "FAILED_BAD_RESPONSE",
    "CANCELLED",
    "EXPIRED",
  ]);
  return valid.has(status as NexularDeviceRequestStatus)
    ? (status as NexularDeviceRequestStatus)
    : "UNKNOWN";
}
