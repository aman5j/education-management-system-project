
import { useState } from "react";
import { FiRefreshCw } from "react-icons/fi";

import certificateService from "../../../services/certificateService";
import api from "../../../services/api";

import {
  renderCertificate,
} from "../certificate-designs/certificateCanvasUtils.js";

import {
  createCertificatePdfBlob,
} from "../certificate-designs/certificatePdfRenderer";

import notification, {
  getApiErrorMessage,
} from "../../../utils/notification";

const unwrap = (response) =>
  response?.data?.data ?? response?.data ?? response;

const getApiOrigin = () => {
  const base = api.defaults.baseURL || "";

  if (/^https?:\/\//i.test(base)) {
    return base.replace(/\/api\/?$/i, "").replace(/\/+$/, "");
  }

  return window.location.origin;
};

export default function CertificateQrRefreshAction({
  certificate,
  onRefreshed,
}) {
  const [refreshing, setRefreshing] = useState(false);

  const handleRefresh = async () => {
    if (
      !certificate?._id ||
      refreshing ||
      certificate.generationState !== "Generated" ||
      certificate.status === "Revoked"
    ) {
      return;
    }

    const confirmed = await notification.confirm({
      title: "Refresh certificate QR?",
      text:
        `The PDF for ${certificate.certificateNo} will be re-rendered ` +
        "using its original saved design. Its certificate number, " +
        "verification code and issue date will remain unchanged.",
      confirmText: "Refresh QR",
      cancelText: "Cancel",
      icon: "question",
      confirmButtonColor: "#2563eb",
    });

    if (!confirmed) return;

    let renderedCanvas = null;
    setRefreshing(true);

    try {
      // Step 1: Reserve refresh and retrieve the original design snapshot.
      const reserveResponse =
        await certificateService.reserveCertificateQrRefresh(
          certificate._id
        );

      const reservation = unwrap(reserveResponse);

      if (
        !reservation?.certificateId ||
        !reservation?.refreshToken ||
        !reservation?.design?.designConfiguration?.fabric ||
        !reservation?.tokenValues
      ) {
        throw new Error(
          "The server returned incomplete QR refresh data."
        );
      }

      // Step 2: Render the exact original saved design.
      const canvasElement = document.createElement("canvas");

      const rendered = await renderCertificate({
        canvasElement,
        design: reservation.design,
        tokenValues: reservation.tokenValues,
        apiOrigin: getApiOrigin(),
        retina: true,
      });

      renderedCanvas = rendered.canvas;

      // Step 3: Generate a replacement PDF in the browser.
      const safeCertificateNo = String(
        reservation.certificateNo || "certificate"
      ).replace(/[^a-zA-Z0-9_-]/g, "_");

      const pdfBlob = await createCertificatePdfBlob({
        canvas: renderedCanvas,
        fileName: `${safeCertificateNo}-refreshed.pdf`,
        multiplier: 3,
        qrOverlays: rendered.qrPlacements,
      });

      // Step 4: Upload the replacement. The backend atomically swaps the saved PDF.
      const finalizeResponse =
        await certificateService.finalizeCertificateQrRefresh(
          reservation.certificateId,
          pdfBlob,
          reservation.refreshToken
        );

      const finalized = unwrap(finalizeResponse);

      if (
        finalized?.generationState !== "Generated" ||
        !finalized?.certificateUrl
      ) {
        throw new Error(
          "The server did not confirm the refreshed certificate PDF."
        );
      }

      notification.success(
        "Certificate QR refreshed successfully."
      );

      if (onRefreshed) {
        await onRefreshed();
      }
    } catch (error) {
      notification.error(getApiErrorMessage(error));
    } finally {
      if (renderedCanvas) {
        renderedCanvas.dispose();
      }

      setRefreshing(false);
    }
  };

  if (
    certificate?.generationState !== "Generated" ||
    certificate?.status === "Revoked"
  ) {
    return null;
  }

  return (
    <div className="cert-share-action">
      <button
        type="button"
        className="cert-share-button"
        onClick={handleRefresh}
        disabled={refreshing}
        title="Re-render the original certificate design and refresh its QR PDF"
      >
        <FiRefreshCw
          className={refreshing ? "cert-spin" : ""}
        />
        {refreshing ? "Refreshing..." : "Refresh QR"}
      </button>
    </div>
  );
}
