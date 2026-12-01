import { expect } from "chai";
import express from "express";
import { describe, it } from "mocha";
import multer from "multer";
import request from "supertest";

import { globalErrorHandler } from "../../../common/middleware/error.middleware.js";
import {
  createProfileImageUploadMiddleware,
  validateProfileImage,
} from "../../../common/middleware/upload-profile-image.middleware.js";

const validPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2cAAAAASUVORK5CYII=",
  "base64",
);

const createUploadApp = (
  limits?: NonNullable<multer.Options["limits"]>,
) => {
  const app = express();
  const upload = createProfileImageUploadMiddleware(limits);

  app.post(
    "/upload",
    upload.single("profileImage"),
    validateProfileImage,
    (_request, response) => {
      response.status(201).json({ success: true });
    },
  );
  app.use(globalErrorHandler);

  return app;
};

describe("profile image multipart limits", () => {
  it("accepts a valid single profile image", async () => {
    const response = await request(createUploadApp())
      .post("/upload")
      .attach("profileImage", validPng, {
        filename: "profile.png",
        contentType: "image/png",
      });

    expect(response.status).to.equal(201);
  });

  it("rejects requests with too many text fields", async () => {
    let upload = request(createUploadApp()).post("/upload");
    for (let index = 0; index < 9; index += 1) {
      upload = upload.field(`field${index}`, "value");
    }

    const response = await upload;

    expect(response.status).to.equal(400);
    expect(response.body.code).to.equal("PROFILE_IMAGE_TOO_MANY_FIELDS");
  });

  it("rejects oversized text fields", async () => {
    const response = await request(createUploadApp())
      .post("/upload")
      .field("fullName", "x".repeat(16 * 1024 + 1));

    expect(response.status).to.equal(413);
    expect(response.body.code).to.equal("PROFILE_IMAGE_FIELD_TOO_LARGE");
  });

  it("rejects multipart requests exceeding the total parts limit", async () => {
    const response = await request(
      createUploadApp({
        files: 1,
        fields: 8,
        fieldSize: 16 * 1024,
        parts: 1,
        fileSize: 5 * 1024 * 1024,
      }),
    )
      .post("/upload")
      .field("fullName", "User")
      .attach("profileImage", validPng, {
        filename: "profile.png",
        contentType: "image/png",
      });

    expect(response.status).to.equal(413);
    expect(response.body.code).to.equal("PROFILE_IMAGE_TOO_MANY_PARTS");
  });
});
