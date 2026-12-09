
import api from "./api";

const BASE_URL = "/document-designs";

const documentDesignService = {
  async getDesigns(params = {}) {
    const response = await api.get(BASE_URL, { params });
    return response.data;
  },

  async getDesign(id) {
    const response = await api.get(`${BASE_URL}/${id}`);
    return response.data;
  },

  async createDesign(payload) {
    const response = await api.post(BASE_URL, payload);
    return response.data;
  },

  async updateDesign(id, payload) {
    const response = await api.put(`${BASE_URL}/${id}`, payload);
    return response.data;
  },

  async duplicateDesign(id) {
    const response = await api.post(`${BASE_URL}/${id}/duplicate`);
    return response.data;
  },

  async updateStatus(id, status) {
    const response = await api.patch(`${BASE_URL}/${id}/status`, {
      status,
    });
    return response.data;
  },

  async setDefault(id) {
    const response = await api.patch(`${BASE_URL}/${id}/default`);
    return response.data;
  },

  async deleteDesign(id) {
    const response = await api.delete(`${BASE_URL}/${id}`);
    return response.data;
  },
};

export default documentDesignService;
