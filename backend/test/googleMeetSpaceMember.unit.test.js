import assert from "node:assert/strict";
import { test } from "node:test";
import util from "node:util";

import {
  GOOGLE_MEET_ALLOWED_MEMBER_ROLES,
  GOOGLE_MEET_API_BASE,
  GOOGLE_MEET_SPACES_ENDPOINT,
  GoogleMeetClientError,
  createMeetSpace,
  createMeetSpaceMember,
  deleteMeetSpaceMember,
  listMeetSpaceMembers,
} from "../src/services/liveClass/googleMeetClient.service.js";
import googleMeetProviderAdapter from "../src/services/liveClass/googleMeetProvider.adapter.js";

const SECRET_TOKEN = "ya29.super-secret-access-token-do-not-leak";

const assertNoTokenLeak = (error) => {
  const serialized = `${error.message} ${error.code} ${JSON.stringify(error)} ${util.inspect(error)}`;
  assert.ok(
    !serialized.includes(SECRET_TOKEN),
    "Error must never expose accessToken"
  );
  assert.ok(
    !serialized.includes("Bearer "),
    "Error must never expose Authorization header"
  );
};

test("1. createMeetSpaceMember succeeds with normalized email, COHOST role, exact endpoint/method/body", async () => {
  let capturedUrl = "";
  let capturedOpts = null;

  const result = await createMeetSpaceMember(
    {
      accessToken: `  ${SECRET_TOKEN}  `,
      spaceName: "spaces/spaceAbc_123",
      email: "  Teacher.One@School.EDU  ",
    },
    {
      fetchImpl: async (url, opts) => {
        capturedUrl = url;
        capturedOpts = opts;
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              name: "spaces/spaceAbc_123/members/member_001",
              email: "Teacher.One@School.EDU",
              role: "COHOST",
              user: "users/100200300",
            });
          },
        };
      },
    }
  );

  assert.deepEqual(GOOGLE_MEET_ALLOWED_MEMBER_ROLES, ["COHOST"]);
  assert.equal(
    capturedUrl,
    `${GOOGLE_MEET_API_BASE}/spaces/spaceAbc_123/members`
  );
  assert.equal(capturedOpts.method, "POST");
  assert.equal(capturedOpts.headers.Authorization, `Bearer ${SECRET_TOKEN}`);
  assert.equal(capturedOpts.headers["Content-Type"], "application/json");
  assert.deepEqual(JSON.parse(capturedOpts.body), {
    email: "teacher.one@school.edu",
    role: "COHOST",
  });
  assert.ok(capturedOpts.signal instanceof AbortSignal);

  assert.deepEqual(result, {
    memberName: "spaces/spaceAbc_123/members/member_001",
    spaceName: "spaces/spaceAbc_123",
    email: "teacher.one@school.edu",
    role: "COHOST",
    user: "users/100200300",
  });
});

test("2. listMeetSpaceMembers handles populated, empty, and paginated responses with exact GET path", async () => {
  let capturedUrl = "";
  let capturedMethod = "";

  const populated = await listMeetSpaceMembers(
    {
      accessToken: SECRET_TOKEN,
      spaceName: "spaces/spaceList_1",
    },
    {
      fetchImpl: async (url, opts) => {
        capturedUrl = url;
        capturedMethod = opts.method;
        assert.equal(opts.headers.Authorization, `Bearer ${SECRET_TOKEN}`);
        assert.equal(opts.body, undefined);
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              members: [
                {
                  name: "spaces/spaceList_1/members/m1",
                  email: "CoHost1@School.Edu",
                  role: "COHOST",
                  user: "users/1",
                },
                {
                  name: "spaces/spaceList_1/members/m2",
                  email: "other@school.edu",
                  role: "ROLE_UNSPECIFIED",
                },
              ],
              nextPageToken: "next-token-2",
            });
          },
        };
      },
    }
  );

  assert.equal(
    capturedUrl,
    "https://meet.googleapis.com/v2/spaces/spaceList_1/members"
  );
  assert.equal(capturedMethod, "GET");
  assert.deepEqual(populated, {
    spaceName: "spaces/spaceList_1",
    members: [
      {
        memberName: "spaces/spaceList_1/members/m1",
        email: "cohost1@school.edu",
        role: "COHOST",
        user: "users/1",
      },
      {
        memberName: "spaces/spaceList_1/members/m2",
        email: "other@school.edu",
        role: "ROLE_UNSPECIFIED",
        user: "",
      },
    ],
    nextPageToken: "next-token-2",
  });

  // Empty `{}` response from Google Meet API + pagination params
  let pagedUrl = "";
  const empty = await listMeetSpaceMembers(
    {
      accessToken: SECRET_TOKEN,
      spaceName: "spaces/spaceList_1",
      pageSize: 25,
      pageToken: "cursor_abc",
    },
    {
      fetchImpl: async (url) => {
        pagedUrl = url;
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({});
          },
        };
      },
    }
  );

  assert.equal(
    pagedUrl,
    "https://meet.googleapis.com/v2/spaces/spaceList_1/members?pageSize=25&pageToken=cursor_abc"
  );
  assert.deepEqual(empty, {
    spaceName: "spaces/spaceList_1",
    members: [],
    nextPageToken: "",
  });
});

test("3. deleteMeetSpaceMember sends DELETE to exact member path and handles empty or JSON responses", async () => {
  let capturedUrl = "";
  let capturedMethod = "";

  const deletedEmpty = await deleteMeetSpaceMember(
    {
      accessToken: SECRET_TOKEN,
      memberName: "spaces/spaceDel_1/members/mem_99",
    },
    {
      fetchImpl: async (url, opts) => {
        capturedUrl = url;
        capturedMethod = opts.method;
        assert.equal(opts.headers.Authorization, `Bearer ${SECRET_TOKEN}`);
        assert.equal(opts.body, undefined);
        return {
          ok: true,
          status: 204,
          async text() {
            return "";
          },
        };
      },
    }
  );

  assert.equal(
    capturedUrl,
    "https://meet.googleapis.com/v2/spaces/spaceDel_1/members/mem_99"
  );
  assert.equal(capturedMethod, "DELETE");
  assert.deepEqual(deletedEmpty, {
    deleted: true,
    memberName: "spaces/spaceDel_1/members/mem_99",
  });

  const deletedJson = await deleteMeetSpaceMember(
    {
      accessToken: SECRET_TOKEN,
      memberName: "spaces/spaceDel_1/members/mem.100",
    },
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({});
        },
      }),
    }
  );
  assert.deepEqual(deletedJson, {
    deleted: true,
    memberName: "spaces/spaceDel_1/members/mem.100",
  });
});

test("4. Input validation rejects missing token, invalid email, spaceName, memberName, and non-COHOST role without calling fetch", async () => {
  let fetchCalls = 0;
  const neverCalledFetch = async () => {
    fetchCalls += 1;
    throw new Error("fetch should not be called on invalid input");
  };

  // Missing access token across all 3 operations
  for (const fn of [
    () =>
      createMeetSpaceMember(
        { accessToken: "   ", spaceName: "spaces/s1", email: "a@b.com" },
        { fetchImpl: neverCalledFetch }
      ),
    () =>
      listMeetSpaceMembers(
        { accessToken: "", spaceName: "spaces/s1" },
        { fetchImpl: neverCalledFetch }
      ),
    () =>
      deleteMeetSpaceMember(
        { accessToken: null, memberName: "spaces/s1/members/m1" },
        { fetchImpl: neverCalledFetch }
      ),
  ]) {
    await assert.rejects(fn, (err) => {
      assert.ok(err instanceof GoogleMeetClientError);
      assert.equal(err.statusCode, 401);
      assert.equal(err.code, "GOOGLE_MEET_AUTH_MISSING");
      assert.equal(err.outcomeCertainty, "definite_failure");
      return true;
    });
  }

  // Invalid emails
  for (const badEmail of [
    "",
    "   ",
    null,
    "not-an-email",
    "missing-domain@",
    "@missing-local.com",
    "two@@example.com",
    "bad..dots@example.com",
    ".leading@example.com",
    "user@.leading.com",
    "user@trailing.com.",
    "space in@example.com",
    `${"a".repeat(250)}@b.co`,
  ]) {
    await assert.rejects(
      createMeetSpaceMember(
        { accessToken: SECRET_TOKEN, spaceName: "spaces/s1", email: badEmail },
        { fetchImpl: neverCalledFetch }
      ),
      (err) => {
        assert.equal(err.statusCode, 400);
        assert.equal(err.code, "INVALID_GOOGLE_MEET_MEMBER_EMAIL");
        assert.equal(err.outcomeCertainty, "definite_failure");
        assertNoTokenLeak(err);
        return true;
      }
    );
  }

  // Invalid spaceNames
  for (const badSpace of [
    "",
    "spaceOnly",
    "spaces/",
    "spaces/abc/extra",
    "spaces/../other",
    "spaces/bad space",
    "spaces/abc?x=1",
  ]) {
    await assert.rejects(
      createMeetSpaceMember(
        { accessToken: SECRET_TOKEN, spaceName: badSpace, email: "t@edu.org" },
        { fetchImpl: neverCalledFetch }
      ),
      (err) =>
        err.statusCode === 400 &&
        err.code === "INVALID_GOOGLE_MEET_SPACE_NAME" &&
        err.outcomeCertainty === "definite_failure"
    );
    await assert.rejects(
      listMeetSpaceMembers(
        { accessToken: SECRET_TOKEN, spaceName: badSpace },
        { fetchImpl: neverCalledFetch }
      ),
      (err) =>
        err.statusCode === 400 &&
        err.code === "INVALID_GOOGLE_MEET_SPACE_NAME" &&
        err.outcomeCertainty === "definite_failure"
    );
  }

  // Invalid memberNames
  for (const badMember of [
    "",
    "spaces/s1",
    "spaces/s1/members/",
    "spaces/s1/members/..",
    "spaces/s1/members/.",
    "spaces/s1/members/a/b",
    "spaces/s1/other/m1",
    "members/m1",
    "spaces/s1/members/bad?x=1",
  ]) {
    await assert.rejects(
      deleteMeetSpaceMember(
        { accessToken: SECRET_TOKEN, memberName: badMember },
        { fetchImpl: neverCalledFetch }
      ),
      (err) =>
        err.statusCode === 400 &&
        err.code === "INVALID_GOOGLE_MEET_MEMBER_NAME" &&
        err.outcomeCertainty === "definite_failure"
    );
  }

  // Non-COHOST roles rejected
  for (const badRole of ["HOST", "VIEWER", "ROLE_UNSPECIFIED", "", null]) {
    await assert.rejects(
      createMeetSpaceMember(
        {
          accessToken: SECRET_TOKEN,
          spaceName: "spaces/s1",
          email: "t@edu.org",
          role: badRole,
        },
        { fetchImpl: neverCalledFetch }
      ),
      (err) =>
        err.statusCode === 400 &&
        err.code === "INVALID_GOOGLE_MEET_MEMBER_ROLE" &&
        err.outcomeCertainty === "definite_failure"
    );
  }

  assert.equal(fetchCalls, 0);
});

test("5. HTTP error normalization (400, 401, 403, 404, 409, 429, 5xx) without token leakage", async () => {
  const cases = [
    {
      status: 400,
      body: { error: { status: "INVALID_ARGUMENT" } },
      expectedStatus: 400,
      expectedCode: "GOOGLE_MEET_INVALID_REQUEST",
      expectedCertainty: "definite_failure",
    },
    {
      status: 401,
      body: { error: { message: "Invalid Credentials" } },
      expectedStatus: 401,
      expectedCode: "GOOGLE_MEET_RECONNECT_REQUIRED",
      expectedCertainty: "definite_failure",
    },
    {
      status: 403,
      body: { error: { status: "PERMISSION_DENIED" } },
      expectedStatus: 403,
      expectedCode: "GOOGLE_MEET_FORBIDDEN",
      expectedCertainty: "definite_failure",
    },
    {
      status: 403,
      body: {
        error: { details: [{ reason: "RATE_LIMIT_EXCEEDED" }] },
      },
      expectedStatus: 429,
      expectedCode: "GOOGLE_MEET_QUOTA_EXCEEDED",
      expectedCertainty: "definite_failure",
    },
    {
      status: 404,
      body: { error: { status: "NOT_FOUND" } },
      expectedStatus: 404,
      expectedCode: "GOOGLE_MEET_NOT_FOUND",
      expectedCertainty: "definite_failure",
    },
    {
      status: 409,
      body: { error: { status: "ALREADY_EXISTS" } },
      expectedStatus: 409,
      expectedCode: "GOOGLE_MEET_MEMBER_CONFLICT",
      expectedCertainty: "definite_failure",
    },
    {
      status: 429,
      body: { error: { status: "RESOURCE_EXHAUSTED" } },
      expectedStatus: 429,
      expectedCode: "GOOGLE_MEET_QUOTA_EXCEEDED",
      expectedCertainty: "definite_failure",
    },
    {
      status: 500,
      body: { error: { message: "Internal error" } },
      expectedStatus: 502,
      expectedCode: "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN",
      expectedCertainty: "uncertain",
    },
    {
      status: 503,
      body: { error: { message: "Unavailable" } },
      expectedStatus: 502,
      expectedCode: "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN",
      expectedCertainty: "uncertain",
    },
  ];

  for (const item of cases) {
    const mockFetch = async () => ({
      ok: false,
      status: item.status,
      async text() {
        return JSON.stringify(item.body);
      },
    });

    for (const runOp of [
      () =>
        createMeetSpaceMember(
          {
            accessToken: SECRET_TOKEN,
            spaceName: "spaces/s1",
            email: "teacher@edu.org",
          },
          { fetchImpl: mockFetch }
        ),
      () =>
        listMeetSpaceMembers(
          { accessToken: SECRET_TOKEN, spaceName: "spaces/s1" },
          { fetchImpl: mockFetch }
        ),
      () =>
        deleteMeetSpaceMember(
          { accessToken: SECRET_TOKEN, memberName: "spaces/s1/members/m1" },
          { fetchImpl: mockFetch }
        ),
    ]) {
      await assert.rejects(runOp, (err) => {
        assert.ok(err instanceof GoogleMeetClientError);
        assert.equal(err.statusCode, item.expectedStatus);
        assert.equal(err.code, item.expectedCode);
        assert.equal(err.outcomeCertainty, item.expectedCertainty);
        assertNoTokenLeak(err);
        return true;
      });
    }
  }
});

test("6. Timeout and network errors return uncertain outcome, never blindly retry, and never leak tokens", async () => {
  let timeoutCalls = 0;
  await assert.rejects(
    createMeetSpaceMember(
      {
        accessToken: SECRET_TOKEN,
        spaceName: "spaces/s1",
        email: "teacher@edu.org",
      },
      {
        timeoutMs: 20,
        fetchImpl: (_url, opts) => {
          timeoutCalls += 1;
          return new Promise((_, reject) => {
            opts.signal.addEventListener("abort", () => {
              const err = new Error(`Aborted request with Bearer ${SECRET_TOKEN}`);
              err.name = "AbortError";
              reject(err);
            });
          });
        },
      }
    ),
    (err) => {
      assert.equal(err.statusCode, 504);
      assert.equal(err.code, "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN");
      assert.equal(err.outcomeCertainty, "uncertain");
      assertNoTokenLeak(err);
      return true;
    }
  );
  assert.equal(timeoutCalls, 1);

  let networkCalls = 0;
  await assert.rejects(
    deleteMeetSpaceMember(
      {
        accessToken: SECRET_TOKEN,
        memberName: "spaces/s1/members/m1",
      },
      {
        fetchImpl: async () => {
          networkCalls += 1;
          throw new Error(`ECONNRESET Authorization: Bearer ${SECRET_TOKEN}`);
        },
      }
    ),
    (err) => {
      assert.equal(err.statusCode, 502);
      assert.equal(err.code, "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN");
      assert.equal(err.outcomeCertainty, "uncertain");
      assertNoTokenLeak(err);
      return true;
    }
  );
  assert.equal(networkCalls, 1);
});

test("7. Malformed JSON and unverified member role/name responses are rejected as uncertain", async () => {
  await assert.rejects(
    createMeetSpaceMember(
      {
        accessToken: SECRET_TOKEN,
        spaceName: "spaces/s1",
        email: "teacher@edu.org",
      },
      {
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          async text() {
            return "<html>not-json</html>";
          },
        }),
      }
    ),
    (err) => {
      assert.equal(err.statusCode, 502);
      assert.equal(err.code, "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN");
      assert.equal(err.outcomeCertainty, "uncertain");
      assertNoTokenLeak(err);
      return true;
    }
  );

  // Create response that does NOT verify role === COHOST must not be treated as success
  await assert.rejects(
    createMeetSpaceMember(
      {
        accessToken: SECRET_TOKEN,
        spaceName: "spaces/s1",
        email: "teacher@edu.org",
      },
      {
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              name: "spaces/s1/members/m1",
              email: "teacher@edu.org",
              role: "ROLE_UNSPECIFIED",
            });
          },
        }),
      }
    ),
    (err) => {
      assert.equal(err.statusCode, 502);
      assert.equal(err.code, "GOOGLE_MEET_MEMBER_ROLE_UNVERIFIED");
      assert.equal(err.outcomeCertainty, "uncertain");
      return true;
    }
  );

  // Create response with mismatched or missing member name
  await assert.rejects(
    createMeetSpaceMember(
      {
        accessToken: SECRET_TOKEN,
        spaceName: "spaces/s1",
        email: "teacher@edu.org",
      },
      {
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              name: "spaces/otherSpace/members/m1",
              email: "teacher@edu.org",
              role: "COHOST",
            });
          },
        }),
      }
    ),
    (err) => {
      assert.equal(err.statusCode, 502);
      assert.equal(err.code, "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN");
      assert.equal(err.outcomeCertainty, "uncertain");
      return true;
    }
  );

  // List response with non-array members
  await assert.rejects(
    listMeetSpaceMembers(
      { accessToken: SECRET_TOKEN, spaceName: "spaces/s1" },
      {
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({ members: "not-an-array" });
          },
        }),
      }
    ),
    (err) =>
      err.statusCode === 502 &&
      err.code === "GOOGLE_MEET_MEMBER_OPERATION_UNKNOWN" &&
      err.outcomeCertainty === "uncertain"
  );
});

test("8. googleMeetProviderAdapter delegates member operations thinly and preserves existing spaces.create & adapter behavior", async () => {
  const createdMember = await googleMeetProviderAdapter.createSpaceMember(
    {
      accessToken: SECRET_TOKEN,
      spaceName: "spaces/sAdapter1",
      email: "faculty@edu.org",
    },
    {
      fetchImpl: async (url, opts) => {
        assert.equal(
          url,
          "https://meet.googleapis.com/v2/spaces/sAdapter1/members"
        );
        assert.equal(opts.method, "POST");
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              name: "spaces/sAdapter1/members/m10",
              email: "faculty@edu.org",
              role: "COHOST",
            });
          },
        };
      },
    }
  );
  assert.equal(createdMember.memberName, "spaces/sAdapter1/members/m10");

  const listed = await googleMeetProviderAdapter.listSpaceMembers(
    { accessToken: SECRET_TOKEN, spaceName: "spaces/sAdapter1" },
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async text() {
          return JSON.stringify({
            members: [
              {
                name: "spaces/sAdapter1/members/m10",
                email: "faculty@edu.org",
                role: "COHOST",
              },
            ],
          });
        },
      }),
    }
  );
  assert.equal(listed.members.length, 1);

  const deleted = await googleMeetProviderAdapter.deleteSpaceMember(
    { accessToken: SECRET_TOKEN, memberName: "spaces/sAdapter1/members/m10" },
    {
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async text() {
          return "{}";
        },
      }),
    }
  );
  assert.deepEqual(deleted, {
    deleted: true,
    memberName: "spaces/sAdapter1/members/m10",
  });

  // Existing createMeetSpace / provisionSpace regression check
  const space = await createMeetSpace(
    { accessToken: SECRET_TOKEN, accessType: "TRUSTED" },
    {
      fetchImpl: async (url, opts) => {
        assert.equal(url, GOOGLE_MEET_SPACES_ENDPOINT);
        assert.equal(opts.method, "POST");
        assert.deepEqual(JSON.parse(opts.body), {
          config: { accessType: "TRUSTED" },
        });
        return {
          ok: true,
          status: 200,
          async text() {
            return JSON.stringify({
              name: "spaces/regSpace1",
              meetingUri: "https://meet.google.com/reg-spac-001",
              meetingCode: "reg-spac-001",
              config: { accessType: "TRUSTED" },
            });
          },
        };
      },
    }
  );
  assert.deepEqual(space, {
    spaceName: "spaces/regSpace1",
    meetingUri: "https://meet.google.com/reg-spac-001",
    meetingCode: "reg-spac-001",
    accessType: "TRUSTED",
  });

  // Existing capabilities & buildJoinSession preserved
  assert.equal(
    googleMeetProviderAdapter.getPublicCapabilities().provider,
    "google_meet"
  );
  const joinSession = await googleMeetProviderAdapter.buildJoinSession({
    liveClass: {
      provider: "google_meet",
      googleMeet: {
        provisioningStatus: "ready",
        spaceName: "spaces/regSpace1",
        meetingUri: "https://meet.google.com/reg-spac-001",
        accessType: "TRUSTED",
      },
    },
    user: { role: "staff" },
  });
  assert.equal(joinSession.launchMode, "external_tab");
  assert.equal(joinSession.meetingUri, "https://meet.google.com/reg-spac-001");
});
