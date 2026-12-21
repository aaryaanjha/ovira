import { body, clientIpKnown, failure, json, rejectOrigin, sharedLimited } from "../../../lib/http.mjs";
import { hasAppointmentStorage, newLead } from "../../../lib/store.mjs";

export async function POST(request) {
  if (rejectOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  if (await sharedLimited(request, "appointments", clientIpKnown() ? 8 : 60, 60000)) {
    return json({ error: "Please wait a minute and try again." }, 429);
  }
  if (!hasAppointmentStorage()) {
    console.error("Appointment form disabled: configure DATABASE_URL.");
    return json({ error: "Online requests are temporarily unavailable. Please call or WhatsApp our team directly." }, 503);
  }
  try {
    await newLead(await body(request, 8000));
    return json({ ok: true }, 201);
  } catch (error) {
    return failure(error, "We could not save your appointment request. Please try again or contact our team directly.");
  }
}
