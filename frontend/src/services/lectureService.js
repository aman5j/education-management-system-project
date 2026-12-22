import api from "./api";

const LECTURES_API = "/lectures";

export const getLectures = async (params = {}) => {
  const response = await api.get(LECTURES_API, {
    params,
    silent: true,
  });

  const data = response?.data?.data || {};

  return {
    lectures: Array.isArray(data.lectures) ? data.lectures : [],
    pagination: data.pagination || {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 1,
    },
  };
};

export const getLectureById = async (id) => {
  const response = await api.get(
    `${LECTURES_API}/${encodeURIComponent(id)}`,
    { silent: true }
  );

  return response?.data?.data?.lecture || null;
};

export const createLecture = async (payload) => {
  const response = await api.post(LECTURES_API, payload, {
    silent: true,
  });

  return response?.data?.data?.lecture || null;
};

export const updateLecture = async (id, payload) => {
  const response = await api.put(
    `${LECTURES_API}/${encodeURIComponent(id)}`,
    payload,
    { silent: true }
  );

  return response?.data?.data?.lecture || null;
};

export const publishLecture = async (id) => {
  const response = await api.patch(
    `${LECTURES_API}/${encodeURIComponent(id)}/publish`,
    {},
    { silent: true }
  );

  return response?.data?.data?.lecture || null;
};

export const unpublishLecture = async (id) => {
  const response = await api.patch(
    `${LECTURES_API}/${encodeURIComponent(id)}/unpublish`,
    {},
    { silent: true }
  );

  return response?.data?.data?.lecture || null;
};

export const archiveLecture = async (id) => {
  const response = await api.patch(
    `${LECTURES_API}/${encodeURIComponent(id)}/archive`,
    {},
    { silent: true }
  );

  return response?.data?.data?.lecture || null;
};

export const deleteLecture = async (id) => {
  const response = await api.delete(
    `${LECTURES_API}/${encodeURIComponent(id)}`,
    { silent: true }
  );

  return response?.data || {
    success: true,
    message: "Draft lecture deleted.",
  };
};

export const getLectureWiseReport = async (params = {}) => {
  const response = await api.get(`${LECTURES_API}/reports/lectures`, {
    params,
    silent: true,
  });

  const data = response?.data?.data || {};
  return {
    rows: Array.isArray(data.rows) ? data.rows : [],
    summary: data.summary || {
      totalLectures: 0,
      totalStartedStudents: 0,
      totalCompletedStudents: 0,
      averageCompletionRate: 0,
    },
    pagination: data.pagination || {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 1,
    },
  };
};

export const getStudentWiseReport = async (params = {}) => {
  const response = await api.get(`${LECTURES_API}/reports/students`, {
    params,
    silent: true,
  });

  const data = response?.data?.data || {};
  return {
    rows: Array.isArray(data.rows) ? data.rows : [],
    pagination: data.pagination || {
      page: 1,
      limit: 20,
      total: 0,
      totalPages: 1,
    },
  };
};

export const getLectureTranscodeStatus = async (id) => {
  const response = await api.get(
    `${LECTURES_API}/${encodeURIComponent(id)}/transcode`,
    { silent: true }
  );

  return response?.data?.data || null;
};

export const enqueueLectureTranscode = async (id) => {
  const response = await api.post(
    `${LECTURES_API}/${encodeURIComponent(id)}/transcode`,
    {},
    { silent: true }
  );

  return response?.data?.data || null;
};

const lectureService = {
  getLectures,
  getLectureById,
  createLecture,
  updateLecture,
  publishLecture,
  unpublishLecture,
  archiveLecture,
  deleteLecture,
  getLectureWiseReport,
  getStudentWiseReport,
  getLectureTranscodeStatus,
  enqueueLectureTranscode,
};

export default lectureService;
