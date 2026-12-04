import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  MAX_VERIFICATION_DOCUMENT_FILENAME_LENGTH,
  VERIFICATION_DOCUMENT_BUCKET,
  buildVerificationDocumentPath,
  isValidOwnerVerificationDocumentBinding,
  isValidVerificationDocumentLocation,
} from "./verification-document-path.ts";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_USER_ID = "99999999-9999-4999-8999-999999999999";
const APPLICATION_ID = "22222222-2222-4222-8222-222222222222";
const OTHER_APPLICATION_ID = "88888888-8888-4888-8888-888888888888";

test("maximum upload filename is capped, round-trips, and preserves the canonical structure", () => {
  const path = buildVerificationDocumentPath({
    userId: USER_ID,
    applicationId: APPLICATION_ID,
    label: "identity",
    timestamp: 1_720_000_000_000,
    filename: `${"Very long unsafe name ! ".repeat(30)}.PDF`,
  });
  const filename = path.split("/").at(-1)!;
  const safeName = filename.replace(/^identity-\d+-/, "");
  assert.ok(safeName.length <= MAX_VERIFICATION_DOCUMENT_FILENAME_LENGTH);
  assert.match(
    path,
    new RegExp(`^${USER_ID}/${APPLICATION_ID}/identity-1720000000000-[a-z0-9.-]+$`),
  );
  assert.equal(
    isValidVerificationDocumentLocation(VERIFICATION_DOCUMENT_BUCKET, path),
    true,
  );
});

test("validator accepts historical uploader paths with a 217-character final segment", () => {
  const prefix = "authority-1720000000000-";
  const historicalSegment = `${prefix}${"a".repeat(217 - prefix.length)}`;
  const path = `${USER_ID}/${APPLICATION_ID}/${historicalSegment}`;
  assert.equal(historicalSegment.length, 217);
  assert.equal(
    isValidVerificationDocumentLocation(VERIFICATION_DOCUMENT_BUCKET, path),
    true,
  );
});

test("generator collapses double dots so built paths satisfy the strict binding contract", () => {
  const path = buildVerificationDocumentPath({
    userId: USER_ID,
    applicationId: APPLICATION_ID,
    label: "identity",
    timestamp: 1_720_000_000_000,
    filename: "pass..port...pdf",
  });
  assert.equal(path.includes(".."), false);
  assert.equal(
    isValidOwnerVerificationDocumentBinding({
      storageBucket: VERIFICATION_DOCUMENT_BUCKET,
      storagePath: path,
      userId: USER_ID,
      applicationId: APPLICATION_ID,
    }),
    true,
  );
});

test("strict binding contract rejects double dots, backslashes, empty suffixes, and cross-user/cross-application paths", () => {
  const valid = `${USER_ID}/${APPLICATION_ID}/identity-1720000000000-card.pdf`;
  assert.equal(
    isValidOwnerVerificationDocumentBinding({
      storageBucket: VERIFICATION_DOCUMENT_BUCKET,
      storagePath: valid,
      userId: USER_ID,
      applicationId: APPLICATION_ID,
    }),
    true,
  );

  for (const invalidCase of [
    { storageBucket: "smartmap-bucket", storagePath: valid, userId: USER_ID, applicationId: APPLICATION_ID },
    { storageBucket: VERIFICATION_DOCUMENT_BUCKET, storagePath: valid, userId: OTHER_USER_ID, applicationId: APPLICATION_ID },
    { storageBucket: VERIFICATION_DOCUMENT_BUCKET, storagePath: valid, userId: USER_ID, applicationId: OTHER_APPLICATION_ID },
    { storageBucket: VERIFICATION_DOCUMENT_BUCKET, storagePath: `${USER_ID}/${APPLICATION_ID}/identity-1720000000000-`, userId: USER_ID, applicationId: APPLICATION_ID },
    { storageBucket: VERIFICATION_DOCUMENT_BUCKET, storagePath: `${USER_ID}/${APPLICATION_ID}/identity-1720000000000-pass..port.pdf`, userId: USER_ID, applicationId: APPLICATION_ID },
    { storageBucket: VERIFICATION_DOCUMENT_BUCKET, storagePath: `${USER_ID}/${APPLICATION_ID}/identity-1720000000000-a\\b.pdf`, userId: USER_ID, applicationId: APPLICATION_ID },
    { storageBucket: VERIFICATION_DOCUMENT_BUCKET, storagePath: "legacy/unscoped.pdf", userId: USER_ID, applicationId: APPLICATION_ID },
    { storageBucket: VERIFICATION_DOCUMENT_BUCKET, storagePath: "", userId: USER_ID, applicationId: APPLICATION_ID },
    { storageBucket: VERIFICATION_DOCUMENT_BUCKET, storagePath: valid, userId: "not-a-uuid", applicationId: APPLICATION_ID },
  ]) {
    assert.equal(
      isValidOwnerVerificationDocumentBinding(invalidCase),
      false,
      JSON.stringify(invalidCase),
    );
  }
});

test("generator normalizes leading punctuation to a validator-safe fallback", () => {
  const path = buildVerificationDocumentPath({
    userId: USER_ID,
    applicationId: APPLICATION_ID,
    label: "authority",
    timestamp: 1,
    filename: "...---",
  });
  assert.equal(
    path,
    `${USER_ID}/${APPLICATION_ID}/authority-1-document`,
  );
  assert.equal(
    isValidVerificationDocumentLocation(VERIFICATION_DOCUMENT_BUCKET, path),
    true,
  );
});

test("validator rejects bucket drift, traversal, encoding, malformed structure, and overlong keys", () => {
  const valid = `${USER_ID}/${APPLICATION_ID}/identity-1720000000000-card.pdf`;
  for (const [bucket, path] of [
    ["smartmap-bucket", valid],
    [VERIFICATION_DOCUMENT_BUCKET, `${USER_ID}/${APPLICATION_ID}/identity-1-../card.pdf`],
    [VERIFICATION_DOCUMENT_BUCKET, `${USER_ID}/${APPLICATION_ID}/identity-1-%2fsecret.pdf`],
    [VERIFICATION_DOCUMENT_BUCKET, `${USER_ID}/${APPLICATION_ID}/identity-1-card.pdf/extra`],
    [VERIFICATION_DOCUMENT_BUCKET, `${USER_ID}/${APPLICATION_ID}/other-1-card.pdf`],
    [VERIFICATION_DOCUMENT_BUCKET, `not-a-uuid/${APPLICATION_ID}/identity-1-card.pdf`],
    [VERIFICATION_DOCUMENT_BUCKET, `${USER_ID}/${APPLICATION_ID}/identity-1-card\u0000.pdf`],
    [VERIFICATION_DOCUMENT_BUCKET, `${USER_ID}/${APPLICATION_ID}/identity-1-${"a".repeat(1000)}`],
  ] as const) {
    assert.equal(isValidVerificationDocumentLocation(bucket, path), false, path);
  }
});

test("owner upload registers durable upload fence before storage upload and retains metadata on failure", async () => {
  const source = await readFile(
    new URL("../../app/owner/actions.ts", import.meta.url),
    "utf8",
  );
  const functionSource = source.slice(
    source.indexOf("async function uploadVerificationDocument"),
    source.indexOf("type OwnedListing"),
  );
  assert.match(functionSource, /buildVerificationDocumentPath\(\{/);
  assert.doesNotMatch(source, /function safeFilename\(/);
  assert.match(
    functionSource,
    /const documentId = randomUUID\(\)[\s\S]*begin_owner_verification_document_upload_atomic[\s\S]*p_document_id: documentId[\s\S]*\.upload\(storagePath, (?:file|document\.bytes)/,
  );
  assert.match(
    functionSource,
    /const now = Date\.now\(\)[\s\S]*90 \* 24 \* 60 \* 60 \* 1000[\s\S]*timestamp: now/,
  );
  assert.match(
    functionSource,
    /if \(uploadError\)[\s\S]*isDeterministicRejection[\s\S]*upload_state: "upload_failed"[\s\S]*\.from\("owner_verification_documents"\)[\s\S]*\.update\(updatePatch\)[\s\S]*\.eq\("id", documentId\)/,
  );
  assert.doesNotMatch(functionSource, /console\.error\([^)]*,\s*\w+Error\)/);
  assert.doesNotMatch(functionSource, /\.delete\(\)/);
  assert.doesNotMatch(functionSource, /\.remove\(\[storagePath\]\)/);
});
