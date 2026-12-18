import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { after, before, test } from "node:test";

const runId = `${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
const databaseName = `ems_website_editor_security_test_${runId}`;
const uri = process.env.EMS_WEBSITE_EDITOR_TEST_URI || `mongodb://127.0.0.1:27017/${databaseName}`;

const assertSafeUri = (value) => {
  const parsed = new URL(value);
  assert.ok(["127.0.0.1", "localhost", "::1"].includes(parsed.hostname.toLowerCase()), "Website Editor tests only allow local MongoDB.");
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  assert.match(name, /^ems_website_editor_security_test_[a-z0-9_]+$/i, "Website Editor tests require a dedicated test database.");
  assert.notEqual(process.env.NODE_ENV, "production", "Website Editor tests cannot run in production mode.");
  return name;
};

const database = assertSafeUri(uri);
process.env.MONGO_URI = uri;
process.env.NODE_ENV = "test";
process.env.JWT_ACCESS_SECRET = `website-editor-${runId}-${crypto.randomBytes(24).toString("hex")}`;
process.env.JWT_REFRESH_SECRET = `website-editor-refresh-${runId}-${crypto.randomBytes(24).toString("hex")}`;
delete process.env.EMS_DEV_INSTITUTE_ID;

const modules = [
  { name: "Header", admin: "/header", public: "/public/header", update: "/header" },
  { name: "Menu", admin: "/menu", public: "/public/menu", update: "/menu" },
  { name: "Banner", admin: "/banner", public: "/public/banner", update: "/banner/reorder" },
  { name: "Category Highlights", admin: "/category-highlights", public: "/category-highlights", update: "/category-highlights" },
  { name: "Course Categories", admin: "/course-categories", public: "/public/course-categories", update: "/course-categories" },
  { name: "Trending Courses", admin: "/trending-courses", public: "/public/trending-courses", update: "/trending-courses" },
  { name: "Study Resources", admin: "/study-resources", public: "/public/study-resources", update: "/study-resources" },
  { name: "Certificate Section", admin: "/certificate-section", public: "/public/certificate-section", update: "/certificate-section" },
  { name: "Partners", admin: "/partners", public: "/public/partners", update: "/partners" },
  { name: "Placement Stories", admin: "/placement-stories", public: "/public/placement-stories", update: "/placement-stories" },
  { name: "Our Team", admin: "/our-team", public: "/public/our-team", update: "/our-team" },
  { name: "Free Videos", admin: "/free-videos", public: "/public/free-videos", update: "/free-videos" },
  { name: "Careers", admin: "/careers", public: "/public/careers", update: "/careers" },
  { name: "Testimonials", admin: "/testimonials", public: "/public/testimonials", update: "/testimonials" },
  { name: "Contact Us", admin: "/contact", public: "/public/contact", update: "/contact" },
  { name: "Footer", admin: "/footer", public: "/public/footer", update: "/footer" },
];
const publicMarkerField = {
  Header: "announcementText",
  "Certificate Section": "title",
  Partners: "heading",
  "Placement Stories": "heading",
  "Our Team": "heading",
  "Free Videos": "heading",
  Careers: "heading",
  Testimonials: "heading",
  "Contact Us": "heading",
  Footer: "columnOneHeading",
};

let mongoose;
let server;
let baseUrl;
let Institute;
let User;
let Course;
let Category;
let Batch;
let WebsiteBannerImage;
let InstituteSettings;
let createAccessToken;
let a;
let b;
let staffToken;
const origin = (bundle) => `http://${bundle.institute.domain}`;

const request = async (bundle, route, options = {}) => {
  const resolvedOrigin = options.origin || origin(bundle);
  let resolvedHost = options.host;
  if (!resolvedHost && options.origin === undefined) {
    resolvedHost = bundle?.institute?.domain;
  } else if (!resolvedHost && options.origin) {
    try {
      resolvedHost = new URL(options.origin).host;
    } catch {
      resolvedHost = undefined;
    }
  }
  const headers = {
    ...(options.headers || {}),
    ...(resolvedHost ? { host: resolvedHost } : {}),
    origin: resolvedOrigin,
  };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  let payload;
  if (options.form) {
    const formResponse = new Response(options.form);
    const contentType = formResponse.headers.get("content-type");
    if (contentType) headers["content-type"] = contentType;
    payload = Buffer.from(await formResponse.arrayBuffer());
    headers["content-length"] = payload.byteLength;
  } else if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(options.body);
    headers["content-length"] = Buffer.byteLength(payload);
  }

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path: `/api/website-editor${route}`,
        method: options.method || "GET",
        headers,
      },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const buffer = Buffer.concat(chunks);
          const type = res.headers["content-type"] || "";
          const data = type.includes("application/json")
            ? JSON.parse(buffer.toString("utf8"))
            : buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
          resolve({
            response: {
              status: res.statusCode,
              headers: {
                get: (name) => {
                  const val = res.headers[String(name).toLowerCase()];
                  return Array.isArray(val) ? val.join("; ") : val || null;
                },
              },
            },
            status: res.statusCode,
            data,
          });
        });
      }
    );

    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
};

const makeInstitute = async (suffix) => {
  const institute = await Institute.create({
    name: `Website Security ${suffix} ${runId}`,
    slug: `website-security-${suffix}-${runId.replaceAll("_", "-")}`,
    contactEmail: `${suffix}-${runId}@test.invalid`,
    databaseName: `website-security-${suffix}-${runId}`,
    domain: `${suffix}-${runId.replaceAll("_", "-")}.test.invalid`,
    domainVerificationStatus: "verified",
    domainRoutingStatus: "verified",
    domainSslStatus: "active",
    domainVerifiedAt: new Date(),
    status: "active",
    provisioningStatus: "ready",
  });
  const admin = await User.create({
    name: `Website Admin ${suffix}`,
    email: `website-admin-${suffix}-${runId}@test.invalid`,
    password: "WebsiteAdminPassword!234",
    role: "admin",
    status: "active",
    instituteId: institute._id,
  });
  return { institute, admin, token: createAccessToken(admin) };
};

const settingsFrom = (result) => result.data?.data?.settings || result.data?.data || {};
const editableSettings = (settings) => {
  const { _id, instituteId, key, updatedBy, createdAt, updatedAt, __v, ...body } = settings;
  return body;
};

before(async () => {
  mongoose = (await import("mongoose")).default;
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
  Institute = (await import("../src/models/Institute.js")).default(mongoose.connection);
  [User, Course, Category, Batch, WebsiteBannerImage] = await Promise.all([
    "User", "Course", "Category", "Batch", "WebsiteBannerImage",
  ].map(async (name) => (await import(`../src/models/${name}.js`)).default));
  InstituteSettings = (await import("../src/models/InstituteSettings.js")).default;
  ({ createAccessToken } = await import("../src/utils/auth.js"));

  a = await makeInstitute("a");
  b = await makeInstitute("b");
  const staff = await User.create({
    name: "Website Non Admin",
    email: `website-staff-${runId}@test.invalid`,
    password: "WebsiteStaffPassword!234",
    role: "staff",
    status: "active",
    instituteId: a.institute._id,
  });
  staffToken = createAccessToken(staff);

  for (const bundle of [a, b]) {
    bundle.instituteSettings = await InstituteSettings.create({
      instituteId: bundle.institute._id,
      key: "default",
      instituteName: `Public ${bundle.institute.slug}`,
      email: `${bundle.institute.slug}@test.invalid`,
      phone: "1002003000",
    });
    bundle.category = await Category.create({
      categoryName: `Category ${bundle.institute.slug}`,
      status: "Active",
      instituteId: bundle.institute._id,
    });
    bundle.course = await Course.create({
      courseTitle: `Course ${bundle.institute.slug}`,
      courseType: "Online",
      courseCategory: bundle.category.categoryName,
      mrp: 200,
      price: 150,
      status: "Published",
      recommended: true,
      instituteId: bundle.institute._id,
    });
    bundle.batch = await Batch.create({
      course_id: bundle.course._id,
      batch_name: `Batch ${bundle.institute.slug}`,
      max_seats: 20,
      available_seats: 15,
      status: "Ongoing",
      instituteId: bundle.institute._id,
    });
  }

  const app = (await import("../src/app.js")).default;
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  if (mongoose?.connection?.readyState) await mongoose.disconnect();
  console.log(`Dedicated Website Editor test database retained for inspection: ${database}`);
});

test("Website Editor enforces institute isolation across all modules", { timeout: 120000 }, async (t) => {
  const records = new Map();

  await t.test("each module reads and updates only its own settings", async () => {
    for (const module of modules) {
      const row = {};
      for (const bundle of [a, b]) {
        const get = await request(bundle, module.admin, { token: bundle.token });
        assert.equal(get.status, 200, `${module.name} ${bundle.institute.slug} admin GET`);
        const settings = settingsFrom(get);
        row[String(bundle.institute._id)] = settings;
        const pub = await request(bundle, module.public);
        assert.equal(pub.status, 200, `${module.name} ${bundle.institute.slug} public GET`);
        const publicSettings = settingsFrom(pub);
        if (publicSettings?._id) {
          assert.equal(publicSettings._id, settings._id, `${module.name} public view resolves the current institute settings`);
        }

        const body = module.name === "Banner"
          ? { slideKeys: [], instituteId: String(bundle === a ? b.institute._id : a.institute._id) }
          : { ...editableSettings(settings), instituteId: String(bundle === a ? b.institute._id : a.institute._id) };
        if (publicMarkerField[module.name]) {
          body[publicMarkerField[module.name]] = `tenant-${bundle.institute.slug}`;
        }
        const update = await request(bundle, module.update, {
          method: "PUT",
          token: bundle.token,
          body,
          headers: { "x-institute-id": String(bundle === a ? b.institute._id : a.institute._id) },
        });
        assert.equal(update.status, 200, `${module.name} own update preserves response contract`);
        const afterUpdate = settingsFrom(update);
        assert.equal(String(afterUpdate.instituteId), String(bundle.institute._id), `${module.name} ignores spoofed tenant IDs`);
        if (publicMarkerField[module.name]) {
          const publicAfterUpdate = await request(bundle, module.public);
          const publicJson = JSON.stringify(publicAfterUpdate.data);
          const foreignMarker = `tenant-${(bundle === a ? b : a).institute.slug}`;
          if (!publicJson.includes('"settings":null')) {
            assert.ok(publicJson.includes(`tenant-${bundle.institute.slug}`), `${module.name} public response carries the active institute's marker`);
            assert.ok(!publicJson.includes(foreignMarker), `${module.name} public response excludes the other institute's marker`);
          }
        }
      }
      records.set(module.name, row);
    }

    for (const module of modules) {
      const ids = Object.keys(records.get(module.name)).map((id) => records.get(module.name)[id]._id).filter(Boolean);
      if (ids.length === 2) assert.notEqual(String(ids[0]), String(ids[1]), `${module.name} settings are separate per institute`);
    }
  });

  await t.test("admin APIs reject foreign-domain JWTs and non-admins", async () => {
    for (const module of modules) {
      const wrongInstitute = await request(b, module.update, { token: a.token, method: "PUT", body: {} });
      assert.equal(wrongInstitute.status, 401, `${module.name} rejects A JWT on B domain`);
      assert.equal(wrongInstitute.data?.code, "INSTITUTE_SESSION_MISMATCH");
      const nonAdmin = await request(a, module.update, { token: staffToken, method: "PUT", body: {} });
      assert.equal(nonAdmin.status, 403, `${module.name} rejects non-admin`);
      const noToken = await request(a, module.update, { method: "PUT", body: {} });
      assert.equal(noToken.status, 401, `${module.name} rejects missing token`);
      const invalidToken = await request(a, module.update, { method: "PUT", body: {}, token: "not-a-jwt" });
      assert.equal(invalidToken.status, 401, `${module.name} rejects invalid token`);
    }
    const expiredToken = createAccessToken(a.admin, "-1s");
    const expired = await request(a, "/header", { method: "PUT", body: {}, token: expiredToken });
    assert.equal(expired.status, 401);
    assert.equal(expired.data?.code, "ACCESS_TOKEN_EXPIRED");

    await User.updateOne({ _id: a.admin._id }, { $set: { status: "suspended" } });
    const suspendedUser = await request(a, "/header", { method: "PUT", body: {}, token: a.token });
    assert.equal(suspendedUser.status, 403);
    await User.updateOne({ _id: a.admin._id }, { $set: { status: "active" } });

    await Institute.updateOne({ _id: a.institute._id }, { $set: { status: "suspended" } });
    const suspendedInstitute = await request(a, "/header", { method: "PUT", body: {}, token: a.token });
    assert.equal(suspendedInstitute.status, 403);
    await Institute.updateOne({ _id: a.institute._id }, { $set: { status: "active" } });
  });

  await t.test("public and admin calls ignore query, body, URL and header tenant spoofing", async () => {
    for (const module of modules) {
      const publicSpoof = await request(a, `${module.public}?instituteId=${b.institute._id}`, {
        headers: { "x-institute-id": String(b.institute._id) },
      });
      assert.equal(publicSpoof.status, 200, `${module.name} public spoof request remains on A host`);
      const adminRead = await request(a, `${module.admin}?instituteId=${b.institute._id}`, {
        token: a.token,
        headers: { "x-institute-id": String(b.institute._id) },
      });
      assert.equal(adminRead.status, 200, `${module.name} admin query spoof remains on A host`);
      assert.equal(String(settingsFrom(adminRead).instituteId), String(a.institute._id));
    }
    const missingDomain = await request(a, "/public/header", { origin: "http://" });
    assert.equal(missingDomain.status, 400);
    const unknownDomain = await request(a, "/public/header", { origin: "http://unknown.test.invalid" });
    assert.equal(unknownDomain.status, 404);
  });

  await t.test("foreign Category and Course IDs are rejected", async () => {
    const categoryResult = await request(a, "/course-categories", {
      method: "PUT", token: a.token, body: { selectedCategoryIds: [String(b.category._id)] },
    });
    assert.equal(categoryResult.status, 400);
    const courseResult = await request(a, "/trending-courses", {
      method: "PUT", token: a.token, body: { selectedCourseIds: [String(b.course._id)] },
    });
    assert.equal(courseResult.status, 400);
    const ownCategory = await request(a, "/course-categories", {
      method: "PUT", token: a.token, body: { selectedCategoryIds: [String(a.category._id)] },
    });
    assert.equal(ownCategory.status, 200);
    const ownCourse = await request(a, "/trending-courses", {
      method: "PUT", token: a.token, body: { selectedCourseIds: [String(a.course._id)] },
    });
    assert.equal(ownCourse.status, 200);
    assert.equal((await request(b, "/trending-courses", {
      method: "PUT", token: b.token, body: { selectedCourseIds: [String(b.course._id)] },
    })).status, 200);
    const publicTrendingA = await request(a, "/public/trending-courses");
    const publicTrendingB = await request(b, "/public/trending-courses");
    assert.deepEqual(publicTrendingA.data.data.courses.map((course) => course._id), [String(a.course._id)]);
    assert.equal(publicTrendingA.data.data.courses[0].batchStatus, "Ongoing");
    assert.deepEqual(publicTrendingB.data.data.courses.map((course) => course._id), [String(b.course._id)]);
    const adminTrendingA = await request(a, "/trending-courses", { token: a.token });
    assert.deepEqual(adminTrendingA.data.data.courses.map((course) => course._id), [String(a.course._id)]);
    assert.equal(adminTrendingA.data.data.courses[0].batchStatus, "Ongoing");

    for (const route of ["/public/contact", "/public/footer"]) {
      const publicA = await request(a, route);
      const publicB = await request(b, route);
      assert.equal(publicA.data.data.contact?.instituteName || publicA.data.data.institute?.instituteName, `Public ${a.institute.slug}`);
      assert.equal(publicB.data.data.contact?.instituteName || publicB.data.data.institute?.instituteName, `Public ${b.institute.slug}`);
      assert.ok(!JSON.stringify(publicA.data).includes(`Public ${b.institute.slug}`));
    }
  });

  await t.test("shared image upload, retrieval, substitution and banner deletion are tenant-scoped", async () => {
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ioAAAAASUVORK5CYII=", "base64");
    const upload = async (bundle) => {
      const form = new FormData();
      form.append("image", new Blob([png], { type: "image/png" }), "tiny.png");
      const result = await request(bundle, "/banner/slides", { method: "POST", token: bundle.token, form });
      assert.equal(result.status, 200, `banner upload for ${bundle.institute.slug}`);
      return result.data.data.settings.slides[0];
    };
    const slideA = await upload(a);
    const slideB = await upload(b);
    assert.ok(slideA?.imageVersion && slideB?.imageVersion);

    assert.equal((await request(a, `/banner-image/${slideA.imageVersion}`)).status, 200);
    assert.equal((await request(b, `/banner-image/${slideB.imageVersion}`)).status, 200);
    assert.equal((await request(a, `/banner-image/${slideB.imageVersion}`)).status, 404);

    const foreignDelete = await request(a, `/banner/slides/${encodeURIComponent(slideB.key)}`, {
      method: "DELETE", token: a.token,
    });
    assert.equal(foreignDelete.status, 404);
    assert.equal((await request(b, `/banner-image/${slideB.imageVersion}`)).status, 200);

    const foreignImageRef = await request(a, "/certificate-section", {
      method: "PUT",
      token: a.token,
      body: {
        enabled: true,
        imageUrl: `/api/website-editor/banner-image/${slideB.imageVersion}`,
        imageVersion: slideB.imageVersion,
        title: "Certificate",
        highlightText: "Certificate",
        description: "Certificate details",
        listItems: [],
        buttonText: "View Certificate",
        buttonAction: "image",
        externalUrl: "",
      },
    });
    assert.equal(foreignImageRef.status, 400);

    const highlights = await request(a, "/category-highlights");
    const originalItems = highlights.data.data.settings.items;
    const foreignIcon = await request(a, "/category-highlights", {
      method: "PUT",
      token: a.token,
      body: {
        items: originalItems.map((item, index) => index === 0
          ? {
              ...item,
              iconUrl: `/api/website-editor/banner-image/${slideB.imageVersion}`,
              iconVersion: slideB.imageVersion,
            }
          : item),
      },
    });
    assert.equal(foreignIcon.status, 400);
    const unchangedHighlights = await request(a, "/category-highlights");
    assert.ok(!unchangedHighlights.data.data.settings.items.some((item) => item.iconVersion === slideB.imageVersion));
    assert.equal((await request(b, `/banner-image/${slideB.imageVersion}`)).status, 200);
  });
});

test("image-backed module uploads, references, replacements and removals stay institute-scoped", { timeout: 120000 }, async (t) => {
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j0ioAAAAASUVORK5CYII=", "base64");
  const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAH/AP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQMBAT8B/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABCf/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k=", "base64");
  const imageUrl = (version) => `/api/website-editor/banner-image/${version}`;
  const upload = async (bundle, route, type = "image/png") => {
    const form = new FormData();
    form.append("image", new Blob([type === "image/jpeg" ? jpeg : png], { type }), type === "image/jpeg" ? "image.jpg" : "image.png");
    const result = await request(bundle, route, { method: "POST", token: bundle.token, form });
    assert.ok([200, 201].includes(result.status), `${route} upload for ${bundle.institute.slug}`);
    return result.data.data;
  };

  const configs = [
    {
      name: "Category Highlights",
      uploadRoute: "/category-highlights/icons", settingsRoute: "/category-highlights", publicRoute: "/category-highlights", field: "items", urlField: "iconUrl", versionField: "iconVersion", type: "image/png",
      entry: (asset, tag) => ({ key: `highlight-${tag}`, title: `Highlight ${tag}`, description: `Description ${tag}`, iconUrl: asset.iconUrl, iconVersion: asset.iconVersion, isVisible: true }),
      body: (entry) => ({ items: entry ? [entry] : [] }),
    },
    {
      name: "Study Resources",
      uploadRoute: "/study-resources/images", settingsRoute: "/study-resources", publicRoute: "/public/study-resources", field: "items", urlField: "imageUrl", versionField: "imageVersion", type: "image/png",
      entry: (asset, tag) => ({ key: `resource-${tag}`, title: `Resource ${tag}`, description: `Description ${tag}`, buttonText: "Open", buttonUrl: "/", imageUrl: asset.imageUrl, imageVersion: asset.imageVersion }),
      body: (entry) => ({ items: entry ? [entry] : [] }),
    },
    {
      name: "Certificate Section",
      uploadRoute: "/certificate-section/image", settingsRoute: "/certificate-section", publicRoute: "/public/certificate-section", urlField: "imageUrl", versionField: "imageVersion", type: "image/png",
      entry: (asset, tag) => ({ enabled: true, imageUrl: asset.imageUrl, imageVersion: asset.imageVersion, title: `Certificate ${tag}`, highlightText: "Certificate", description: `Description ${tag}`, listItems: [], buttonText: "View Certificate", buttonAction: "image", externalUrl: "" }),
      body: (entry) => entry || ({ enabled: false, imageUrl: "", imageVersion: "", title: "", highlightText: "", description: "", listItems: [], buttonText: "", buttonAction: "image", externalUrl: "" }),
    },
    {
      name: "Partners",
      uploadRoute: "/partners/logos", settingsRoute: "/partners", publicRoute: "/public/partners", field: "logos", urlField: "imageUrl", versionField: "imageVersion", type: "image/jpeg",
      entry: (asset, tag) => ({ key: `partner-${tag}`, name: `Partner ${tag}`, imageUrl: asset.imageUrl, imageVersion: asset.imageVersion }),
      body: (entry, tag) => ({ enabled: true, heading: `Partners ${tag}`, highlightText: "Trusted", visibleCount: 1, autoSlide: false, logos: entry ? [entry] : [] }),
    },
    {
      name: "Placement Stories",
      uploadRoute: "/placement-stories/images", settingsRoute: "/placement-stories", publicRoute: "/public/placement-stories", field: "stories", urlField: "imageUrl", versionField: "imageVersion", type: "image/jpeg",
      entry: (asset, tag) => ({ key: `story-${tag}`, title: `Story ${tag}`, description: `Description ${tag}`, imageUrl: asset.imageUrl, imageVersion: asset.imageVersion }),
      body: (entry, tag) => ({ enabled: true, heading: `Placements ${tag}`, highlightText: "Success", stories: entry ? [entry] : [] }),
    },
    {
      name: "Our Team",
      uploadRoute: "/our-team/images", settingsRoute: "/our-team", publicRoute: "/public/our-team", field: "members", urlField: "imageUrl", versionField: "imageVersion", type: "image/jpeg",
      entry: (asset, tag) => ({ key: `member-${tag}`, name: `Member ${tag}`, designation: "Teacher", imageUrl: asset.imageUrl, imageVersion: asset.imageVersion }),
      body: (entry, tag) => ({ enabled: true, heading: `Team ${tag}`, highlightText: "Meet", description: "Our team", members: entry ? [entry] : [] }),
    },
    {
      name: "Testimonials",
      uploadRoute: "/testimonials/images", settingsRoute: "/testimonials", publicRoute: "/public/testimonials", field: "testimonials", urlField: "imageUrl", versionField: "imageVersion", type: "image/jpeg",
      entry: (asset, tag) => ({ key: `testimonial-${tag}`, name: `Student ${tag}`, designation: "Learner", rating: 5, review: `Review ${tag}`, imageUrl: asset.imageUrl, imageVersion: asset.imageVersion }),
      body: (entry, tag) => ({ enabled: true, sectionLabel: "Testimonials", heading: `Reviews ${tag}`, highlightText: "Students", description: "Student feedback", testimonials: entry ? [entry] : [] }),
    },
  ];

  for (const config of configs) {
    await t.test(config.name, async () => {
      const [assetA, assetB] = await Promise.all([
        upload(a, config.uploadRoute, config.type),
        upload(b, config.uploadRoute, config.type),
      ]);
      const versionA = assetA[config.versionField];
      const versionB = assetB[config.versionField];
      assert.ok(versionA && versionB);
      assert.equal((await request(a, `/banner-image/${versionA}`)).status, 200);
      assert.equal((await request(b, `/banner-image/${versionB}`)).status, 200);
      assert.equal((await request(a, `/banner-image/${versionB}`)).status, 404);
      assert.equal((await request(b, `/banner-image/${versionA}`)).status, 404);

      const itemA = config.entry(assetA, "A");
      const savedA = await request(a, config.settingsRoute, { method: "PUT", token: a.token, body: config.body(itemA, "A") });
      assert.equal(savedA.status, 200, `${config.name} own image reference saves`);
      const itemB = config.entry(assetB, "B");
      const savedB = await request(b, config.settingsRoute, { method: "PUT", token: b.token, body: config.body(itemB, "B") });
      assert.equal(savedB.status, 200, `${config.name} B image reference saves`);

      const ownPublic = await request(a, config.publicRoute);
      const foreignPublic = await request(b, config.publicRoute);
      assert.equal(ownPublic.status, 200);
      assert.equal(foreignPublic.status, 200);
      assert.ok(JSON.stringify(ownPublic.data).includes("A"), `${config.name} public A content is visible`);
      assert.ok(JSON.stringify(ownPublic.data).includes(assetA[config.urlField]), `${config.name} public A carries its image reference`);
      assert.ok(!JSON.stringify(ownPublic.data).includes(assetB[config.urlField]), `${config.name} public A excludes B's image reference`);
      assert.ok(JSON.stringify(foreignPublic.data).includes(assetB[config.urlField]), `${config.name} public B carries its image reference`);

      const replacement = await upload(a, config.uploadRoute, config.type);
      const replacementVersion = replacement[config.versionField];
      const replacementEntry = config.entry(replacement, "A-replaced");
      assert.equal((await request(a, config.settingsRoute, { method: "PUT", token: a.token, body: config.body(replacementEntry, "A-replaced") })).status, 200, `${config.name} own replacement succeeds`);
      if (config.name === "Category Highlights") {
        assert.equal((await request(a, `/banner-image/${versionA}`)).status, 404, "unreferenced old highlight image is cleaned up");
      }
      const beforeRejected = await request(a, config.settingsRoute, { token: a.token });
      const beforeB = await request(b, config.settingsRoute, { token: b.token });
      const foreignEntry = config.entry(assetB, "foreign");
      const rejected = await request(a, config.settingsRoute, { method: "PUT", token: a.token, body: config.body(foreignEntry, "foreign") });
      assert.equal(rejected.status, 400, `${config.name} foreign replacement rejected`);
      const afterRejected = await request(a, config.settingsRoute, { token: a.token });
      const afterB = await request(b, config.settingsRoute, { token: b.token });
      assert.deepEqual(settingsFrom(afterRejected), settingsFrom(beforeRejected), `${config.name} rejected request leaves A settings unchanged`);
      assert.deepEqual(settingsFrom(afterB), settingsFrom(beforeB), `${config.name} rejected request leaves B settings unchanged`);
      assert.equal((await request(b, `/banner-image/${versionB}`)).status, 200, `${config.name} rejection leaves B image unchanged`);
      assert.equal((await request(a, `/banner-image/${replacementVersion}`)).status, 200, `${config.name} replacement remains retrievable`);

      const removal = await request(a, config.settingsRoute, { method: "PUT", token: a.token, body: config.body(null, "A-removed") });
      assert.equal(removal.status, 200, `${config.name} image reference removal is supported`);
      assert.equal((await request(b, `/banner-image/${versionB}`)).status, 200);
      if (!["Category Highlights"].includes(config.name)) {
        assert.equal((await request(a, `/banner-image/${replacementVersion}`)).status, 200, `${config.name} has no automatic image cleanup on settings removal`);
      }
    });
  }

  await t.test("Banner upload, replacement, deletion, foreign deletion and cleanup", async () => {
    const bannerUpload = async (bundle, slideKey) => {
      const before = settingsFrom(await request(bundle, "/banner", { token: bundle.token }));
      const priorVersions = new Set((before.slides || []).map((slide) => slide.imageVersion));
      const form = new FormData();
      form.append("image", new Blob([png], { type: "image/png" }), "banner.png");
      if (slideKey) form.append("slideKey", slideKey);
      const result = await request(bundle, "/banner/slides", { method: "POST", token: bundle.token, form });
      assert.equal(result.status, 200);
      const slides = result.data.data.settings.slides;
      return slideKey
        ? slides.find((slide) => slide.key === slideKey)
        : slides.find((slide) => !priorVersions.has(slide.imageVersion));
    };
    const [slideA, slideB] = await Promise.all([bannerUpload(a), bannerUpload(b)]);
    assert.equal((await request(a, `/banner-image/${slideA.imageVersion}`)).status, 200);
    assert.equal((await request(b, `/banner-image/${slideB.imageVersion}`)).status, 200);
    assert.equal((await request(a, `/banner-image/${slideB.imageVersion}`)).status, 404);
    assert.equal((await request(b, `/banner-image/${slideA.imageVersion}`)).status, 404);
    const replacement = await bannerUpload(a, slideA.key);
    assert.notEqual(replacement.imageVersion, slideA.imageVersion);
    assert.equal((await request(a, `/banner-image/${slideA.imageVersion}`)).status, 404, "unreferenced replaced banner image is cleaned up");
    const secondSlideResult = await request(a, "/banner/slides", {
      method: "POST", token: a.token,
      form: (() => { const form = new FormData(); form.append("image", new Blob([png], { type: "image/png" }), "banner-two.png"); return form; })(),
    });
    assert.equal(secondSlideResult.status, 200);
    const secondSlide = secondSlideResult.data.data.settings.slides.find((slide) => slide.imageVersion !== replacement.imageVersion);
    const currentSlides = settingsFrom(await request(a, "/banner", { token: a.token })).slides;
    const slideKeys = currentSlides.map((slide) => slide.key).reverse();
    const reordered = await request(a, "/banner/reorder", { method: "PUT", token: a.token, body: { slideKeys } });
    assert.equal(reordered.status, 200, JSON.stringify({ slideKeys, response: reordered.data }));
    const invalidKeys = [...slideKeys];
    invalidKeys[0] = slideB.key;
    const invalidOrder = await request(a, "/banner/reorder", { method: "PUT", token: a.token, body: { slideKeys: invalidKeys } });
    assert.equal(invalidOrder.status, 400, "foreign slide keys cannot be reordered into A settings");
    const failedUpload = await request(a, "/banner/slides", { method: "POST", token: a.token });
    assert.equal(failedUpload.status, 400);
    assert.deepEqual(settingsFrom(await request(a, "/banner", { token: a.token })).slides.map((slide) => slide.key), slideKeys, "failed upload leaves A banner settings unchanged");
    const foreignDelete = await request(a, `/banner/slides/${encodeURIComponent(slideB.key)}`, { method: "DELETE", token: a.token });
    assert.equal(foreignDelete.status, 404);
    assert.equal((await request(b, `/banner-image/${slideB.imageVersion}`)).status, 200);
    const publicA = await request(a, "/public/banner");
    const publicB = await request(b, "/public/banner");
    assert.ok(JSON.stringify(publicA.data).includes(replacement.imageVersion));
    assert.ok(JSON.stringify(publicB.data).includes(slideB.imageVersion));
    assert.ok(!JSON.stringify(publicA.data).includes(slideB.imageVersion));
    assert.equal((await request(a, `/banner/slides/${encodeURIComponent(replacement.key)}`, { method: "DELETE", token: a.token })).status, 200);
    assert.equal((await request(a, `/banner-image/${replacement.imageVersion}`)).status, 404, "unreferenced deleted banner image is cleaned up");
    assert.equal((await request(a, `/banner/slides/${encodeURIComponent(secondSlide.key)}`, { method: "DELETE", token: a.token })).status, 200);
    assert.equal((await request(b, `/banner-image/${slideB.imageVersion}`)).status, 200);
  });

  await t.test("Category Highlights cleanup preserves images still referenced by Certificate Section", async () => {
    const asset = await upload(a, "/category-highlights/icons");
    const iconItem = { key: "shared-icon", title: "Shared", description: "Shared image", iconUrl: asset.iconUrl, iconVersion: asset.iconVersion };
    assert.equal((await request(a, "/category-highlights", { method: "PUT", token: a.token, body: { items: [iconItem] } })).status, 200);
    const sharedCertificate = {
      enabled: true, imageUrl: asset.iconUrl, imageVersion: asset.iconVersion,
      title: "Shared certificate", highlightText: "Certificate", description: "Certificate description",
      listItems: [], buttonText: "View Certificate", buttonAction: "image", externalUrl: "",
    };
    assert.equal((await request(a, "/certificate-section", { method: "PUT", token: a.token, body: sharedCertificate })).status, 200);
    assert.equal((await request(a, "/category-highlights", { method: "PUT", token: a.token, body: { items: [] } })).status, 200);
    assert.equal((await request(a, `/banner-image/${asset.iconVersion}`)).status, 200, "category cleanup preserves the cross-section reference");
    assert.equal((await request(a, "/certificate-section", { method: "PUT", token: a.token, body: { ...sharedCertificate, enabled: false, imageUrl: "", imageVersion: "" } })).status, 200);
    assert.equal((await request(a, `/banner-image/${asset.iconVersion}`)).status, 200, "certificate removal does not delete an image without module cleanup behavior");
  });
});
