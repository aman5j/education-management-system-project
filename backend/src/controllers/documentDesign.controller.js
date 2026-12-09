
import mongoose from "mongoose";
import DocumentDesign, {
  DOCUMENT_TYPES,
} from "../models/DocumentDesign.js";

const MAX_LAYOUT_BYTES = 8 * 1024 * 1024;

const fail = (res, status, message, errors) => {
  const response = { success: false, message };

  if (errors) response.errors = errors;

  return res.status(status).json(response);
};

const getInstituteId = (req, res) => {
  const instituteId = req.institute?.instituteId;

  if (!instituteId) {
    fail(res, 400, "Institute context is missing.");
    return null;
  }

  if (!mongoose.isValidObjectId(instituteId)) {
    fail(res, 400, "Institute context is invalid.");
    return null;
  }

  return instituteId;
};

const actorId = (req) =>
  req.user?._id || req.user?.id || null;

const validId = (id) => mongoose.isValidObjectId(id);

const serialize = (item, includeLayout = true) => {
  const result = {
    id: String(item._id),
    documentType: item.documentType,
    name: item.name,
    description: item.description || "",
    orientation: item.orientation,
    canvas: item.canvas,
    status: item.status,
    isDefault: Boolean(item.isDefault),
    version: item.version,
    hasLayout: Boolean(item.layout),
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };

  if (includeLayout) {
    result.layout = item.layout || {};
  }

  return result;
};

const validateLayout = (layout) => {
  if (
    !layout ||
    typeof layout !== "object" ||
    Array.isArray(layout)
  ) {
    return "Layout must be a valid object.";
  }

  try {
    const size = Buffer.byteLength(
      JSON.stringify(layout),
      "utf8"
    );

    if (size > MAX_LAYOUT_BYTES) {
      return "Layout cannot exceed 8 MB.";
    }
  } catch {
    return "Layout contains invalid data.";
  }

  return null;
};

const validatePayload = (body, creating = false) => {
  const errors = [];

  if (creating) {
    if (
      typeof body.documentType !== "string" ||
      !DOCUMENT_TYPES.includes(body.documentType)
    ) {
      errors.push("A valid document type is required.");
    }
  }

  if (creating || body.name !== undefined) {
    if (
      typeof body.name !== "string" ||
      body.name.trim().length < 2 ||
      body.name.trim().length > 100
    ) {
      errors.push("Name must contain 2 to 100 characters.");
    }
  }

  if (
    body.description !== undefined &&
    (
      typeof body.description !== "string" ||
      body.description.length > 500
    )
  ) {
    errors.push("Description cannot exceed 500 characters.");
  }

  if (
    body.orientation !== undefined &&
    !["landscape", "portrait"].includes(body.orientation)
  ) {
    errors.push("Orientation must be landscape or portrait.");
  }

  if (
    body.status !== undefined &&
    !["Draft", "Active"].includes(body.status)
  ) {
    errors.push("Status must be Draft or Active.");
  }

  if (body.canvas !== undefined) {
    const canvas = body.canvas;

    if (
      !canvas ||
      typeof canvas !== "object" ||
      Array.isArray(canvas) ||
      !Number.isFinite(Number(canvas.width)) ||
      !Number.isFinite(Number(canvas.height)) ||
      Number(canvas.width) < 100 ||
      Number(canvas.height) < 100 ||
      Number(canvas.width) > 5000 ||
      Number(canvas.height) > 5000
    ) {
      errors.push(
        "Canvas width and height must be between 100 and 5000."
      );
    }
  }

  if (body.layout !== undefined) {
    const layoutError = validateLayout(body.layout);

    if (layoutError) errors.push(layoutError);
  }

  return errors;
};

const handleDuplicateKey = (error, res) => {
  if (error?.code !== 11000) return false;

  fail(
    res,
    409,
    "A design with this name or default selection already exists."
  );

  return true;
};

// GET /api/document-designs
export const getDocumentDesigns = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const filter = { instituteId };

    if (req.query.documentType !== undefined) {
      if (!DOCUMENT_TYPES.includes(req.query.documentType)) {
        return fail(res, 400, "Invalid document type.");
      }

      filter.documentType = req.query.documentType;
    }

    if (req.query.status !== undefined) {
      if (!["Draft", "Active"].includes(req.query.status)) {
        return fail(res, 400, "Invalid design status.");
      }

      filter.status = req.query.status;
    }

    const designs = await DocumentDesign.find(filter)
    .select({
        layout: 1,
        documentType: 1,
        name: 1,
        description: 1,
        orientation: 1,
        canvas: 1,
        status: 1,
        isDefault: 1,
        version: 1,
        createdAt: 1,
        updatedAt: 1,
    })
    .sort({ isDefault: -1, updatedAt: -1 })
    .lean();

    return res.status(200).json({
    success: true,
    data: designs.map((item) => ({
        ...serialize(item, false),
        hasLayout: Boolean(item.layout),
    })),
    });
  } catch (error) {
    next(error);
  }
};

// GET /api/document-designs/:id
export const getDocumentDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid document design ID.");
    }

    const design = await DocumentDesign.findOne({
      _id: req.params.id,
      instituteId,
    }).lean();

    if (!design) {
      return fail(res, 404, "Document design not found.");
    }

    return res.status(200).json({
      success: true,
      data: serialize(design),
    });
  } catch (error) {
    next(error);
  }
};

// POST /api/document-designs
export const createDocumentDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    const body = req.body || {};
    const errors = validatePayload(body, true);

    if (errors.length) {
      return fail(
        res,
        400,
        "Please correct the document design details.",
        errors
      );
    }

    const orientation = body.orientation || "portrait";

    const canvas = body.canvas || (
      orientation === "landscape"
        ? { width: 1123, height: 794 }
        : { width: 794, height: 1123 }
    );

    const design = await DocumentDesign.create({
      instituteId,
      documentType: body.documentType,
      name: body.name.trim(),
      description: body.description?.trim() || "",
      orientation,
      canvas: {
        width: Number(canvas.width),
        height: Number(canvas.height),
      },
      layout: body.layout || {
        fabric: { objects: [] },
        backgroundColor: "#ffffff",
      },
      status: body.status || "Draft",
      isDefault: false,
      version: 1,
      createdBy: actorId(req),
      updatedBy: actorId(req),
    });

    return res.status(201).json({
      success: true,
      message: "Document design created successfully.",
      data: serialize(design),
    });
  } catch (error) {
    if (handleDuplicateKey(error, res)) return;
    next(error);
  }
};

// PUT /api/document-designs/:id
export const updateDocumentDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid document design ID.");
    }

    const body = req.body || {};
    const errors = validatePayload(body);

    if (errors.length) {
      return fail(
        res,
        400,
        "Please correct the document design details.",
        errors
      );
    }

    const design = await DocumentDesign.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!design) {
      return fail(res, 404, "Document design not found.");
    }

    const allowedFields = [
      "name",
      "description",
      "orientation",
      "canvas",
      "layout",
      "status",
    ];

    for (const field of allowedFields) {
      if (body[field] === undefined) continue;

      if (field === "name" || field === "description") {
        design[field] = body[field].trim();
      } else if (field === "canvas") {
        design.canvas = {
          width: Number(body.canvas.width),
          height: Number(body.canvas.height),
        };
      } else {
        design[field] = body[field];
      }
    }

    if (design.isDefault && design.status !== "Active") {
      return fail(
        res,
        400,
        "The default design must remain Active. Select another default first."
      );
    }

    design.updatedBy = actorId(req);
    design.version += 1;

    await design.save();

    return res.status(200).json({
      success: true,
      message: "Document design updated successfully.",
      data: serialize(design),
    });
  } catch (error) {
    if (handleDuplicateKey(error, res)) return;
    next(error);
  }
};

// POST /api/document-designs/:id/duplicate
export const duplicateDocumentDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid document design ID.");
    }

    const source = await DocumentDesign.findOne({
      _id: req.params.id,
      instituteId,
    }).lean();

    if (!source) {
      return fail(res, 404, "Document design not found.");
    }

    const baseName = `${source.name} Copy`;
    let name = baseName;
    let suffix = 2;

    while (
      await DocumentDesign.exists({
        instituteId,
        documentType: source.documentType,
        name,
      })
    ) {
      name = `${baseName} ${suffix}`;
      suffix += 1;
    }

    const copy = await DocumentDesign.create({
      instituteId,
      documentType: source.documentType,
      name,
      description: source.description || "",
      orientation: source.orientation,
      canvas: source.canvas,
      layout: source.layout || {},
      status: "Draft",
      isDefault: false,
      version: 1,
      createdBy: actorId(req),
      updatedBy: actorId(req),
    });

    return res.status(201).json({
      success: true,
      message: "Document design duplicated successfully.",
      data: serialize(copy),
    });
  } catch (error) {
    if (handleDuplicateKey(error, res)) return;
    next(error);
  }
};

// PATCH /api/document-designs/:id/status
export const updateDocumentDesignStatus = async (
  req,
  res,
  next
) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid document design ID.");
    }

    const { status } = req.body || {};

    if (!["Draft", "Active"].includes(status)) {
      return fail(res, 400, "Status must be Draft or Active.");
    }

    const design = await DocumentDesign.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!design) {
      return fail(res, 404, "Document design not found.");
    }

    if (design.isDefault && status === "Draft") {
      return fail(
        res,
        400,
        "Select another default design before moving this design to Draft."
      );
    }

    design.status = status;
    design.updatedBy = actorId(req);
    design.version += 1;

    await design.save();

    return res.status(200).json({
      success: true,
      message: `Document design moved to ${status}.`,
      data: serialize(design),
    });
  } catch (error) {
    if (handleDuplicateKey(error, res)) return;
    next(error);
  }
};

// PATCH /api/document-designs/:id/default
export const setDefaultDocumentDesign = async (
  req,
  res,
  next
) => {
  let session;

  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid document design ID.");
    }

    const design = await DocumentDesign.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!design) {
      return fail(res, 404, "Document design not found.");
    }

    if (design.status !== "Active") {
      return fail(
        res,
        400,
        "Only Active designs can be set as default."
      );
    }

    session = await mongoose.startSession();

    await session.withTransaction(async () => {
      await DocumentDesign.updateMany(
        {
          instituteId,
          documentType: design.documentType,
          isDefault: true,
        },
        {
          $set: { isDefault: false },
        },
        { session }
      );

      await DocumentDesign.updateOne(
        {
          _id: design._id,
          instituteId,
          status: "Active",
        },
        {
          $set: {
            isDefault: true,
            updatedBy: actorId(req),
          },
          $inc: { version: 1 },
        },
        { session }
      );
    });

    const updated = await DocumentDesign.findOne({
      _id: req.params.id,
      instituteId,
    }).lean();

    return res.status(200).json({
      success: true,
      message: "Default document design updated.",
      data: serialize(updated),
    });
  } catch (error) {
    if (handleDuplicateKey(error, res)) return;

    next(error);
  } finally {
    if (session) {
      await session.endSession().catch(() => {});
    }
  }
};

// DELETE /api/document-designs/:id
export const deleteDocumentDesign = async (req, res, next) => {
  try {
    const instituteId = getInstituteId(req, res);
    if (!instituteId) return;

    if (!validId(req.params.id)) {
      return fail(res, 400, "Invalid document design ID.");
    }

    const design = await DocumentDesign.findOne({
      _id: req.params.id,
      instituteId,
    });

    if (!design) {
      return fail(res, 404, "Document design not found.");
    }

    if (design.isDefault) {
      return fail(
        res,
        400,
        "Select another default design before deleting this design."
      );
    }

    await DocumentDesign.deleteOne({
      _id: design._id,
      instituteId,
    });

    return res.status(200).json({
      success: true,
      message: "Document design deleted successfully.",
    });
  } catch (error) {
    next(error);
  }
};
