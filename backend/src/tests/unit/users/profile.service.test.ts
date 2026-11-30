import { expect } from "chai";
import { afterEach, describe, it } from "mocha";
import sinon from "sinon";

import { AppError } from "../../../common/errors/app-error.js";
import { cloudinary } from "../../../lib/cloudinary.js";
import { userRepository } from "../../../modules/users/user.repository.js";
import {
  removeUserProfileImage,
  updateUserProfile,
} from "../../../modules/users/user.service.js";

describe("Profile service", () => {
  afterEach(() => {
    sinon.restore();
  });

  it("normalizes a profile update and persists lowercase username", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const updatedUser = {
      id: userId,
      fullName: "Test User",
      username: "test.user",
      email: "test@example.com",
      phoneNumber: "+923001234567",
      city: "Lahore",
      gender: "MALE" as const,
      profileImageUrl: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    sinon.stub(userRepository, "findProfileConflict").resolves(null);
    sinon.stub(userRepository, "updateProfile").resolves(updatedUser);

    const result = await updateUserProfile(userId, {
      username: "TEST.USER",
    });

    expect(result.username).to.equal("test.user");
  });

  it("clears profile metadata after Cloudinary confirms deletion", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const existingProfile = {
      id: userId,
      profileImageUrl: "https://res.cloudinary.com/audit/image/upload/audit/photo.jpg",
      profileImagePublicId: "audit/photo",
    };
    const clearedUser = {
      id: userId,
      fullName: "Test User",
      username: "testuser",
      email: "test@example.com",
      phoneNumber: "+923001234567",
      city: "Lahore",
      gender: "MALE" as const,
      profileImageUrl: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    sinon
      .stub(userRepository, "findProfileImageByUserId")
      .resolves(existingProfile);
    sinon.stub(userRepository, "clearProfileImage").resolves(clearedUser);
    sinon.stub(cloudinary.uploader, "destroy").resolves({
      result: "ok",
    });

    const result = await removeUserProfileImage(userId);

    expect(result.profileImageUrl).to.equal(null);
  });

  it("rolls profile metadata back when Cloudinary deletion fails", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const existingProfile = {
      id: userId,
      profileImageUrl: "https://res.cloudinary.com/audit/image/upload/audit/photo.jpg",
      profileImagePublicId: "audit/photo",
    };

    sinon
      .stub(userRepository, "findProfileImageByUserId")
      .resolves(existingProfile);
    sinon.stub(userRepository, "clearProfileImage").resolves({
      id: userId,
      fullName: "Test User",
      username: "testuser",
      email: "test@example.com",
      phoneNumber: "+923001234567",
      city: "Lahore",
      gender: "MALE" as const,
      profileImageUrl: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    sinon.stub(userRepository, "restoreProfileImage").resolves({
      id: userId,
      fullName: "Test User",
      username: "testuser",
      email: "test@example.com",
      phoneNumber: "+923001234567",
      city: "Lahore",
      gender: "MALE" as const,
      profileImageUrl: existingProfile.profileImageUrl,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    sinon.stub(cloudinary.uploader, "destroy").resolves({
      result: "error",
    });

    try {
      await removeUserProfileImage(userId);
      expect.fail("Expected Cloudinary deletion to fail");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).code).to.equal(
        "PROFILE_IMAGE_DELETE_FAILED",
      );
    }
  });
});
