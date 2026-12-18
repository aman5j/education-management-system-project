import api from "./api";

export const getLiveClasses = (params = {}) =>
  api.get("/live-classes", {
    params,
    silent: true,
  });

export const getLiveClassSummary = () =>
  api.get("/live-classes/summary", {
    silent: true,
  });

export const getLiveClassPlatformOptions = () =>
  api.get("/live-classes/platform-options", {
    silent: true,
  });

export const getLiveClassFacultyOptions = () =>
  api.get("/live-classes/faculty-options", {
    silent: true,
  });

export const getLiveClassAcademicOptions = () =>
  api.get("/live-classes/academic-options", {
    silent: true,
  });

export const getLiveClassStudentOptions = (params = {}) =>
  api.get("/live-classes/student-options", {
    params: {
      limit: 20,
      ...params,
    },
    silent: true,
  });

export const searchLiveClassStudentOptions = (params = {}) =>
  getLiveClassStudentOptions(params);

export const getLiveClassFacultyAudienceOptions = (params = {}) =>
  api.get("/live-classes/faculty-audience-options", {
    params: {
      limit: 20,
      ...params,
    },
    silent: true,
  });

export const getLiveClass = (id) =>
  api.get(`/live-classes/${id}`, {
    silent: true,
  });

export const createLiveClass = (payload) =>
  api.post("/live-classes", payload, {
    silent: true,
  });

export const updateLiveClass = (id, payload) =>
  api.put(`/live-classes/${id}`, payload, {
    silent: true,
  });

export const scheduleLiveClass = (id) =>
  api.patch(
    `/live-classes/${id}/schedule`,
    {},
    {
      silent: true,
    }
  );

export const moveLiveClassToDraft = (id) =>
  api.patch(
    `/live-classes/${id}/draft`,
    {},
    {
      silent: true,
    }
  );

export const cancelLiveClass = (id, cancellationReason) =>
  api.patch(
    `/live-classes/${id}/cancel`,
    { cancellationReason },
    {
      silent: true,
    }
  );

export const provisionLiveClassMeeting = (id, payload = {}) =>
  api.post(`/live-classes/${id}/provision-meeting`, payload, {
    silent: true,
  });

export const startLiveClass = (id) =>
  api.post(
    `/live-classes/${id}/start`,
    {},
    {
      silent: true,
    }
  );

export const joinLiveClass = (id) =>
  api.post(
    `/live-classes/${id}/join`,
    {},
    {
      silent: true,
    }
  );

export const endLiveClass = (id) =>
  api.post(
    `/live-classes/${id}/end`,
    {},
    {
      silent: true,
    }
  );

export const getStudentLiveClasses = (params = {}) =>
  api.get("/live-classes/student", {
    params,
    silent: true,
  });

export const getStudentLiveClassSummary = () =>
  api.get("/live-classes/student/summary", {
    silent: true,
  });

export const getStudentLiveClass = (id) =>
  api.get(`/live-classes/student/${id}`, {
    silent: true,
  });

export const joinStudentLiveClass = (id) =>
  api.post(
    `/live-classes/student/${id}/join`,
    {},
    {
      silent: true,
    }
  );
