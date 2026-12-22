import fs from "node:fs";
import path from "node:path";

/**
 * Pure, testable HLS rendition planning, FFmpeg command generation,
 * package validation, and authenticated playlist rewriting.
 *
 * CRITICAL: Never upscales a lower-resolution source to fabricate HD renditions.
 */

export const HLS_SEGMENT_DURATION_SECONDS = 4;

export const RENDITION_LADDER = Object.freeze([
  Object.freeze({
    label: "1080p",
    targetHeight: 1080,
    videoBitrateKbps: 4200,
    maxrateKbps: 4800,
    bufsizeKbps: 8400,
    audioBitrateKbps: 128,
    codecs: "avc1.640028,mp4a.40.2",
  }),
  Object.freeze({
    label: "720p",
    targetHeight: 720,
    videoBitrateKbps: 2200,
    maxrateKbps: 2600,
    bufsizeKbps: 4400,
    audioBitrateKbps: 128,
    codecs: "avc1.4d401f,mp4a.40.2",
  }),
  Object.freeze({
    label: "480p",
    targetHeight: 480,
    videoBitrateKbps: 1100,
    maxrateKbps: 1350,
    bufsizeKbps: 2200,
    audioBitrateKbps: 96,
    codecs: "avc1.4d401e,mp4a.40.2",
  }),
  Object.freeze({
    label: "360p",
    targetHeight: 360,
    videoBitrateKbps: 600,
    maxrateKbps: 750,
    bufsizeKbps: 1200,
    audioBitrateKbps: 96,
    codecs: "avc1.42e01e,mp4a.40.2",
  }),
]);

const HLS_ASSET_PATTERNS = Object.freeze({
  master: /^master\.m3u8$/,
  renditionDir: /^[a-z0-9_-]{2,20}$/,
  renditionFile: /^(index\.m3u8|seg_\d{5}\.ts)$/,
});

const makeEven = (num) => Math.max(Math.floor(num / 2) * 2, 2);

const computeScaledDimensions = (sourceWidth, sourceHeight, targetHeight) => {
  const height = makeEven(Math.min(sourceHeight, targetHeight));
  const aspect = sourceWidth / sourceHeight;
  const width = makeEven(Math.round(height * aspect));
  return { width, height };
};

/**
 * Generates real playable renditions strictly <= sourceHeight (never upscales).
 */
export const planHlsRenditions = ({ sourceWidth, sourceHeight }) => {
  const w = Number(sourceWidth);
  const h = Number(sourceHeight);

  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
    throw new Error("Valid source video width and height are required.");
  }

  const eligible = RENDITION_LADDER.filter((tier) => h >= tier.targetHeight);

  if (eligible.length === 0) {
    // Source is below 360p — emit ONLY its native resolution; never invent higher ones.
    const native = computeScaledDimensions(w, h, h);
    return [
      {
        label: `${native.height}p`,
        width: native.width,
        height: native.height,
        videoBitrateKbps: 450,
        maxrateKbps: 600,
        bufsizeKbps: 900,
        audioBitrateKbps: 96,
        bandwidthBps: (450 + 96) * 1000,
        codecs: "avc1.42e01e,mp4a.40.2",
        relativePlaylist: `${native.height}p/index.m3u8`,
      },
    ];
  }

  return eligible.map((tier) => {
    const dims = computeScaledDimensions(w, h, tier.targetHeight);
    return {
      label: tier.label,
      width: dims.width,
      height: dims.height,
      videoBitrateKbps: tier.videoBitrateKbps,
      maxrateKbps: tier.maxrateKbps,
      bufsizeKbps: tier.bufsizeKbps,
      audioBitrateKbps: tier.audioBitrateKbps,
      bandwidthBps: (tier.videoBitrateKbps + tier.audioBitrateKbps) * 1000,
      codecs: tier.codecs,
      relativePlaylist: `${tier.label}/index.m3u8`,
    };
  });
};

/**
 * Builds safe FFmpeg CLI argument array (never shell-interpolated) with GOP
 * and keyframe alignment across all renditions.
 */
export const buildFfmpegHlsArgs = ({
  inputPath,
  outputDir,
  renditions,
  fps = 30,
  segmentDurationSeconds = HLS_SEGMENT_DURATION_SECONDS,
}) => {
  if (!inputPath || !outputDir || !Array.isArray(renditions) || renditions.length === 0) {
    throw new Error("inputPath, outputDir, and non-empty renditions are required.");
  }

  const safeFps = Number.isFinite(fps) && fps >= 10 && fps <= 120 ? Math.round(fps) : 30;
  const gopSize = Math.max(Math.round(safeFps * segmentDurationSeconds), 24);
  const args = ["-y", "-hide_banner", "-i", inputPath];

  for (const r of renditions) {
    const dir = path.join(outputDir, r.label);
    const playlistPath = path.join(dir, "index.m3u8");
    const segmentPattern = path.join(dir, "seg_%05d.ts");

    args.push(
      "-vf",
      `scale=${r.width}:${r.height}:flags=lanczos,format=yuv420p`,
      "-c:v",
      "libx264",
      "-preset",
      "medium",
      "-profile:v",
      r.height >= 1080 ? "high" : r.height >= 480 ? "main" : "baseline",
      "-b:v",
      `${r.videoBitrateKbps}k`,
      "-maxrate",
      `${r.maxrateKbps}k`,
      "-bufsize",
      `${r.bufsizeKbps}k`,
      "-g",
      String(gopSize),
      "-keyint_min",
      String(gopSize),
      "-sc_threshold",
      "0",
      "-force_key_frames",
      `expr:gte(t,n_forced*${segmentDurationSeconds})`,
      "-c:a",
      "aac",
      "-b:a",
      `${r.audioBitrateKbps}k`,
      "-ac",
      "2",
      "-ar",
      "48000",
      "-hls_time",
      String(segmentDurationSeconds),
      "-hls_playlist_type",
      "vod",
      "-hls_flags",
      "independent_segments",
      "-hls_segment_filename",
      segmentPattern,
      playlistPath
    );
  }

  return args;
};

export const buildMasterPlaylist = (renditions = []) => {
  const lines = ["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-INDEPENDENT-SEGMENTS"];

  for (const r of renditions) {
    lines.push(
      `#EXT-X-STREAM-INF:BANDWIDTH=${r.bandwidthBps},AVERAGE-BANDWIDTH=${Math.round(
        r.bandwidthBps * 0.85
      )},RESOLUTION=${r.width}x${r.height},CODECS="${r.codecs}"`
    );
    lines.push(r.relativePlaylist || `${r.label}/index.m3u8`);
  }

  return `${lines.join("\n")}\n`;
};

const parsePlaylistDuration = (manifestText) => {
  let total = 0;
  const regex = /#EXTINF:([0-9]+(?:\.[0-9]+)?),/g;
  let match;
  while ((match = regex.exec(manifestText)) !== null) {
    total += Number(match[1]);
  }
  return Math.round(total * 100) / 100;
};

const extractSegmentFiles = (manifestText) =>
  manifestText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));

export const validateHlsPackage = ({
  outputDir,
  renditions,
  expectedDurationSeconds = null,
}) => {
  const masterPath = path.join(outputDir, "master.m3u8");
  if (!fs.existsSync(masterPath)) {
    throw new Error("Master playlist master.m3u8 is missing.");
  }

  const masterText = fs.readFileSync(masterPath, "utf8");
  if (!masterText.includes("#EXTM3U") || !masterText.includes("#EXT-X-STREAM-INF")) {
    throw new Error("Master playlist is malformed.");
  }

  const validated = [];

  for (const r of renditions) {
    const relPlaylist = r.relativePlaylist || `${r.label}/index.m3u8`;
    const variantPath = path.join(outputDir, relPlaylist);

    if (!masterText.includes(relPlaylist)) {
      throw new Error(`Master playlist missing variant ${relPlaylist}.`);
    }

    if (!fs.existsSync(variantPath)) {
      throw new Error(`Variant playlist ${relPlaylist} is missing.`);
    }

    const variantText = fs.readFileSync(variantPath, "utf8");
    if (!variantText.includes("#EXTM3U") || !variantText.includes("#EXT-X-ENDLIST")) {
      throw new Error(`Variant playlist ${relPlaylist} is incomplete.`);
    }

    const segments = extractSegmentFiles(variantText);
    if (segments.length === 0) {
      throw new Error(`Variant playlist ${relPlaylist} references zero segments.`);
    }

    for (const segName of segments) {
      if (!HLS_ASSET_PATTERNS.renditionFile.test(segName)) {
        throw new Error(`Unexpected segment filename ${segName}.`);
      }
      const segPath = path.join(outputDir, r.label, segName);
      if (!fs.existsSync(segPath) || fs.statSync(segPath).size <= 0) {
        throw new Error(`Missing or empty segment ${r.label}/${segName}.`);
      }
    }

    const durationSeconds = parsePlaylistDuration(variantText);
    if (
      Number.isFinite(expectedDurationSeconds) &&
      expectedDurationSeconds > 0 &&
      Math.abs(durationSeconds - expectedDurationSeconds) > 5
    ) {
      throw new Error(
        `Duration mismatch in ${r.label}: got ${durationSeconds}s, expected ~${expectedDurationSeconds}s.`
      );
    }

    validated.push({
      ...r,
      segmentCount: segments.length,
      durationSeconds,
    });
  }

  return validated;
};

export const validateHlsAssetRouteParams = ({ rendition = "", asset = "" } = {}) => {
  if (!HLS_ASSET_PATTERNS.renditionDir.test(rendition)) {
    return false;
  }
  return HLS_ASSET_PATTERNS.renditionFile.test(asset);
};

export const rewriteMasterPlaylistWithTicket = ({
  manifestText,
  lectureId,
  ticket,
}) => {
  const encodedLectureId = encodeURIComponent(String(lectureId));
  const encodedTicket = encodeURIComponent(String(ticket));

  return manifestText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return line;
      const parts = trimmed.split("/");
      if (parts.length !== 2 || !validateHlsAssetRouteParams({ rendition: parts[0], asset: parts[1] })) {
        throw new Error(`Invalid variant URI in master playlist: ${trimmed}`);
      }
      return `/api/student/lectures/${encodedLectureId}/hls/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}?ticket=${encodedTicket}`;
    })
    .join("\n");
};

export const rewriteVariantPlaylistWithTicket = ({
  manifestText,
  lectureId,
  rendition,
  ticket,
}) => {
  const encodedLectureId = encodeURIComponent(String(lectureId));
  const encodedRendition = encodeURIComponent(String(rendition));
  const encodedTicket = encodeURIComponent(String(ticket));

  return manifestText
    .split(/\r?\n/)
    .map((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return line;
      if (!HLS_ASSET_PATTERNS.renditionFile.test(trimmed)) {
        throw new Error(`Invalid segment URI in variant playlist: ${trimmed}`);
      }
      return `/api/student/lectures/${encodedLectureId}/hls/${encodedRendition}/${encodeURIComponent(trimmed)}?ticket=${encodedTicket}`;
    })
    .join("\n");
};
