const ILLEGAL_FILENAME_CHARS = /[<>:"/\\|?*\x00-\x1f]/g;
const WHITESPACE_RUN = /\s+/g;

export function sanitizeFilenameSegment(raw: string, maxLength = 90): string {
  const cleaned = raw
    .replace(ILLEGAL_FILENAME_CHARS, " ")
    .replace(WHITESPACE_RUN, " ")
    .trim()
    .replace(/^\.+|\.+$/g, "");
  if (!cleaned) return "video";
  return cleaned.slice(0, maxLength).trim() || "video";
}

export interface BuildFilenameInput {
  readonly template: string;
  readonly title: string;
  readonly quality?: string;
  readonly extension: string;
  readonly host?: string;
  readonly date?: Date;
}

export function buildDownloadFilename(input: BuildFilenameInput): string {
  const d = input.date ?? new Date();
  const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const cleanTitle = sanitizeFilenameSegment(input.title, 90);
  const cleanQuality = input.quality ? sanitizeFilenameSegment(input.quality, 24) : "";
  const cleanHost = input.host ? sanitizeFilenameSegment(input.host, 40) : "";
  const cleanExt = input.extension.replace(/^\.+/, "").toLowerCase() || "mp4";

  let stem = input.template
    .replace(/\{title\}/gi, cleanTitle)
    .replace(/\{quality\}/gi, cleanQuality)
    .replace(/\{host\}/gi, cleanHost)
    .replace(/\{date\}/gi, dateStr);

  // Collapse dangling separators if {quality} or {host} was empty
  stem = stem
    .replace(/[-_\s]+$/g, "")
    .replace(/^[-_\s]+/g, "")
    .replace(/([_-])\1+/g, "$1")
    .trim();

  const finalStem = sanitizeFilenameSegment(stem || cleanTitle, 110);
  return `${finalStem}.${cleanExt}`;
}

export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || !Number.isFinite(bytes) || bytes <= 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return "";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function formatBitrate(bps: number | undefined): string {
  if (bps === undefined || !Number.isFinite(bps) || bps <= 0) return "";
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)} Mbps`;
  return `${Math.round(bps / 1000)} kbps`;
}
