
import platformApi from "./platformApi";

const platformInstituteService = {
  async getInstitutes(params = {}) {
    const response = await platformApi.get("/institutes", {
      params,
    });

    return response.data.data;
  },

  async getInstitute(id) {
    const response = await platformApi.get(`/institutes/${id}`);

    return response.data.data.institute;
  },

  async createInstitute(payload) {
    const response = await platformApi.post(
      "/institutes",
      payload
    );

    return response.data.data.institute;
  },

  async updateInstitute(id, payload) {
    const response = await platformApi.put(
      `/institutes/${id}`,
      payload
    );

    return response.data.data.institute;
  },

  async updateStatus(id, status) {
    const response = await platformApi.patch(
      `/institutes/${id}/status`,
      { status }
    );

    return response.data.data.institute;
  },

  async provisionInstitute(id) {
    const response = await platformApi.post(
      `/institutes/${id}/provision`
    );

    return response.data;
  },

  async createInstituteAdmin(id, payload) {
    const response = await platformApi.post(
      `/institutes/${id}/admin`,
      payload
    );

    return response.data;
  },

  // PHASE 3 & 5.4 — DOMAIN MANAGEMENT

  async getDomainStatus(id) {
    const response = await platformApi.get(
      `/institutes/${id}/domain`
    );

    return response.data.data;
  },

  async updateDomain(id, domain) {
    const response = await platformApi.put(
      `/institutes/${id}/domain`,
      { domain }
    );

    return response.data;
  },

  async removeDomain(id) {
    const response = await platformApi.delete(
      `/institutes/${id}/domain`
    );

    return response.data;
  },

  async requestDomainVerification(id) {
    const response = await platformApi.post(
      `/institutes/${id}/domain/request-verification`
    );

    return response.data;
  },

  async verifyDomain(id) {
    const response = await platformApi.post(
      `/institutes/${id}/domain/verify`
    );

    return response.data;
  },

  async checkDomainRouting(id) {
    const response = await platformApi.post(
      `/institutes/${id}/domain/check-routing`
    );

    return response.data;
  },

  async attachDomainToNetlify(id) {
    const response = await platformApi.post(
      `/institutes/${id}/domain/attach-netlify`
    );

    return response.data;
  },

  async provisionDomainSsl(id) {
    const response = await platformApi.post(
      `/institutes/${id}/domain/provision-ssl`
    );

    return response.data;
  },

  async syncDomainSsl(id) {
    const response = await platformApi.post(
      `/institutes/${id}/domain/sync-ssl`
    );

    return response.data;
  },

  async getDomainHistory(id, params = {}) {
    const response = await platformApi.get(
      `/institutes/${id}/domain/history`,
      { params }
    );

    return response.data.data;
  },
};

export default platformInstituteService;
