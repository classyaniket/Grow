import { requireOwner } from "@/lib/auth";
import { bad, json, readJson } from "@/lib/api";
import { getRepo } from "@/lib/repo";
import { isMock, newId } from "@/lib/crypto";
import { checkVideoSize, cloudinaryConfigured, destroyVideo, mockSecureUrl, signedUpload } from "@/lib/cloudinary";
import { getUploadToken, saveUploadToken, tokenExpired } from "@/lib/uploadToken";
import { MAX_VIDEO_MB, type Video } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Check an upload token from the /upload page. Returns the token record when it can still be used. */
async function tokenFor(v: string): Promise<{ ok: true; token: NonNullable<Awaited<ReturnType<typeof getUploadToken>>> } | { ok: false; response: Response }> {
  if (!v) return { ok: false, response: bad("Missing upload token.", 401) };
  const token = await getUploadToken(v);
  if (!token) return { ok: false, response: bad("Unknown upload link. Ask Claude for a new link.", 401) };
  if (tokenExpired(token)) return { ok: false, response: bad("This upload link expired. Links last 30 minutes. Ask Claude for a new link.", 410) };
  if (token.used_at && token.video_id && token.video_id !== "") {
    // A link can only start one upload, but "complete" for that same video is still allowed.
    return { ok: true, token };
  }
  return { ok: true, token };
}

export async function POST(req: Request) {
  const owner = (await requireOwner()) === null;
  const body = await readJson<Record<string, unknown>>(req);
  const action = String(body.action || "");
  const repo = await getRepo();

  // The upload page works without login, using a short single-use token from Claude.
  if (!owner && !["upload", "complete"].includes(action)) return bad("unauthorized", 401);

  if (action === "upload") {
    let tokenNote: string | null = null;
    let uploadToken: Awaited<ReturnType<typeof getUploadToken>> = null;
    if (!owner) {
      const tok = await tokenFor(String(body.upload_token || ""));
      if (!tok.ok) return tok.response;
      uploadToken = tok.token;
      if (uploadToken.used_at) return bad("This upload link was already used. Ask Claude for a new link.", 409);
      tokenNote = uploadToken.note;
    }
    const title = String(body.title || "").trim().slice(0, 120) || (tokenNote || "").slice(0, 120);
    if (!title) return bad("Add a title for the video.");
    const size = Number(body.size || 0);
    const sizeError = checkVideoSize(size);
    if (sizeError) return bad(sizeError, 413);
    const mime = String(body.mime || "video/mp4");
    const id = newId();
    const publicId = `creator-hub/mock_${id.slice(0, 8)}`;
    if (!isMock() && !cloudinaryConfigured()) {
      return bad("Cloudinary is not set up yet. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in Vercel, or turn on mock mode.", 503);
    }
    const video: Video = {
      id, title, description: String(body.description || "").slice(0, 2000),
      cloudinary_public_id: isMock() ? publicId : "",
      secure_url: isMock() ? mockSecureUrl(publicId) : "",
      size_bytes: size, mime, duration_s: null, status: isMock() ? "ready" : "uploading", deleted_at: null, created_at: new Date().toISOString(),
    };
    await repo.addVideo(video);
    let upload = null;
    if (!isMock()) upload = signedUpload();
    if (uploadToken) {
      await saveUploadToken({ ...uploadToken, used_at: new Date().toISOString(), video_id: id });
    }
    return json({ ok: true, id, video, upload, mock: isMock(), upload_token: uploadToken?.token || null });
  }

  if (action === "complete") {
    const id = String(body.id || "");
    const video = await repo.getVideo(id);
    if (!video) return bad("Video not found.", 404);
    if (!owner) {
      const tok = await tokenFor(String(body.upload_token || ""));
      if (!tok.ok) return tok.response;
      if (tok.token.video_id !== id) return bad("This upload link belongs to another video.", 403);
    }
    if (isMock()) {
      await repo.updateVideo(id, { status: "ready" });
      return json({ ok: true });
    }
    const publicId = String(body.public_id || "").trim();
    const secureUrl = String(body.secure_url || "").trim();
    if (!publicId || !/^https:\/\//.test(secureUrl)) return bad("Cloudinary did not return the file id and link. Try the upload again.");
    const bytes = Number(body.bytes || body.size || 0);
    if (bytes > MAX_VIDEO_MB * 1024 * 1024) {
      await destroyVideo(publicId).catch(() => "not_found");
      return bad(`This file is ${(bytes / 1048576).toFixed(1)} MB. The Cloudinary free plan accepts up to ${MAX_VIDEO_MB} MB per video. The file was removed again.`, 413);
    }
    await repo.updateVideo(id, {
      cloudinary_public_id: publicId, secure_url: secureUrl,
      size_bytes: bytes > 0 ? bytes : video.size_bytes, status: "ready",
    });
    return json({ ok: true });
  }

  if (action === "update") {
    const id = String(body.id || "");
    const video = await repo.getVideo(id);
    if (!video) return bad("Video not found.", 404);
    await repo.updateVideo(id, {
      title: body.title !== undefined ? String(body.title).slice(0, 120) : video.title,
      description: body.description !== undefined ? String(body.description).slice(0, 2000) : video.description,
    });
    return json({ ok: true });
  }

  if (action === "delete") {
    const id = String(body.id || "");
    const video = await repo.getVideo(id);
    if (!video) return bad("Video not found.", 404);
    const posts = (await repo.listPosts(500)).filter((p) => p.video_id === id && ["scheduled", "working"].includes(p.status));
    if (posts.length && !body.force) return bad(`This video is used by ${posts.length} scheduled post(s). Cancel those posts first.`);
    if (!isMock() && video.cloudinary_public_id) {
      try { await destroyVideo(video.cloudinary_public_id); } catch { /* file may already be gone */ }
    }
    await repo.removeVideo(id);
    return json({ ok: true });
  }

  return bad("Unknown action.");
}
