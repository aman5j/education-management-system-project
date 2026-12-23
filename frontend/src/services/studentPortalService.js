import api from "./api";

const studentPortalService = {
  async getDashboard() {
    const response = await api.get("/student-portal/dashboard");
    return response.data;
  },

  async getMyAdmissionDetails() {
    const response = await api.get(
      "/student-portal/admission-details"
    );

    return response.data;
  },

  async getMyCourses() {
    const response = await api.get("/student-portal/courses");
    return response.data;
  },

  async getRecommendedCourses() {
    const response = await api.get(
      "/student-portal/recommended-courses"
    );

    return response.data;
  },

  async getMyAttendance(month) {
    const response = await api.get("/student-portal/attendance", {
      params: month ? { month } : {},
    });

    return response.data;
  },

  async getMyFees() {
    const response = await api.get("/student-portal/fees");
    return response.data;
  },


  async getMyExams() {
    const response = await api.get("/student-portal/exams", {
      silent: true,
    });
    return response.data;
  },

  async getExamInstructions(ticketId) {
    const response = await api.get(
      `/student-portal/exams/${ticketId}/instructions`,
      { silent: true }
    );
    return response.data;
  },

  async getMyExamAccessRequest(ticketId) {
    const response = await api.get(
      `/student-portal/exams/${ticketId}/access-request`,
      { silent: true }
    );
    return response.data;
  },

  async requestMyExamAccess(ticketId) {
    const response = await api.post(
      `/student-portal/exams/${ticketId}/access-request`,
      {},
      { silent: true }
    );
    return response.data;
  },

  async startMyExam(ticketId) {
    const response = await api.post(
      `/student-portal/exams/${ticketId}/start`,
      {},
      { silent: true }
    );
    return response.data;
  },

  async submitMyExam(ticketId, answers) {
    const response = await api.post(
      `/student-portal/exams/${ticketId}/submit`,
      { answers },
      { silent: true }
    );
    return response.data;
  },

  async getMyExamResults() {
    const response = await api.get(
      "/student-portal/exams/results",
      { silent: true }
    );
    return response.data;
  },

  async getMyExamResult(resultId) {
    const response = await api.get(
      `/student-portal/exams/results/${resultId}`,
      { silent: true }
    );
    return response.data;
  },

  async getMyCertificates() {
    const response = await api.get(
      "/student-portal/certificates"
    );
    return response.data;
  },


  async getMyDocuments() {
    const response = await api.get("/student-portal/documents", {
      silent: true,
    });
    return response.data;
  },

  async viewMyDocument(documentId) {
    const response = await api.get(
      `/student-portal/documents/${documentId}/view`,
      {
        responseType: "blob",
        silent: true,
      }
    );

    return response.data;
  },

  async downloadMyDocument(documentId) {
    const response = await api.get(
      `/student-portal/documents/${documentId}/download`,
      {
        responseType: "blob",
        silent: true,
      }
    );

    return response.data;
  },

  async getMyOfficialDocuments(filters = {}, options = {}) {
    const params = {
      includeHistory: filters.includeHistory ? "true" : "false",
    };

    if (filters.documentType) {
      params.documentType = String(filters.documentType).trim();
    }

    if (filters.status) {
      params.status = String(filters.status).trim();
    }

    const response = await api.get("/student-portal/documents/official", {
      params,
      signal: options.signal,
      silent: true,
    });

    return response.data;
  },

  async getMyOfficialDocument(issuanceId) {
    const response = await api.get(
      `/student-portal/documents/official/${encodeURIComponent(issuanceId)}`,
      { silent: true }
    );

    return response.data;
  },

  async viewMyOfficialDocument(issuanceId) {
    const response = await api.get(
      `/student-portal/documents/official/${encodeURIComponent(
        issuanceId
      )}/view`,
      {
        responseType: "blob",
        silent: true,
      }
    );

    return response.data;
  },

  async downloadMyOfficialDocument(issuanceId) {
    const response = await api.get(
      `/student-portal/documents/official/${encodeURIComponent(
        issuanceId
      )}/download`,
      {
        responseType: "blob",
        silent: true,
      }
    );

    return response.data;
  },





  async getMyProfile() {
    const response = await api.get("/student-portal/profile", {
      silent: true,
    });
    return response.data;
  },

  async updateMyProfile(payload) {
    const response = await api.put(
      "/student-portal/profile",
      payload,
      { silent: true }
    );
    return response.data;
  },

  async uploadMyProfilePhoto(file) {
    const formData = new FormData();
    formData.append("profileImage", file);

    const response = await api.post(
      "/student-portal/profile/photo",
      formData,
      {
        headers: {
          "Content-Type": "multipart/form-data",
        },
        silent: true,
      }
    );

    return response.data;
  },


  /* Leave Service APIs */

  async getMyLeaveAdmissions() {
    const response = await api.get(
      "/student-portal/leave/admissions",
      { silent: true }
    );
    return response.data;
  },

  async applyForLeave(payload) {
    const response = await api.post(
      "/student-portal/leave",
      payload,
      { silent: true }
    );
    return response.data;
  },

  async getMyLeaveRequests() {
    const response = await api.get(
      "/student-portal/leave",
      { silent: true }
    );
    return response.data;
  },

  async cancelMyLeaveRequest(requestId) {
    const response = await api.patch(
      `/student-portal/leave/${requestId}/cancel`,
      {},
      { silent: true }
    );
    return response.data;
  },


  async getMyCertificatePdf(certificateId) {
    const response = await api.get(
      `/student-portal/certificates/${encodeURIComponent(certificateId)}/pdf`,
      {
        responseType: "blob",
        silent: true,
        timeout: 60000,
      }
    );

    return response.data;
  },


};

export default studentPortalService;