import mongoose from "mongoose";

const uri = process.env.EMS_WEBSITE_EDITOR_AUDIT_URI;
const allowedPrefix = "ems_website_editor_audit_";
const settingsModels = [
  "WebsiteHeaderSettings",
  "WebsiteMenuSettings",
  "WebsiteBannerSettings",
  "WebsiteCategoryHighlightSettings",
  "WebsiteCourseCategorySettings",
  "WebsiteTrendingCourseSettings",
  "WebsiteStudyResourceSettings",
  "WebsiteCertificateSectionSettings",
  "WebsitePartnerSettings",
  "WebsitePlacementSettings",
  "WebsiteTeamSettings",
  "WebsiteFreeVideoSettings",
  "WebsiteCareerSettings",
  "WebsiteTestimonialSettings",
  "WebsiteContactSettings",
  "WebsiteFooterSettings",
];
const imageReferences = [
  ["WebsiteBannerSettings", "slides.imageVersion"],
  ["WebsiteCategoryHighlightSettings", "items.iconVersion"],
  ["WebsiteCertificateSectionSettings", "imageVersion"],
  ["WebsiteStudyResourceSettings", "items.imageVersion"],
  ["WebsitePartnerSettings", "logos.imageVersion"],
  ["WebsitePlacementSettings", "stories.imageVersion"],
  ["WebsiteTeamSettings", "members.imageVersion"],
  ["WebsiteTestimonialSettings", "testimonials.imageVersion"],
];

const refuse = (message) => {
  console.error(`BLOCKED: ${message}`);
  process.exitCode = 2;
};

const validateUri = (value) => {
  if (!value) throw new Error("Set EMS_WEBSITE_EDITOR_AUDIT_URI explicitly.");
  const parsed = new URL(value);
  const host = parsed.hostname.toLowerCase();
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
    throw new Error("Only a local MongoDB server is allowed.");
  }
  if (!databaseName.startsWith(allowedPrefix)) {
    throw new Error(`Database must start with: ${allowedPrefix}.`);
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("NODE_ENV=production is not allowed.");
  }
  return databaseName;
};

const pathValues = (document, dottedPath) => {
  const parts = dottedPath.split(".");
  let values = [document];
  for (const part of parts) {
    values = values.flatMap((value) => {
      const next = value?.[part];
      return Array.isArray(next) ? next : next == null ? [] : [next];
    });
  }
  return values.map(String).filter(Boolean);
};

const objectIdString = (value) =>
  value && typeof value.toHexString === "function"
    ? value.toHexString()
    : null;
const referenceKey = (instituteId, version) =>
  JSON.stringify([instituteId, version]);

try {
  const databaseName = validateUri(uri);
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  const actualName = mongoose.connection.name;
  if (actualName !== databaseName || !actualName.startsWith(allowedPrefix)) {
    throw new Error(`Connected database identity mismatch: ${actualName || "<empty>"}`);
  }
  console.log(`Database: ${actualName}`);
  console.log("Mode: read-only; no writes, migrations, or index changes are performed.");

  const modelNames = [...settingsModels, "WebsiteBannerImage"];
  const models = {};
  for (const name of modelNames) {
    const module = await import(`../src/models/${name}.js`);
    models[name] = module.default;
  }

  const institutes = await mongoose.connection.collection("institutes")
    .find({}, { projection: { _id: 1 } }).toArray();
  const validInstituteIds = new Set(institutes.map((item) => String(item._id)));
  const referenceSet = new Map();
  const referenceCounts = new Map();
  const unknownOwnershipReferences = [];

  for (const name of modelNames) {
    const model = models[name];
    const collection = mongoose.connection.collection(model.collection.name);
    const collectionExists = await mongoose.connection.db
      .listCollections({ name: collection.collectionName }, { nameOnly: true })
      .hasNext();
    const [total, withInstituteId, validInstituteIdType, nullInstituteId, missingInstituteId, invalidInstituteId, orphanInstituteId, indexes] = await Promise.all([
      collection.countDocuments({}),
      collection.countDocuments({ instituteId: { $exists: true, $ne: null } }),
      collection.countDocuments({ instituteId: { $type: "objectId" } }),
      collection.countDocuments({ instituteId: { $type: 10 } }),
      collection.countDocuments({ instituteId: { $exists: false } }),
      collection.aggregate([
        { $match: { instituteId: { $exists: true, $ne: null } } },
        { $match: { $expr: { $ne: [{ $type: "$instituteId" }, "objectId"] } } },
        { $count: "count" },
      ]).toArray().then((rows) => rows[0]?.count || 0),
      collection.find({ instituteId: { $type: "objectId" } }, { projection: { instituteId: 1 } }).toArray().then((docs) => {
        return docs.filter((doc) => !validInstituteIds.has(String(doc.instituteId))).length;
      }),
      collectionExists ? collection.listIndexes().toArray() : [],
    ]);
    const expectedIndexKeys = name === "WebsiteBannerImage"
      ? { version: 1 }
      : { instituteId: 1, key: 1 };
    const expectedUniqueIndexPresent = indexes.some((index) =>
      index.unique === true && JSON.stringify(index.key) === JSON.stringify(expectedIndexKeys)
    );
    const uniqueIndexes = indexes.filter((index) => index.unique === true);
    const uniqueIndexesDifferentFromExpected = uniqueIndexes.filter((index) =>
      index.name !== "_id_" && JSON.stringify(index.key) !== JSON.stringify(expectedIndexKeys)
    );
    const report = {
      collection: collection.collectionName,
      total,
      withInstituteId,
      validInstituteIdType,
      nullInstituteId,
      missingInstituteId,
      invalidInstituteId,
      instituteIdWithoutMatchingInstitute: orphanInstituteId,
      indexes,
      uniqueIndexes,
      expectedUniqueIndex: expectedIndexKeys,
      expectedUniqueIndexPresent,
      uniqueIndexesDifferentFromExpected,
    };
    if (settingsModels.includes(name)) {
      const duplicates = await collection.aggregate([
        { $group: { _id: { instituteId: "$instituteId", key: "$key" }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
      ]).toArray();
      report.duplicateInstituteKeyGroups = duplicates;
    }
    console.log(JSON.stringify(report));

    if (name === "WebsiteBannerImage") {
      const duplicateVersions = await collection.aggregate([
        { $group: { _id: "$version", count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
      ]).toArray();
      console.log(JSON.stringify({ collection: collection.collectionName, duplicateImageVersions: duplicateVersions }));
    }

    if (imageReferences.some(([settingsName]) => settingsName === name)) {
      const refs = new Set();
      const entry = imageReferences.find(([settingsName]) => settingsName === name);
      for (const document of await collection.find({}, { projection: { instituteId: 1, slides: 1, items: 1, imageVersion: 1, logos: 1, stories: 1, members: 1, testimonials: 1 } }).toArray()) {
        for (const version of pathValues(document, entry[1])) {
          const instituteId = objectIdString(document.instituteId);
          if (!instituteId) {
            unknownOwnershipReferences.push({
              settingsCollection: collection.collectionName,
              instituteId: document.instituteId == null ? null : String(document.instituteId),
              version,
            });
            continue;
          }
          refs.add(referenceKey(instituteId, version));
        }
      }
      referenceSet.set(name, refs);
      for (const ref of refs) referenceCounts.set(ref, (referenceCounts.get(ref) || 0) + 1);
    }
  }

  const imageDocs = await mongoose.connection.collection(models.WebsiteBannerImage.collection.name)
    .find({}, { projection: { instituteId: 1, version: 1 } }).toArray();
  const imageKeys = new Set(imageDocs.flatMap((doc) => {
    const instituteId = objectIdString(doc.instituteId);
    return instituteId ? [referenceKey(instituteId, String(doc.version))] : [];
  }));
  const unresolvedReferences = [...referenceCounts.keys()]
    .filter((key) => !imageKeys.has(key))
    .map((key) => {
      const [instituteId, version] = JSON.parse(key);
      return { instituteId, version };
    });
  const unreferencedImages = imageDocs
    .filter((doc) => {
      const instituteId = objectIdString(doc.instituteId);
      return !instituteId || !referenceCounts.has(referenceKey(instituteId, String(doc.version)));
    })
    .map(({ instituteId, version }) => ({
      instituteId: objectIdString(instituteId),
      version,
      ownership: objectIdString(instituteId) ? "KNOWN" : "UNKNOWN",
    }));
  const sharedImageReferences = [...referenceCounts].filter(([, count]) => count > 1);
  console.log(JSON.stringify({
    imageReferenceCountsBySettingsCollection: Object.fromEntries([...referenceSet].map(([name, refs]) => [name, refs.size])),
    sharedImageReferenceCount: sharedImageReferences.length,
    sharedImageReferences: sharedImageReferences.map(([key, referenceCount]) => {
      const [instituteId, version] = JSON.parse(key);
      return { instituteId, version, referenceCount };
    }),
    referencesWithNoMatchingSameInstituteImage: unresolvedReferences,
    referencesWithUnknownInstituteOwnership: unknownOwnershipReferences,
    unreferencedImagesDoNotImplySafeDeletion: unreferencedImages,
  }));
} catch (error) {
  refuse(error.message);
} finally {
  if (mongoose.connection.readyState) await mongoose.disconnect();
}
