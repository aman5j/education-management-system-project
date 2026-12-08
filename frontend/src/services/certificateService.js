
import api from "./api";

const certificateService = {
  getCertificates(params = {}) {
    return api.get("/certificates", {
      params,
      silent: true,
    });
  },

  getEligibleResults(params = {}) {
    return api.get("/certificates/eligible-students", {
      params,
      silent: true,
    });
  },

  generateCertificate(resultId) {
    return api.post(
      `/certificates/generate/${resultId}`,
      {},
      { silent: true }
    );
  },

  getCertificateById(id) {
    return api.get(`/certificates/${id}`, {
      silent: true,
    });
  },

  shareCertificate(id) {
    return api.patch(
      `/certificates/${id}/share`,
      {},
      { silent: true }
    );
  },

  reserveCertificateGeneration(resultId, designId) {
    return api.post(
      `/certificates/reserve/${encodeURIComponent(resultId)}`,
      { designId },
      { silent: true }
    );
  },

  finalizeCertificatePdf(id, blob, reservationToken) {
    const formData = new FormData();
    formData.append("pdf", blob, "certificate.pdf");

    return api.post(
      `/certificates/${encodeURIComponent(id)}/finalize`,
      formData,
      {
        silent: true,
        timeout: 120000,
        headers: {
          "x-certificate-reservation-token": reservationToken,
        },
      }
    );
  },

  getCertificatePdf(id) {
    return api.get(
      `/certificates/${encodeURIComponent(id)}/pdf`,
      {
        responseType: "blob",
        silent: true,
        timeout: 60000,
      }
    );
  },


  reserveCertificateQrRefresh(id) {
    return api.post(
      `/certificates/${encodeURIComponent(id)}/refresh-qr/reserve`,
      {},
      { silent: true }
    );
  },

  finalizeCertificateQrRefresh(id, blob, refreshToken) {
    const formData = new FormData();
    formData.append("pdf", blob, "certificate-qr-refreshed.pdf");

    return api.post(
      `/certificates/${encodeURIComponent(id)}/refresh-qr/finalize`,
      formData,
      {
        silent: true,
        timeout: 120000,
        headers: {
          "x-certificate-qr-refresh-token": refreshToken,
        },
      }
    );
  },

  failCertificateGeneration(id, reservationToken, message) {
    return api.post(
      `/certificates/${encodeURIComponent(id)}/fail`,
      { message },
      {
        silent: true,
        headers: {
          "x-certificate-reservation-token": reservationToken,
        },
      }
    );
  },

};

export default certificateService;