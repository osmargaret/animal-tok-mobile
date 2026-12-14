export function isVideoMediaUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const clean = url.trim().toLowerCase();
  if (!clean) return false;
  if (clean.includes("/video/upload/") && !clean.endsWith(".jpg") && !clean.endsWith(".png")) {
    return true;
  }
  return /\.(mp4|mov|m4v|webm|mkv|3gp|avi)(\?.*)?$/i.test(clean);
}

/**
 * Extracts a genuine JPEG thumbnail frame URL from a Cloudinary video URL,
 * or returns a non-video image URL unchanged. Returns "" if the URI only points
 * to a raw/local video file without a JPEG poster.
 */
export function getVideoThumbnailUrl(
  videoUrl?: string | null,
  imageUrl?: string | null
): string {
  const cleanImg = typeof imageUrl === "string" ? imageUrl.trim() : "";
  if (cleanImg && !isVideoMediaUrl(cleanImg)) {
    return cleanImg;
  }

  const cleanVid = typeof videoUrl === "string" ? videoUrl.trim() : "";
  if (!cleanVid) return "";

  if (cleanVid.includes("/video/upload/")) {
    return cleanVid
      .replace(/\/video\/upload\/(?:[^/]+\/)?(?=v\d+\/|[^/]+\.[a-z0-9]+$)/i, (match) => {
        // Insert frame-0 JPEG transformation cleanly while preserving version/transforms
        return match.replace(/\/video\/upload\//i, "/video/upload/so_0,f_jpg,q_auto/");
      })
      .replace(/\/video\/upload\//i, (m) => m) // safety no-op if already handled
      .replace(/\.(mp4|mov|m4v|webm|mkv|3gp|avi)(\?.*)?$/i, ".jpg");
  }

  return "";
}

