import "dotenv/config";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import mongoose from "mongoose";

import connectDB from "../config/db.js";
import Lecture from "../models/Lecture.js";
import LectureTranscodeJob from "../models/LectureTranscodeJob.js";
import { fetchDriveFileMediaStream } from "../services/googleDrive/googleDrive.service.js";
import {
  isHlsStorageConfigured,
  putPrivateObject,
} from "../services/hls/hlsStorage.service.js";
import {
  buildFfmpegHlsArgs,
  buildMasterPlaylist,
  planHlsRenditions,
  validateHlsPackage,
} from "../services/hls/hlsTranscodePlan.service.js";
import {
  claimNextTranscodeJob,
  markJobFailedOrRetry,
} from "../services/hls/hlsJob.service.js";

const execFileAsync = promisify(execFile);
const POLL_INTERVAL_MS = Math.max(
  Number.parseInt(process.env.HLS_WORKER_POLL_INTERVAL_MS, 10) || 10000,
  2000
);
const WORKER_ID = `hls-worker-${os.hostname()}-${process.pid}`;

const probeMedia = async (inputPath) => {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    inputPath,
  ]);
  const info = JSON.parse(stdout || "{}");
  const videoStream = (info.streams || []).find((s) => s.codec_type === "video");
  if (!videoStream) {
    throw new Error("Source file does not contain a readable video stream.");
  }

  let fps = 30;
  if (typeof videoStream.r_frame_rate === "string" && videoStream.r_frame_rate.includes("/")) {
    const [num, den] = videoStream.r_frame_rate.split("/").map(Number);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      fps = num / den;
    }
  }

  return {
    width: Number(videoStream.width || 0),
    height: Number(videoStream.height || 0),
    codec: String(videoStream.codec_name || ""),
    fps,
    durationSeconds: Number(info.format?.duration || videoStream.duration || 0),
  };
};

const verifyBinaryAvailable = async (bin) => {
  try {
    await execFileAsync(bin, ["-version"]);
    return true;
  } catch {
    return false;
  }
};

const processJob = async (job) => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ems-hls-"));
  const inputPath = path.join(tempRoot, "source.mp4");
  const outputDir = path.join(tempRoot, "hls");
  fs.mkdirSync(outputDir, { recursive: true });

  try {
    // 1. Stream authorized source directly from Google Drive to temp file (no full RAM buffer).
    const mediaResponse = await fetchDriveFileMediaStream({
      instituteId: job.instituteId,
      fileId: job.sourceDriveFileId,
    });

    if (!mediaResponse.ok || !mediaResponse.body) {
      throw new Error(`Unable to stream source from Google Drive (HTTP ${mediaResponse.status}).`);
    }

    const bodyStream =
      typeof mediaResponse.body.getReader === "function"
        ? Readable.fromWeb(mediaResponse.body)
        : mediaResponse.body;

    await pipeline(bodyStream, fs.createWriteStream(inputPath));

    // 2. Probe real source video dimensions, codec, fps, and duration.
    const sourceMeta = await probeMedia(inputPath);
    const renditions = planHlsRenditions({
      sourceWidth: sourceMeta.width,
      sourceHeight: sourceMeta.height,
    });

    for (const r of renditions) {
      fs.mkdirSync(path.join(outputDir, r.label), { recursive: true });
    }

    // 3. Transcode with FFmpeg using aligned GOPs and keyframes (no shell interpolation).
    const ffmpegArgs = buildFfmpegHlsArgs({
      inputPath,
      outputDir,
      renditions,
      fps: sourceMeta.fps,
    });

    await execFileAsync("ffmpeg", ffmpegArgs, {
      maxBuffer: 10 * 1024 * 1024,
    });

    // 4. Write master playlist and validate every variant & segment.
    const masterPlaylist = buildMasterPlaylist(renditions);
    fs.writeFileSync(path.join(outputDir, "master.m3u8"), masterPlaylist, "utf8");

    const validatedRenditions = validateHlsPackage({
      outputDir,
      renditions,
      expectedDurationSeconds: sourceMeta.durationSeconds,
    });

    // 5. Upload private objects under institute-scoped storage prefix.
    const masterManifestKey = `${job.storagePrefix}/master.m3u8`;
    await putPrivateObject({
      objectKey: masterManifestKey,
      body: Buffer.from(masterPlaylist, "utf8"),
      contentType: "application/vnd.apple.mpegurl",
      instituteId: job.instituteId,
      lectureId: job.lectureId,
    });

    const storedRenditions = [];
    for (const r of validatedRenditions) {
      const playlistKey = `${job.storagePrefix}/${r.label}/index.m3u8`;
      const variantText = fs.readFileSync(
        path.join(outputDir, r.label, "index.m3u8"),
        "utf8"
      );

      await putPrivateObject({
        objectKey: playlistKey,
        body: Buffer.from(variantText, "utf8"),
        contentType: "application/vnd.apple.mpegurl",
        instituteId: job.instituteId,
        lectureId: job.lectureId,
      });

      const segDir = path.join(outputDir, r.label);
      for (const fileName of fs.readdirSync(segDir)) {
        if (!fileName.endsWith(".ts")) continue;
        const segBytes = fs.readFileSync(path.join(segDir, fileName));
        await putPrivateObject({
          objectKey: `${job.storagePrefix}/${r.label}/${fileName}`,
          body: segBytes,
          contentType: "video/mp2t",
          instituteId: job.instituteId,
          lectureId: job.lectureId,
        });
      }

      storedRenditions.push({
        label: r.label,
        width: r.width,
        height: r.height,
        videoBitrateKbps: r.videoBitrateKbps,
        audioBitrateKbps: r.audioBitrateKbps,
        bandwidthBps: r.bandwidthBps,
        codecs: r.codecs,
        playlistKey,
        segmentCount: r.segmentCount,
        durationSeconds: r.durationSeconds,
      });
    }

    // 6. Publish ready metadata atomically — original Drive video remains untouched.
    const readyAt = new Date();
    await LectureTranscodeJob.updateOne(
      { _id: job._id, instituteId: job.instituteId },
      {
        $set: {
          status: "ready",
          progressPercent: 100,
          workerId: "",
          lockExpiresAt: null,
          masterManifestKey,
          completedAt: readyAt,
          errorCode: "",
          errorMessage: "",
        },
      }
    );

    await Lecture.updateOne(
      { _id: job.lectureId, instituteId: job.instituteId },
      {
        $set: {
          "hls.status": "ready",
          "hls.sourceWidth": sourceMeta.width,
          "hls.sourceHeight": sourceMeta.height,
          "hls.sourceDurationSeconds": sourceMeta.durationSeconds,
          "hls.sourceCodec": sourceMeta.codec,
          "hls.availableRenditions": storedRenditions,
          "hls.masterManifestKey": masterManifestKey,
          "hls.readyAt": readyAt,
          "hls.errorCode": "",
          "hls.errorMessage": "",
          "hls.cleanupState": "cleaned",
        },
      }
    );
  } catch (error) {
    await markJobFailedOrRetry({
      job,
      errorCode: error?.code || "HLS_TRANSCODE_FAILED",
      errorMessage: error?.message || "HLS transcoding failed.",
    });
  } finally {
    // Always remove temporary local files.
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
};

const runWorker = async () => {
  if (!isHlsStorageConfigured()) {
    console.error("HLS worker halted: private object storage environment variables are not configured.");
    process.exit(1);
  }

  const [hasFfmpeg, hasFfprobe] = await Promise.all([
    verifyBinaryAvailable("ffmpeg"),
    verifyBinaryAvailable("ffprobe"),
  ]);

  if (!hasFfmpeg || !hasFfprobe) {
    console.error("HLS worker halted: ffmpeg and ffprobe binaries must be installed on the worker host.");
    process.exit(1);
  }

  await connectDB();
  console.log(`HLS transcoding worker started (${WORKER_ID}). Polling every ${POLL_INTERVAL_MS}ms.`);

  let stopping = false;
  const shutdown = async () => {
    stopping = true;
    await mongoose.disconnect().catch(() => {});
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  while (!stopping) {
    const job = await claimNextTranscodeJob({ workerId: WORKER_ID });
    if (job) {
      await processJob(job);
    } else {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }
};

runWorker().catch((error) => {
  console.error("HLS worker fatal error:", error?.code || error?.name || "UNKNOWN_ERROR");
  process.exit(1);
});
