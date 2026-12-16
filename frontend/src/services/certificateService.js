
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
      `/certificates/generate/${encodeURIComponent(resultId)}`,
      {},
      { silent: true }
    );
  },

  getCertificateById(id) {
    return api.get(
      `/certificates/${encodeURIComponent(id)}`,
      { silent: true }
    );
  },

  getDocumentStudioContext(id) {
    return api.get(
      `/certificates/${encodeURIComponent(id)}/document-studio-context`,
      { silent: true }
    );
  },

  shareCertificate(id) {
    return api.patch(
      `/certificates/${encodeURIComponent(id)}/share`,
      {},
      { silent: true }
    );
  },

  reserveCertificateGeneration(resultId, designId) {
    return api.post(
      `/certificates/reserve/${encodeURIComponent(resultId)}`,
      { designId },
      { silent: true, 
        // timeout: 60000 
      }
    );
  },

  finalizeCertificatePdf(id, blob, reservationToken) {
    if (!(blob instanceof Blob) || blob.size === 0) {
      throw new Error("The generated certificate PDF is empty.");
    }

    if (blob.type && blob.type !== "application/pdf") {
      throw new Error("The generated certificate is not a PDF.");
    }

    const formData = new FormData();

    formData.append(
      "pdf",
      blob,
      "certificate.pdf"
    );

    return api.post(
      `/certificates/${encodeURIComponent(id)}/finalize`,
      formData,
      {
        silent: true,
        // timeout: 120000,
        headers: {
          "x-certificate-reservation-token": reservationToken,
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

  getCertificatePdf(id) {
    return api.get(
      `/certificates/${encodeURIComponent(id)}/pdf`,
      {
        responseType: "blob",
        silent: true,
        // timeout: 60000,
      }
    );
  },

  reserveCertificateQrRefresh(id) {
    return api.post(
      `/certificates/${encodeURIComponent(id)}/refresh-qr/reserve`,
      {},
      { silent: true, 
        // timeout: 60000
       }
    );
  },

  finalizeCertificateQrRefresh(id, blob, refreshToken) {
    if (!(blob instanceof Blob) || blob.size === 0) {
      throw new Error("The refreshed certificate PDF is empty.");
    }

    const formData = new FormData();

    formData.append(
      "pdf",
      blob,
      "certificate-qr-refreshed.pdf"
    );

    return api.post(
      `/certificates/${encodeURIComponent(id)}/refresh-qr/finalize`,
      formData,
      {
        silent: true,
        // timeout: 120000,
        headers: {
          "x-certificate-qr-refresh-token": refreshToken,
        },
      }
    );
  },
};

export default certificateService;
