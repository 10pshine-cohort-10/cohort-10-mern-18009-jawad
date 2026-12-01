import { expect } from "chai";
import { afterEach, describe, it } from "mocha";
import { Readable } from "node:stream";
import sinon from "sinon";

import { AppError } from "../../../common/errors/app-error.js";
import { hashPassword } from "../../../common/utils/password.js";
import { hashEmailChangeOtp } from "../../../common/utils/password-reset.js";
import { cloudinary } from "../../../lib/cloudinary.js";
import { emailChangeEmailService } from "../../../modules/auth/auth-email.service.js";
import { userRepository } from "../../../modules/users/user.repository.js";
import {
  profileImageStorage,
  removeUserProfileImage,
  replaceUserProfileImage,
  requestUserEmailChange,
  updateUserProfile,
  verifyUserEmailChange,
} from "../../../modules/users/user.service.js";

const userId = "11111111-1111-4111-8111-111111111111";

const createPublicUser = (email = "test@example.com") => ({
  id: userId,
  fullName: "Test User",
  username: "testuser",
  email,
  phoneNumber: "+923001234567",
  city: "Lahore",
  gender: "MALE" as const,
  profileImageUrl: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});

const createProfileImageFile = (): Express.Multer.File => ({
  fieldname: "profileImage",
  originalname: "profile.png",
  encoding: "7bit",
  mimetype: "image/png",
  size: 5,
  destination: "",
  filename: "",
  path: "",
  buffer: Buffer.from("image"),
  stream: Readable.from([]),
});

const createEmailChangeChallenge = (otp = "123456") => ({
  id: "33333333-3333-4333-8333-333333333333",
  userId,
  oldEmail: "old@example.com",
  newEmail: "new@example.com",
  otpHash: hashEmailChangeOtp(otp),
  attempts: 0,
  expiresAt: new Date(Date.now() + 60_000),
  createdAt: new Date(),
  updatedAt: new Date(),
});

describe("Profile service", () => {
  afterEach(() => {
    sinon.restore();
  });

  it("normalizes a profile update and persists lowercase username", async () => {
    const updatedUser = {
      ...createPublicUser(),
      username: "test.user",
    };

    sinon.stub(userRepository, "findProfileConflict").resolves(null);
    sinon.stub(userRepository, "updateProfile").resolves(updatedUser);

    const result = await updateUserProfile(userId, {
      username: "TEST.USER",
    });

    expect(result.username).to.equal("test.user");
  });

  it("requires the current password before requesting a recovery email change", async () => {
    const passwordHash = await hashPassword("SecurePass!123");
    sinon.stub(userRepository, "findEmailChangeUser").resolves({
      id: userId,
      email: "old@example.com",
      fullName: "Test User",
      passwordHash,
    });
    const findConflict = sinon.stub(userRepository, "findEmailConflict");
    const sendOtp = sinon.stub(emailChangeEmailService, "sendOtp");

    try {
      await requestUserEmailChange(userId, {
        email: "new@example.com",
        currentPassword: "WrongPass!123",
      });
      expect.fail("Expected fresh authentication to be required");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).code).to.equal("CURRENT_PASSWORD_INVALID");
      expect(findConflict.called).to.equal(false);
      expect(sendOtp.called).to.equal(false);
    }
  });

  it("sends a new-address verification code after fresh authentication", async () => {
    const passwordHash = await hashPassword("SecurePass!123");
    sinon.stub(userRepository, "findEmailChangeUser").resolves({
      id: userId,
      email: "old@example.com",
      fullName: "Test User",
      passwordHash,
    });
    sinon.stub(userRepository, "findEmailConflict").resolves(null);
    sinon
      .stub(userRepository, "upsertEmailChangeChallenge")
      .resolves({
        id: "33333333-3333-4333-8333-333333333333",
        userId,
        oldEmail: "old@example.com",
        newEmail: "new@example.com",
        otpHash: hashEmailChangeOtp("123456"),
        attempts: 0,
        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    const sendOtp = sinon
      .stub(emailChangeEmailService, "sendOtp")
      .resolves();

    await requestUserEmailChange(userId, {
      email: "new@example.com",
      currentPassword: "SecurePass!123",
    });

    expect(sendOtp.calledOnce).to.equal(true);
    expect(sendOtp.firstCall.args[0].email).to.equal("new@example.com");
    expect(sendOtp.firstCall.args[0].otp).to.match(/^\d{6}$/);
    expect(sendOtp.firstCall.args[0].expiresInMinutes).to.be.greaterThan(0);
  });

  it("rejects an invalid email verification code without changing the address", async () => {
    sinon
      .stub(userRepository, "findEmailChangeChallenge")
      .resolves(createEmailChangeChallenge());
    const incrementAttempts = sinon
      .stub(userRepository, "incrementEmailChangeAttempts")
      .resolves({ count: 1 });
    const confirmEmail = sinon.stub(userRepository, "confirmEmailChange");

    try {
      await verifyUserEmailChange(userId, { otp: "654321" });
      expect.fail("Expected the invalid code to be rejected");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).code).to.equal(
        "INVALID_OR_EXPIRED_EMAIL_CHANGE_OTP",
      );
      expect(incrementAttempts.calledOnce).to.equal(true);
      expect(confirmEmail.called).to.equal(false);
    }
  });

  it("changes the recovery address only after verifying the new-address code", async () => {
    sinon
      .stub(userRepository, "findEmailChangeChallenge")
      .resolves(createEmailChangeChallenge());
    const confirmEmail = sinon
      .stub(userRepository, "confirmEmailChange")
      .resolves({
        user: createPublicUser("new@example.com"),
        oldEmail: "old@example.com",
      });
    const sendNotice = sinon
      .stub(emailChangeEmailService, "sendNotice")
      .resolves();

    const result = await verifyUserEmailChange(userId, { otp: "123456" });

    expect(result.email).to.equal("new@example.com");
    expect(confirmEmail.calledOnce).to.equal(true);
    expect(confirmEmail.firstCall.args[0].oldEmail).to.equal("old@example.com");
    expect(confirmEmail.firstCall.args[0].newEmail).to.equal("new@example.com");
    expect(sendNotice.calledOnce).to.equal(true);
    expect(sendNotice.firstCall.args[0].email).to.equal("old@example.com");
  });

  it("cleans up a new image if a concurrent replacement changed the profile", async () => {
    const oldImage = {
      id: userId,
      profileImageUrl: "https://res.cloudinary.com/audit/image/upload/old.jpg",
      profileImagePublicId: "audit/old",
    };
    sinon.stub(userRepository, "findProfileImageByUserId").resolves(oldImage);
    sinon.stub(profileImageStorage, "upload").resolves({
      url: "https://res.cloudinary.com/audit/image/upload/new.jpg",
      publicId: "audit/new",
    });
    sinon
      .stub(userRepository, "replaceProfileImageIfCurrent")
      .resolves(null);
    const cleanup = sinon.stub(profileImageStorage, "delete").resolves();

    try {
      await replaceUserProfileImage(userId, createProfileImageFile());
      expect.fail("Expected a concurrent profile image update to be rejected");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).code).to.equal("PROFILE_IMAGE_CHANGED");
      expect(cleanup.calledOnceWithExactly("audit/new")).to.equal(true);
    }
  });

  it("clears profile metadata after Cloudinary confirms deletion", async () => {
    const existingProfile = {
      id: userId,
      profileImageUrl:
        "https://res.cloudinary.com/audit/image/upload/audit/photo.jpg",
      profileImagePublicId: "audit/photo",
    };
    sinon
      .stub(userRepository, "findProfileImageByUserId")
      .resolves(existingProfile);
    sinon
      .stub(userRepository, "clearProfileImage")
      .resolves(createPublicUser());
    sinon.stub(cloudinary.uploader, "destroy").resolves({
      result: "ok",
    });

    const result = await removeUserProfileImage(userId);

    expect(result.profileImageUrl).to.equal(null);
  });

  it("conditionally restores cleared metadata when Cloudinary deletion fails", async () => {
    const existingProfile = {
      id: userId,
      profileImageUrl:
        "https://res.cloudinary.com/audit/image/upload/audit/photo.jpg",
      profileImagePublicId: "audit/photo",
    };
    sinon
      .stub(userRepository, "findProfileImageByUserId")
      .resolves(existingProfile);
    sinon
      .stub(userRepository, "clearProfileImage")
      .resolves(createPublicUser());
    const restoreProfileImage = sinon
      .stub(userRepository, "restoreProfileImage")
      .resolves({ count: 0 });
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
      expect(
        restoreProfileImage.calledOnceWithExactly(
          userId,
          existingProfile.profileImageUrl,
          existingProfile.profileImagePublicId,
        ),
      ).to.equal(true);
    }
  });
});
