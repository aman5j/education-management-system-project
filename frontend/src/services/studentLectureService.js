import api, { getAccessToken } from "./api";

const STUDENT_LECTURES_API = "/student/lectures";

export const buildPlaybackStreamUrl = (streamPath = "") => {
  if (!streamPath || typeof streamPath !== "string") {
    return "";
  }

  if (/^https?:\/\//i.test(streamPath)) {
    return streamPath;
  }

  const apiBase = (api.defaults.baseURL || "/api").replace(/\/+$/, "");
  const originBase = apiBase.replace(/\/api$/i, "");
  const normalizedPath = streamPath.startsWith("/")
    ? streamPath
    : `/${streamPath}`;

  return `${originBase}${normalizedPath}`;
};

export const getStudentLectures = async (params = {}) => {
  const response = await api.get(STUDENT_LECTURES_API, {
    params,
    silent: true,
  });

  const data = response?.data?.data || {};

  return {
    lectures: Array.isArray(data.lectures) ? data.lectures : [],
    filters: data.filters || { courses: [], subjects: [], chapters: [] },
    pagination: data.pagination || {
      page: 1,
      limit: 12,
      total: 0,
      totalPages: 1,
    },
  };
};

export const getStudentLectureById = async (id) => {
  const response = await api.get(
    `${STUDENT_LECTURES_API}/${encodeURIComponent(id)}`,
    { silent: true }
  );

  return response?.data?.data?.lecture || null;
};

export const createStudentPlaybackSession = async (id) => {
  const response = await api.post(
    `${STUDENT_LECTURES_API}/${encodeURIComponent(id)}/playback-session`,
    {},
    { silent: true }
  );

  const data = response?.data?.data || {};

  if (!data.streamUrl) {
    throw new Error("Playback session did not return a valid stream URL.");
  }

  return {
    ...data,
    resolvedStreamUrl: buildPlaybackStreamUrl(data.streamUrl),
    resolvedHlsMasterUrl:
      data.hlsAvailable && data.hlsMasterUrl
        ? buildPlaybackStreamUrl(data.hlsMasterUrl)
        : "",
    renditions: Array.isArray(data.renditions) ? data.renditions : [],
  };
};

export const getStudentLectureProgress = async (id) => {
  const response = await api.get(
    `${STUDENT_LECTURES_API}/${encodeURIComponent(id)}/progress`,
    { silent: true }
  );

  return response?.data?.data?.progress || null;
};

export const updateStudentLectureProgress = async (id, payload = {}) => {
  const response = await api.patch(
    `${STUDENT_LECTURES_API}/${encodeURIComponent(id)}/progress`,
    payload,
    { silent: true }
  );

  return response?.data?.data?.progress || null;
};

/**
 * Best-effort keepalive PATCH when the student closes the tab or leaves the page.
 * Uses only the existing in-memory JWT access token and credentials cookie.
 */
export const flushStudentLectureProgressKeepalive = (id, payload = {}) => {
  if (!id || typeof fetch !== "function") return;

  const apiBase = (api.defaults.baseURL || "/api").replace(/\/+$/, "");
  const url = `${apiBase}${STUDENT_LECTURES_API}/${encodeURIComponent(id)}/progress`;
  const token = getAccessToken();

  try {
    fetch(url, {
      method: "PATCH",
      keepalive: true,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    }).catch(() => {
      // Ignore keepalive unload failures so navigation is never disrupted.
    });
  } catch {
    // Ignore synchronous fetch restrictions during unload.
  }
};

const studentLectureService = {
  getStudentLectures,
  getStudentLectureById,
  createStudentPlaybackSession,
  buildPlaybackStreamUrl,
  getStudentLectureProgress,
  updateStudentLectureProgress,
  flushStudentLectureProgressKeepalive,
};

export default studentLectureService;
