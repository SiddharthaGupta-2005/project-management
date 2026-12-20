export function getInitials(nameOrEmail = "") {
  const clean = nameOrEmail.trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function formatDate(dateString) {
  if (!dateString) return "";
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatFileSize(bytes = 0) {
  if (!bytes) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(size >= 10 || unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}

export function getFileNameFromUrl(url = "") {
  try {
    const raw = String(url);
    if (raw.startsWith("#")) {
      return raw || "attachment";
    }
    const cleanUrl = raw.split(/[?#]/)[0];
    const last = cleanUrl.split("/").pop() || "attachment";
    const decoded = decodeURIComponent(last)
      .replace(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i,
        ""
      )
      .replace(/^\d+-/, "");
    return decoded || "attachment";
  } catch {
    return "attachment";
  }
}

export function formatDurationMinutes(totalMinutes = 0) {
  const mins = Math.max(0, Math.round(Number(totalMinutes) || 0));
  if (mins === 0) return "0m";
  const d = Math.floor(mins / (8 * 60));
  const remAfterDays = mins % (8 * 60);
  const h = Math.floor(remAfterDays / 60);
  const m = remAfterDays % 60;
  const parts = [];
  if (d > 0) parts.push(`${d}d`);
  if (h > 0) parts.push(`${h}h`);
  if (m > 0) parts.push(`${m}m`);
  return parts.join(" ");
}

export function parseDurationToMinutes(raw = "") {
  const str = String(raw || "").trim().toLowerCase();
  if (!str) return null;
  if (/^\d+$/.test(str)) {
    const n = Number.parseInt(str, 10);
    return n > 0 ? n : null;
  }
  const tokenRe = /(\d+(?:\.\d+)?)\s*(w|d|h|m)/g;
  let total = 0;
  let matched = false;
  let m;
  while ((m = tokenRe.exec(str)) !== null) {
    matched = true;
    const val = Number.parseFloat(m[1]);
    const unit = m[2];
    if (unit === "w") total += val * 5 * 8 * 60;
    else if (unit === "d") total += val * 8 * 60;
    else if (unit === "h") total += val * 60;
    else if (unit === "m") total += val;
  }
  const rounded = Math.round(total);
  return matched && rounded > 0 ? rounded : null;
}
