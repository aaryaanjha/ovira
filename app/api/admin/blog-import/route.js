import { currentUser, sessionName } from "../../../../lib/auth.mjs";
import { extractDocxText } from "../../../../lib/docx.mjs";
import { failure, json, limited, rejectOrigin } from "../../../../lib/http.mjs";
import { can } from "../../../../lib/roles.mjs";
import { InputError } from "../../../../lib/validation.mjs";

// Vercel rejects request bodies over 4.5 MB before they reach this code, so keep uploads below it.
const maximumUploadBytes = 4 * 1024 * 1024;

export async function POST(request) {
  if (rejectOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const user = await currentUser(request.cookies.get(sessionName)?.value).catch(() => null);
  if (!user) return json({ error: "Sign in to continue." }, 401);
  if (!can(user, "content.edit") || user.mustChangePassword) return json({ error: "Your role does not allow this." }, 403);
  if (limited(request, "admin-import", 20, 60000)) return json({ error: "Too many imports. Wait a minute and try again." }, 429);

  try {
    const contentLength = Number(request.headers.get("content-length"));
    if (contentLength && contentLength > maximumUploadBytes + 128 * 1024) {
      throw new InputError("DOCX files must be no larger than 4 MB.");
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!file || typeof file.arrayBuffer !== "function" || !file.name.toLowerCase().endsWith(".docx")) {
      throw new InputError("Choose a DOCX document to import.");
    }
    if (file.size < 1 || file.size > maximumUploadBytes) {
      throw new InputError("DOCX files must be no larger than 4 MB.");
    }
    const text = extractDocxText(Buffer.from(await file.arrayBuffer()));
    return json({ data: { text } });
  } catch (error) {
    return failure(error, "The document could not be imported. Please try again.");
  }
}
