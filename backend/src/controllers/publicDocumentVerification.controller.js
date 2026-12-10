import { verifyPublicDocumentToken } from "../services/documentVerification.service.js";

export const verifyDocumentPublic = async (req, res, next) => {
  try {
    const { token } = req.params;
    const result = await verifyPublicDocumentToken(token);

    return res.status(result.httpStatus).json({
      success: result.success,
      message: result.data?.message || "",
      data: result.data,
    });
  } catch (error) {
    return next(error);
  }
};
