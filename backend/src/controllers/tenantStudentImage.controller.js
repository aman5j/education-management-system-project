
import mongoose from "mongoose";

import tenantStudentImageService from "../services/tenantStudentImage.service.js";

const MANAGED_IMAGE_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

const IMAGE_FIELDS = Object.freeze({
  profileImage: "profileImage",
  signature: "signature",
});

const sendError = (res, status, code, message) =>
  res.status(status).json({
    success: false,
    code,
    message,
  });

const getTenantContext = (req) => {
  if (
    !req.tenantContext?.instituteId ||
    !req.tenantContext?.collectionPrefix
  ) {
    throw new Error("TENANT_CONTEXT_UNAVAILABLE");
  }

  return req.tenantContext;
};

const getStudentModel = (req) => {
  if (typeof req.getTenantModel !== "function") {
    throw new Error("TENANT_MODEL_ACCESSOR_UNAVAILABLE");
  }

  return req.getTenantModel("Student");
};

const isManagedImage = (value) =>
  typeof value === "string" &&
  MANAGED_IMAGE_PATTERN.test(value) &&
  value === value.split(/[\\/]/).pop();

const getStudent = async (req) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return { invalid: true };
  }

  const Student = getStudentModel(req);
  const student = await Student.findById(req.params.id);

  return { student };
};


const cleanupImage = async (
  service,
  context,
  imageType,
  fileName
) => {
  // Never delete legacy shared-upload files.
  if (!isManagedImage(fileName)) return;

  try {
    await service.deleteImage(
      context,
      imageType,
      fileName
    );
  } catch (error) {
    console.error(
      "Tenant Student image cleanup failed:",
      error.message
    );
  }
};


const getImageUrl = (studentId, imageType) =>
  `/api/tenant/students/${studentId}/${imageType === "profileImage" ? "profile-image" : "signature"}`;

export const createTenantStudentImageController = ({
  service = tenantStudentImageService,
} = {}) => {
  if (
    !service ||
    typeof service.saveImage !== "function" ||
    typeof service.readImage !== "function" ||
    typeof service.deleteImage !== "function"
  ) {
    throw new Error("TENANT_STUDENT_IMAGE_SERVICE_INVALID");
  }

  const uploadImage = (imageType) =>
    async (req, res, next) => {
      let savedImage = null;

      try {
        const field = IMAGE_FIELDS[imageType];

        if (!field) {
          return sendError(
            res,
            400,
            "TENANT_STUDENT_IMAGE_TYPE_INVALID",
            "Invalid Student image type."
          );
        }

        if (!req.file?.buffer) {
          return sendError(
            res,
            400,
            "TENANT_STUDENT_IMAGE_REQUIRED",
            "Please select an image."
          );
        }

        const result = await getStudent(req);

        if (result.invalid) {
          return sendError(
            res,
            400,
            "TENANT_STUDENT_ID_INVALID",
            "Invalid Student ID."
          );
        }

        if (!result.student) {
          return sendError(
            res,
            404,
            "TENANT_STUDENT_NOT_FOUND",
            "Student not found."
          );
        }

        const context = getTenantContext(req);
        const previousImage = result.student[field] || "";

        savedImage = await service.saveImage(
          context,
          imageType,
          req.file.buffer,
          req.file.mimetype
        );

        result.student[field] = savedImage.fileName;

        try {
          await result.student.save();
        } catch (databaseError) {
          result.student[field] = previousImage;

          await cleanupImage(
            service,
            context,
            imageType,
            savedImage.fileName
          );

          savedImage = null;
          throw databaseError;
        }

        // Delete only an older image managed by this service.
        await cleanupImage(
          service,
          context,
          imageType,
          previousImage
        );

        return res.status(200).json({
          success: true,
          message:
            imageType === "profileImage"
              ? "Student profile image uploaded successfully."
              : "Student signature uploaded successfully.",
          data: {
            studentId: result.student._id,
            [field]: savedImage.fileName,
            imageUrl: getImageUrl(result.student._id, imageType),
          },
        });
      } catch (error) {
        if (savedImage) {
          await cleanupImage(
            service,
            req.tenantContext,
            imageType,
            savedImage.fileName
          );
        }

        if (error.message === "TENANT_CONTEXT_UNAVAILABLE") {
          return sendError(
            res,
            503,
            error.message,
            "Institute context is unavailable."
          );
        }

        if (error.message === "TENANT_MODEL_ACCESSOR_UNAVAILABLE") {
          return sendError(
            res,
            503,
            error.message,
            "Institute data services are unavailable."
          );
        }

        return next(error);
      }
    };

  const getImage = (imageType) =>
    async (req, res, next) => {
      try {
        const field = IMAGE_FIELDS[imageType];

        if (!field) {
          return sendError(
            res,
            400,
            "TENANT_STUDENT_IMAGE_TYPE_INVALID",
            "Invalid Student image type."
          );
        }

        const result = await getStudent(req);

        if (result.invalid) {
          return sendError(
            res,
            400,
            "TENANT_STUDENT_ID_INVALID",
            "Invalid Student ID."
          );
        }

        if (!result.student) {
          return sendError(
            res,
            404,
            "TENANT_STUDENT_NOT_FOUND",
            "Student not found."
          );
        }

        const fileName = result.student[field];

        // Legacy files remain available through their existing
        // legacy URLs, not through this private endpoint.
        if (!isManagedImage(fileName)) {
          return sendError(
            res,
            404,
            "TENANT_STUDENT_IMAGE_NOT_FOUND",
            "Private Student image not found."
          );
        }

        const image = await service.readImage(
          getTenantContext(req),
          imageType,
          fileName
        );

        if (!image) {
          return sendError(
            res,
            404,
            "TENANT_STUDENT_IMAGE_NOT_FOUND",
            "Student image file not found."
          );
        }

        res.set({
          "Content-Type": image.mimeType,
          "Content-Length": String(image.size),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
        });

        return res.sendFile(image.path);
      } catch (error) {
        if (error.message === "TENANT_CONTEXT_UNAVAILABLE") {
          return sendError(
            res,
            503,
            error.message,
            "Institute context is unavailable."
          );
        }

        if (error.message === "TENANT_MODEL_ACCESSOR_UNAVAILABLE") {
          return sendError(
            res,
            503,
            error.message,
            "Institute data services are unavailable."
          );
        }

        return next(error);
      }
    };

  const deleteImage = (imageType) =>
    async (req, res, next) => {
      try {
        const field = IMAGE_FIELDS[imageType];

        if (!field) {
          return sendError(
            res,
            400,
            "TENANT_STUDENT_IMAGE_TYPE_INVALID",
            "Invalid Student image type."
          );
        }

        const result = await getStudent(req);

        if (result.invalid) {
          return sendError(
            res,
            400,
            "TENANT_STUDENT_ID_INVALID",
            "Invalid Student ID."
          );
        }

        if (!result.student) {
          return sendError(
            res,
            404,
            "TENANT_STUDENT_NOT_FOUND",
            "Student not found."
          );
        }

        const previousImage = result.student[field] || "";

        if (!previousImage) {
          return res.status(200).json({
            success: true,
            message: "Student has no image to remove.",
          });
        }

        // Protect old references that belong to legacy storage.
        if (!isManagedImage(previousImage)) {
          return sendError(
            res,
            409,
            "LEGACY_STUDENT_IMAGE_PROTECTED",
            "This is a legacy image. It has not been modified."
          );
        }

        const context = getTenantContext(req);

        // Clear the database reference first.
        result.student[field] = "";
        await result.student.save();

        await cleanupImage(
          service,
          context,
          imageType,
          previousImage
        );

        return res.status(200).json({
          success: true,
          message: "Student image removed successfully.",
          data: {
            studentId: result.student._id,
          },
        });
      } catch (error) {
        if (error.message === "TENANT_CONTEXT_UNAVAILABLE") {
          return sendError(
            res,
            503,
            error.message,
            "Institute context is unavailable."
          );
        }

        if (error.message === "TENANT_MODEL_ACCESSOR_UNAVAILABLE") {
          return sendError(
            res,
            503,
            error.message,
            "Institute data services are unavailable."
          );
        }

        return next(error);
      }
    };

  return Object.freeze({
    uploadProfileImage: uploadImage("profileImage"),
    getProfileImage: getImage("profileImage"),
    deleteProfileImage: deleteImage("profileImage"),

    uploadSignature: uploadImage("signature"),
    getSignature: getImage("signature"),
    deleteSignature: deleteImage("signature"),
  });
};

const controller = createTenantStudentImageController();

export const uploadTenantStudentProfileImage =
  controller.uploadProfileImage;

export const getTenantStudentProfileImage =
  controller.getProfileImage;

export const deleteTenantStudentProfileImage =
  controller.deleteProfileImage;

export const uploadTenantStudentSignature =
  controller.uploadSignature;

export const getTenantStudentSignature =
  controller.getSignature;

export const deleteTenantStudentSignature =
  controller.deleteSignature;
