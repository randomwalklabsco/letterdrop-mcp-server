import assert from "node:assert/strict";
import test from "node:test";

import {
  ATTRIBUTION_LABELS_HEADER,
  LetterboxClient
} from "../dist/client/letterbox-client.js";

// GET-10991 — /api/v2 answers in the pre-rename attribution labels unless the
// caller asks for the current ones, so every client must send this header.
test("the client asks the API for the current attribution labels", () => {
  const client = new LetterboxClient({
    apiUrl: "http://letterbox.test",
    accessToken: "token"
  });
  assert.equal(ATTRIBUTION_LABELS_HEADER, "X-Letterdrop-Attribution-Labels");
  assert.equal(
    client.client.defaults.headers[ATTRIBUTION_LABELS_HEADER],
    "current"
  );
});
