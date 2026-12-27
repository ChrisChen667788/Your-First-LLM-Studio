import { readPressure } from "@/scripts/local-device-check.mjs";
import { allowDeviceRequest } from "./device-launch";
import { decodePressure } from "./pressure-recheck";

function response(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

// No jobs, tickets, controller IDs or test parameters. The UI requests a
// separate reading each time, so cancellation leaves no server-side poller.
export function pressureReader(read: () => unknown = readPressure) {
  return async function sample(request: Request) {
    if (
      !(await allowDeviceRequest(request)) ||
      request.headers.get("x-device-action") !== "pressure" ||
      request.headers.has("x-device-ticket") ||
      request.headers.has("x-device-confirm") ||
      request.signal.aborted
    )
      return response({ enabled: false }, 403);
    try {
      const sample = decodePressure(read());
      if (sample) return response({ ...sample, at: Date.now() });
    } catch {
      /* Sensor details and errors stay on this computer. */
    }
    return response({ unavailable: true }, 503);
  };
}
export const readDevicePressure = pressureReader();
