import crypto from "node:crypto";
import mongoose from "mongoose";

import Lecture from "../../models/Lecture.js";
import LectureTranscodeJob from "../../models/LectureTranscodeJob.js";
import { PERMISSIONS } from "../../constants/permissions.js";
import {
  assertLectureAccess,
  createLectureError,
} from "../lecture/lecture.service.js";
import {
  buildHlsStoragePrefix,
  deletePrivatePrefix,
  isHlsStorageConfigured,
} from "./hlsStorage.service.js";

const DEFAULT_LEASE_MS = 10 * 60 * 1000; // 10 minutes
const DEFAULT_MAX_ATTEMPTS = 3;
const BASE_RETRY_BACKOFF_MS = 60 * 1000; // 1m, 2m, 4m...

const isValidObjectId = (value) => mongoose.isValidObjectId(value);

const sanitizeJob = (job) => {
  if (!job) return null;
  return {
    jobId: job.jobId,
    status: job.status,
    progressPercent: Number(job.progressPercent || 0),
    attempts: Number(job.attempts || 0),
    maxAttempts: Number(job.maxAttempts || DEFAULT_MAX_ATTEMPTS),
    processingVersion: Number(job.processingVersion || 1),
    startedAt: job.startedAt || null,
    completedAt: job.completedAt || null,
    failedAt: job.failedAt || null,
    errorCode: job.errorCode || "",
    errorMessage: job.errorMessage || "",
    cleanupState: job.cleanupState || "none",
    createdAt: job.createdAt || null,
    updatedAt: job.updatedAt || null,
  };
};

export const serializeLectureHlsStatus = (lecture, latestJob = null, storageConfigured = isHlsStorageConfigured()) => {
  const hls = lecture?.hls || {};
  return {
    lectureId: String(lecture?._id || ""),
    status: hls.status || "not_started",
    processingVersion: Number(hls.processingVersion || 1),
    storageConfigured: Boolean(storageConfigured),
    sourceWidth: hls.sourceWidth ?? null,
    sourceHeight: hls.sourceHeight ?? null,
    sourceDurationSeconds: hls.sourceDurationSeconds ?? null,
    sourceCodec: hls.sourceCodec || "",
    availableRenditions: Array.isArray(hls.availableRenditions)
      ? hls.availableRenditions.map((r) => ({
          label: r.label,
          width: r.width,
          height: r.height,
          videoBitrateKbps: r.videoBitrateKbps,
          audioBitrateKbps: r.audioBitrateKbps,
          bandwidthBps: r.bandwidthBps,
          codecs: r.codecs || "",
          segmentCount: Number(r.segmentCount || 0),
          durationSeconds: Number(r.durationSeconds || 0),
        }))
      : [],
    queuedAt: hls.queuedAt || null,
    processingStartedAt: hls.processingStartedAt || null,
    readyAt: hls.readyAt || null,
    failedAt: hls.failedAt || null,
    errorCode: hls.errorCode || "",
    errorMessage: hls.errorMessage || "",
    cleanupState: hls.cleanupState || "none",
    latestJob: sanitizeJob(latestJob),
  };
};

export const getLectureTranscodeStatus = async ({
  instituteId,
  lectureId,
  user,
  lectureModel = Lecture,
  jobModel = LectureTranscodeJob,
  storageConfigured = isHlsStorageConfigured(),
} = {}) => {
  if (!instituteId) {
    throw createLectureError("LECTURE_INSTITUTE_REQUIRED", "A valid institute context is required.", 400);
  }
  if (!lectureId || !isValidObjectId(lectureId)) {
    throw createLectureError("LECTURE_INVALID_ID", "Invalid lecture ID.", 400);
  }

  const lecture = await lectureModel
    .findOne({ _id: lectureId, instituteId })
    .select("_id instituteId createdBy driveFileId hls")
    .lean();

  if (!lecture) {
    throw createLectureError("LECTURE_NOT_FOUND", "Lecture not found.", 404);
  }

  assertLectureAccess(lecture, user, {
    globalPermissions: [PERMISSIONS.LECTURES_VIEW],
  });

  const latestJob = await jobModel
    .findOne({ instituteId, lectureId: lecture._id })
    .sort({ createdAt: -1 })
    .lean();

  return serializeLectureHlsStatus(lecture, latestJob, storageConfigured);
};

/**
 * Enqueues a durable HLS transcoding job for a lecture without running FFmpeg
 * inside any web request handler.
 */
export const enqueueLectureTranscodeJob = async ({
  instituteId,
  lectureId,
  user,
  lectureModel = Lecture,
  jobModel = LectureTranscodeJob,
  storageConfigured = isHlsStorageConfigured(),
  now = new Date(),
} = {}) => {
  if (!instituteId) {
    throw createLectureError("LECTURE_INSTITUTE_REQUIRED", "A valid institute context is required.", 400);
  }
  if (!lectureId || !isValidObjectId(lectureId)) {
    throw createLectureError("LECTURE_INVALID_ID", "Invalid lecture ID.", 400);
  }

  const lecture = await lectureModel
    .findOne({ _id: lectureId, instituteId })
    .select("_id instituteId createdBy driveFileId status mediaStatus hls")
    .lean();

  if (!lecture) {
    throw createLectureError("LECTURE_NOT_FOUND", "Lecture not found.", 404);
  }

  assertLectureAccess(lecture, user, {
    globalPermissions: [PERMISSIONS.LECTURES_UPDATE],
  });

  if (lecture.status === "Archived") {
    throw createLectureError("LECTURE_ARCHIVED_IMMUTABLE", "Archived lectures cannot be transcoded.", 409);
  }

  if (!storageConfigured) {
    throw createLectureError(
      "HLS_STORAGE_NOT_CONFIGURED",
      "Private HLS object storage is not configured. Original secure MP4 playback remains active.",
      503
    );
  }

  if (!lecture.driveFileId || lecture.mediaStatus === "missing" || lecture.mediaStatus === "trashed") {
    throw createLectureError(
      "LECTURE_VIDEO_UNAVAILABLE",
      "Lecture source video is unavailable for transcoding.",
      409
    );
  }

  const activeJob = await jobModel
    .findOne({
      instituteId,
      lectureId: lecture._id,
      sourceDriveFileId: lecture.driveFileId,
      status: { $in: ["queued", "processing"] },
    })
    .lean();

  if (activeJob) {
    return {
      alreadyQueued: true,
      ...serializeLectureHlsStatus(lecture, activeJob, storageConfigured),
    };
  }

  const nextVersion = Number(lecture.hls?.processingVersion || 0) + 1;
  const storagePrefix = buildHlsStoragePrefix({
    instituteId,
    lectureId: lecture._id,
    processingVersion: nextVersion,
  });
  const jobId = crypto.randomUUID();
  const nowDate = now instanceof Date ? now : new Date(now);

  let createdJob;
  try {
    createdJob = await jobModel.create({
      jobId,
      instituteId,
      lectureId: lecture._id,
      sourceDriveFileId: lecture.driveFileId,
      processingVersion: nextVersion,
      status: "queued",
      progressPercent: 0,
      attempts: 0,
      maxAttempts: DEFAULT_MAX_ATTEMPTS,
      storagePrefix,
      requestedBy: user._id,
      nextAttemptAt: nowDate,
      cleanupState: "none",
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw createLectureError(
        "HLS_JOB_ALREADY_ACTIVE",
        "A transcoding job is already queued or processing for this lecture.",
        409
      );
    }
    throw error;
  }

  await lectureModel.updateOne(
    { _id: lecture._id, instituteId },
    {
      $set: {
        "hls.status": "queued",
        "hls.processingVersion": nextVersion,
        "hls.jobId": jobId,
        "hls.sourceDriveFileId": lecture.driveFileId,
        "hls.storagePrefix": storagePrefix,
        "hls.storageProvider": "s3_compatible",
        "hls.queuedAt": nowDate,
        "hls.errorCode": "",
        "hls.errorMessage": "",
        "hls.cleanupState": "none",
      },
    }
  );

  const updatedLecture = {
    ...lecture,
    hls: {
      ...lecture.hls,
      status: "queued",
      processingVersion: nextVersion,
      jobId,
      sourceDriveFileId: lecture.driveFileId,
      storagePrefix,
      storageProvider: "s3_compatible",
      queuedAt: nowDate,
      errorCode: "",
      errorMessage: "",
      cleanupState: "none",
    },
  };

  return {
    alreadyQueued: false,
    ...serializeLectureHlsStatus(updatedLecture, createdJob, storageConfigured),
  };
};

/**
 * Atomically claims the next eligible queued job OR expired-lease crashed job.
 */
export const claimNextTranscodeJob = async ({
  workerId = `worker-${process.pid}`,
  leaseMs = DEFAULT_LEASE_MS,
  now = new Date(),
  jobModel = LectureTranscodeJob,
  lectureModel = Lecture,
} = {}) => {
  const nowDate = now instanceof Date ? now : new Date(now);
  const lockExpiresAt = new Date(nowDate.getTime() + leaseMs);

  const job = await jobModel
    .findOneAndUpdate(
      {
        $or: [
          { status: "queued", nextAttemptAt: { $lte: nowDate } },
          { status: "processing", lockExpiresAt: { $lte: nowDate } },
        ],
      },
      {
        $set: {
          status: "processing",
          workerId,
          lockExpiresAt,
          startedAt: nowDate,
        },
        $inc: { attempts: 1 },
      },
      {
        sort: { nextAttemptAt: 1, createdAt: 1 },
        new: true,
      }
    )
    .lean();

  if (!job) return null;

  await lectureModel.updateOne(
    { _id: job.lectureId, instituteId: job.instituteId },
    {
      $set: {
        "hls.status": "processing",
        "hls.processingStartedAt": nowDate,
        "hls.errorCode": "",
        "hls.errorMessage": "",
      },
    }
  );

  return job;
};

export const markJobFailedOrRetry = async ({
  job,
  errorCode = "HLS_TRANSCODE_FAILED",
  errorMessage = "HLS transcoding failed.",
  now = new Date(),
  jobModel = LectureTranscodeJob,
  lectureModel = Lecture,
  cleanupPrefix = deletePrivatePrefix,
} = {}) => {
  const nowDate = now instanceof Date ? now : new Date(now);
  const safeCode = String(errorCode || "HLS_TRANSCODE_FAILED").slice(0, 100);
  const safeMessage = String(errorMessage || "HLS transcoding failed.").slice(0, 500);

  const hasAttemptsLeft = Number(job.attempts || 0) < Number(job.maxAttempts || DEFAULT_MAX_ATTEMPTS);

  if (hasAttemptsLeft) {
    const backoffMs = BASE_RETRY_BACKOFF_MS * Math.pow(2, Math.max((job.attempts || 1) - 1, 0));
    const nextAttemptAt = new Date(nowDate.getTime() + backoffMs);

    await jobModel.updateOne(
      { _id: job._id, instituteId: job.instituteId },
      {
        $set: {
          status: "queued",
          workerId: "",
          lockExpiresAt: null,
          nextAttemptAt,
          errorCode: safeCode,
          errorMessage: safeMessage,
        },
      }
    );

    await lectureModel.updateOne(
      { _id: job.lectureId, instituteId: job.instituteId },
      {
        $set: {
          "hls.status": "queued",
          "hls.errorCode": safeCode,
          "hls.errorMessage": `${safeMessage} (retry scheduled)`,
        },
      }
    );

    return { terminal: false, nextAttemptAt };
  }

  let cleanupState = "cleaned";
  if (job.storagePrefix && isHlsStorageConfigured()) {
    try {
      await cleanupPrefix({
        prefix: job.storagePrefix,
        instituteId: job.instituteId,
        lectureId: job.lectureId,
      });
    } catch {
      cleanupState = "failed";
    }
  } else {
    cleanupState = "none";
  }

  await jobModel.updateOne(
    { _id: job._id, instituteId: job.instituteId },
    {
      $set: {
        status: "failed",
        workerId: "",
        lockExpiresAt: null,
        failedAt: nowDate,
        errorCode: safeCode,
        errorMessage: safeMessage,
        cleanupState,
      },
    }
  );

  await lectureModel.updateOne(
    { _id: job.lectureId, instituteId: job.instituteId },
    {
      $set: {
        "hls.status": "failed",
        "hls.failedAt": nowDate,
        "hls.errorCode": safeCode,
        "hls.errorMessage": safeMessage,
        "hls.cleanupState": cleanupState,
      },
    }
  );

  return { terminal: true, cleanupState };
};
