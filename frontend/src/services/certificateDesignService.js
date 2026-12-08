
import api from "./api";

const BASE_URL = "/certificate-designs";

const certificateDesignService = {
  getAll(params = {}) {
    return api.get(BASE_URL, { params });
  },

  getById(id, config = {}) {
    return api.get(`${BASE_URL}/${id}`, {
      silent: true,
      // timeout: 60000,
      ...config,
    });
  },

  create(payload) {
    return api.post(BASE_URL, payload);
  },

  update(id, payload) {
    return api.put(`${BASE_URL}/${id}`, payload);
  },

  duplicate(id) {
    return api.post(`${BASE_URL}/${id}/duplicate`);
  },

  updateStatus(id, status) {
    return api.patch(`${BASE_URL}/${id}/status`, { status });
  },

  setDefault(id) {
    return api.patch(`${BASE_URL}/${id}/default`);
  },

  getPreviewData(resultId) {
    return api.get(
      `${BASE_URL}/preview-data/${encodeURIComponent(resultId)}`
    );
  },

  delete(id) {
    return api.delete(`${BASE_URL}/${id}`);
  },
};

export default certificateDesignService;
