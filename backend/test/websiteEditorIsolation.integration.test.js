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
let createAccessToken;
let a;
let b;
let staffToken;
const origin = (bundle) => `http://${bundle.institute.domain}`;

const request = async (bundle, route, options = {}) => {
  const headers = { ...(options.headers || {}), origin: options.origin || origin(bundle) };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  let body;
  if (options.form) body = options.form;
  else if (options.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const response = await fetch(`${baseUrl}/api/website-editor${route}`, {
    method: options.method || "GET",
    headers,
    body,
  });
  const type = response.headers.get("content-type") || "";
  const data = type.includes("application/json") ? await response.json() : await response.arrayBuffer();
  return { response, status: response.status, data };
};

const makeInstitute = async (suffix) => {
  const institute = await Institute.create({
    name: `Website Security ${suffix} ${runId}`,
    slug: `website-security-${suffix}-${runId.replaceAll("_", "-")}`,
    contactEmail: `${suffix}-${runId}@test.invalid`,
    databaseName: `website-security-${suffix}-${runId}`,
    domain: `${suffix}-${runId.replaceAll("_", "-")}.test.invalid`,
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
