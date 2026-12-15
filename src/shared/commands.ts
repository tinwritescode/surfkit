import type { HeaderPair } from "./types.ts";

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function buildFfmpegCommand(params: {
  readonly url: string;
  readonly audioUrl?: string;
  readonly headers: readonly HeaderPair[];
  readonly outputFilename: string;
}): string {
  const headerLines = params.headers
    .filter((h) => h.name.toLowerCase() !== "cookie")
    .map((h) => `${h.name}: ${h.value}`)
    .join("\r\n");

  const headerArg = headerLines ? `-headers ${shellQuote(`${headerLines}\r\n`)} ` : "";
  if (params.audioUrl) {
    return `ffmpeg ${headerArg}-i ${shellQuote(params.url)} ${headerArg}-i ${shellQuote(params.audioUrl)} -c copy -movflags +faststart ${shellQuote(params.outputFilename)}`;
  }
  return `ffmpeg ${headerArg}-i ${shellQuote(params.url)} -c copy -movflags +faststart ${shellQuote(params.outputFilename)}`;
}

export function buildYtDlpCommand(params: {
  readonly url: string;
  readonly headers: readonly HeaderPair[];
  readonly outputFilename: string;
}): string {
  const headerFlags = params.headers
    .filter((h) => ["referer", "origin", "user-agent"].includes(h.name.toLowerCase()))
    .map((h) => `--add-header ${shellQuote(`${h.name}: ${h.value}`)}`)
    .join(" ");

  const prefix = headerFlags ? `yt-dlp ${headerFlags}` : "yt-dlp";
  return `${prefix} -o ${shellQuote(params.outputFilename)} ${shellQuote(params.url)}`;
}
