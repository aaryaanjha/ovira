import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { currentUser, sessionName } from "../../../../lib/auth.mjs";
import { handlers } from "../../../../lib/admin-api.mjs";
import { audit } from "../../../../lib/audit.mjs";
import { can } from "../../../../lib/roles.mjs";
import { deleteFromSupabase, isSupabaseStorageUrl, supabaseStorageConfigured, uploadToSupabase } from "../../../../lib/storage.mjs";
import { addMedia, deleteMedia } from "../../../../lib/store.mjs";
import { ForbiddenError, InputError } from "../../../../lib/validation.mjs";
import { body, clientIp, failure, json, limited, rejectOrigin } from "../../../../lib/http.mjs";
import { hasPersistentDatabase } from "../../../../lib/database.mjs";

// Vercel rejects request bodies over 4.5 MB before they reach this code, so keep uploads below it.
const maximumImageBytes = 4 * 1024 * 1024;

function imageMime(bytes) {
  if (bytes.length > 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes.length > 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return "";
}

async function uploadImage(request, user) {
  if (!can(user, "content.edit")) throw new ForbiddenError();
  const contentLength = Number(request.headers.get("content-length"));
  if (contentLength && contentLength > maximumImageBytes + 128 * 1024) throw new InputError("Image files must be no larger than 4 MB.");
  const form = await request.formData();
  const file = form.get("file");
  if (!file || typeof file.arrayBuffer !== "function") throw new InputError("Choose an image file to upload.");
  if (file.size < 1 || file.size > maximumImageBytes) throw new InputError("Image files must be no larger than 4 MB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const mimeType = imageMime(bytes);
  if (!mimeType) throw new InputError("Upload a valid JPG, PNG, or WebP image.");
  const id = randomUUID();
  const fileName = path.basename(file.name || "image").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 140) || "image";
  if (supabaseStorageConfigured()) {
    const url = await uploadToSupabase(id, fileName, bytes, mimeType);
    try {
      const media = await addMedia({ id, fileName, mimeType, size: bytes.length, url });
      await audit(user, "media.upload", fileName);
      return json({ data: { ...media, url: "/media/" + media.id } }, 201);
    } catch (error) {
      await deleteFromSupabase(url).catch(() => {});
      throw error;
    }
  }
  if (process.env.VERCEL === "1") throw new InputError("Image uploads need SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.");
  const media = await addMedia({ id, fileName, mimeType, size: bytes.length });
  const directory = path.join(process.cwd(), ".data", "media");
  const destination = path.join(directory, media.id);
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(destination, bytes, { flag: "wx" });
  } catch (error) {
    await unlink(destination).catch(cleanupError => {
      if (cleanupError.code !== "ENOENT") throw cleanupError;
    });
    await deleteMedia(media.id);
    throw error;
  }
  await audit(user, "media.upload", fileName);
  return json({ data: { ...media, url: "/media/" + media.id } }, 201);
}

async function removeImage(request, user) {
  if (!can(user, "content.delete")) throw new ForbiddenError();
  const data = await body(request, 2000);
  const media = await deleteMedia(data.id);
  if (media.url && isSupabaseStorageUrl(media.url)) await deleteFromSupabase(media.url);
  else if (!media.url) await unlink(path.join(process.cwd(), ".data", "media", media.id)).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  await audit(user, "media.delete", media.fileName);
  return json({ data: true });
}

async function handle(request, context) {
  const { resource } = await context.params;
  const method = request.method;
  const write = method !== "GET";
  const ip = clientIp(request);
  if (write && rejectOrigin(request)) return json({ error: "Invalid request origin." }, 403);
  const user = await currentUser(request.cookies.get(sessionName)?.value, { quiet: resource === "alerts", space: resource === "my-space" }).catch(() => null);
  if (!user) return json({ error: "Your session has ended. Sign in again." }, 401);
  if (limited(request, "admin:" + user.id, 300, 60000)) return json({ error: "Too many requests. Wait a minute and try again." }, 429);
  if (write && !hasPersistentDatabase()) {
    return json({ error: "Saving is disabled until DATABASE_URL is set in Vercel to your Supabase connection string." }, 503);
  }
  const handler = Object.hasOwn(handlers, resource) ? handlers[resource] : null;
  if (!handler && resource !== "media") return json({ error: "Not found." }, 404);
  if (user.mustChangePassword && !handler?.public) {
    return json({ error: "Choose a new password in My account before continuing." }, 403);
  }
  try {
    if (resource === "media" && method === "POST") return await uploadImage(request, user);
    if (resource === "media" && method === "DELETE") return await removeImage(request, user);
    const run = handler?.[method];
    if (typeof run !== "function") return json({ error: "Method not allowed." }, 405);
    const query = Object.fromEntries(new URL(request.url).searchParams);
    const result = await run(user, { query, ip, host: request.headers.get("host") || "", body: limit => body(request, limit) });
    if (write && handler.content) {
      revalidatePath("/", "layout");
      if (resource === "blogs" && result?.slug) {
        revalidatePath("/ivf-blog");
        revalidatePath("/article/" + result.slug);
        if (result.previousSlug) revalidatePath("/article/" + result.previousSlug);
      }
    }
    if (handler.download) {
      return new Response(result, { headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="' + (handler.filename ? handler.filename() : "ovira-leads-" + new Date().toISOString().slice(0, 10) + ".csv") + '"',
        "Cache-Control": "no-store",
      } });
    }
    return json({ data: result ?? true });
  } catch (error) {
    if (error instanceof ForbiddenError) {
      await audit(user, "denied", resource, method, ip);
      return json({ error: "Your role does not allow this." }, 403);
    }
    return failure(error, write ? "The change could not be saved. Please try again." : "This could not be loaded. Please try again.");
  }
}

export function GET(request, context) { return handle(request, context); }
export function POST(request, context) { return handle(request, context); }
export function PATCH(request, context) { return handle(request, context); }
export function DELETE(request, context) { return handle(request, context); }
export function PUT(request, context) { return handle(request, context); }
