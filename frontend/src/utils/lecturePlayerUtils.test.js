import test from "node:test";
import assert from "node:assert/strict";

import {
  PLAYBACK_RATES,
  SEEK_STEP_SECONDS,
  VOLUME_STEP,
  buildQualityOptions,
  clamp,
  classifyResolutionLabel,
  computeSeekTimeFromRatio,
  formatPlayerTime,
  getBufferedPercent,
  isEditableElement,
  mapHlsLevelsToQualityOptions,
  normalizeSubtitleTracks,
  resolveEffectiveDuration,
  resolveKeyboardAction,
} from "./lecturePlayerUtils.js";

test("formatPlayerTime formats minutes and hours cleanly and handles invalid values", () => {
  assert.equal(formatPlayerTime(0), "0:00");
  assert.equal(formatPlayerTime(65), "1:05");
  assert.equal(formatPlayerTime(3661), "1:01:01");
  assert.equal(formatPlayerTime(-10), "0:00");
  assert.equal(formatPlayerTime(NaN), "0:00");
});

test("clamp and computeSeekTimeFromRatio bound seeks safely", () => {
  assert.equal(clamp(1.5, 0, 1), 1);
  assert.equal(clamp(-2, 0, 1), 0);
  assert.equal(computeSeekTimeFromRatio(0.5, 200), 100);
  assert.equal(computeSeekTimeFromRatio(2, 200), 200);
  assert.equal(computeSeekTimeFromRatio(-0.3, 200), 0);
  assert.equal(computeSeekTimeFromRatio(0.5, 0), 0);
});

test("getBufferedPercent computes buffered end relative to playback position", () => {
  const ranges = {
    length: 2,
    start: (i) => (i === 0 ? 0 : 120),
    end: (i) => (i === 0 ? 60 : 180),
  };
  assert.equal(getBufferedPercent(ranges, 200, 10), 30);
  assert.equal(getBufferedPercent(ranges, 200, 125), 90);
  assert.equal(getBufferedPercent(null, 200, 0), 0);
  assert.equal(getBufferedPercent(ranges, 0, 0), 0);
});

test("buildQualityOptions never fabricates fake resolutions for single-source streams", () => {
  const unknownSingle = buildQualityOptions({
    sourceUrl: "/api/student/lectures/1/stream?ticket=abc",
  });
  assert.equal(unknownSingle.length, 1);
  assert.equal(unknownSingle[0].id, "auto");
  assert.equal(unknownSingle[0].label, "Auto (Original source)");

  const hdSingle = buildQualityOptions({
    detectedHeight: 1080,
    sourceUrl: "/api/student/lectures/1/stream?ticket=abc",
  });
  assert.equal(hdSingle.length, 1);
  assert.equal(hdSingle[0].badge, "HD");
  assert.match(hdSingle[0].label, /1080p Full HD/);

  const multi = buildQualityOptions({
    renditions: [
      { id: "360p", height: 360, url: "/stream?r=360" },
      { id: "720p", height: 720, url: "/stream?r=720" },
    ],
  });
  assert.equal(multi.length, 3);
  assert.equal(multi[0].id, "auto");
  assert.equal(multi[1].id, "720p");
  assert.equal(multi[2].id, "360p");
});

test("classifyResolutionLabel identifies real height labels honestly", () => {
  assert.equal(classifyResolutionLabel(0).shortLabel, "Source");
  assert.equal(classifyResolutionLabel(480).shortLabel, "480p");
  assert.equal(classifyResolutionLabel(720).badge, "HD");
  assert.equal(classifyResolutionLabel(1080).shortLabel, "1080p");
  assert.equal(classifyResolutionLabel(2160).badge, "4K");
});

test("normalizeSubtitleTracks filters out empty or invalid tracks", () => {
  assert.deepEqual(normalizeSubtitleTracks([]), []);
  assert.deepEqual(normalizeSubtitleTracks([{ src: "", label: "English" }]), []);
  const tracks = normalizeSubtitleTracks([
    { src: "/captions/en.vtt", label: "English", srclang: "en" },
    { src: "   ", label: "Invalid" },
  ]);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].label, "English");
});

test("mapHlsLevelsToQualityOptions maps real HLS levels and includes Auto with live height", () => {
  const mapped = mapHlsLevelsToQualityOptions(
    [
      { height: 360 },
      { height: 720 },
      { height: 1080 },
      { height: 480 },
    ],
    720
  );
  assert.deepEqual(
    mapped.map((m) => m.id),
    ["auto", "1080", "720", "480", "360"]
  );
  assert.equal(mapped[0].label, "Auto (720p)");
  assert.equal(mapped[1].label, "1080p Full HD");
  assert.equal(mapped[2].label, "720p HD");
  assert.equal(mapped[3].label, "480p SD");
  assert.equal(mapped[4].label, "360p Low");
  assert.deepEqual(mapHlsLevelsToQualityOptions([]), []);
});

test("resolveEffectiveDuration prefers live media duration and falls back honestly", () => {
  assert.equal(resolveEffectiveDuration(145.5, 120), 145.5);
  assert.equal(resolveEffectiveDuration(0, 120), 120);
  assert.equal(resolveEffectiveDuration(NaN, 90), 90);
  assert.equal(resolveEffectiveDuration(Infinity, 60), 60);
  assert.equal(resolveEffectiveDuration(0, 0), 0);
  assert.equal(resolveEffectiveDuration(NaN, null), 0);
});

test("keyboard shortcuts map correctly and ignore editable elements and modifiers", () => {
  assert.deepEqual(PLAYBACK_RATES, [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]);
  assert.deepEqual(resolveKeyboardAction({ key: " " }), { type: "togglePlay" });
  assert.deepEqual(resolveKeyboardAction({ key: "k" }), { type: "togglePlay" });
  assert.deepEqual(resolveKeyboardAction({ key: "ArrowLeft" }), {
    type: "seekRelative",
    delta: -SEEK_STEP_SECONDS,
  });
  assert.deepEqual(resolveKeyboardAction({ key: "ArrowRight" }), {
    type: "seekRelative",
    delta: SEEK_STEP_SECONDS,
  });
  assert.deepEqual(resolveKeyboardAction({ key: "ArrowUp" }), {
    type: "volumeRelative",
    delta: VOLUME_STEP,
  });
  assert.deepEqual(resolveKeyboardAction({ key: "m" }), { type: "toggleMute" });
  assert.deepEqual(resolveKeyboardAction({ key: "f" }), { type: "toggleFullscreen" });
  assert.deepEqual(resolveKeyboardAction({ key: "t" }), { type: "toggleTheatre" });
  assert.deepEqual(resolveKeyboardAction({ key: "Escape" }), { type: "escape" });

  // Modifier combos ignored
  assert.equal(resolveKeyboardAction({ key: "k", ctrlKey: true }), null);
  assert.equal(resolveKeyboardAction({ key: "f", metaKey: true }), null);

  // Editable elements ignored
  assert.equal(isEditableElement({ tagName: "INPUT" }), true);
  assert.equal(isEditableElement({ tagName: "TEXTAREA" }), true);
  assert.equal(isEditableElement({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(
    resolveKeyboardAction({ key: " ", target: { tagName: "INPUT" } }),
    null
  );
  assert.equal(
    resolveKeyboardAction({ key: "k", target: { tagName: "TEXTAREA" } }),
    null
  );

  // Focused buttons and links keep native Space activation
  assert.equal(
    resolveKeyboardAction({ key: " ", target: { tagName: "BUTTON" } }),
    null
  );
  assert.equal(
    resolveKeyboardAction({ key: " ", target: { tagName: "A" } }),
    null
  );
  assert.deepEqual(
    resolveKeyboardAction({ key: "k", target: { tagName: "BUTTON" } }),
    { type: "togglePlay" }
  );
});
