import api from "./api";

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
  };
};

const studentLectureService = {
  getStudentLectures,
  getStudentLectureById,
  createStudentPlaybackSession,
  buildPlaybackStreamUrl,
};

export default studentLectureService;
