import { expect } from "chai";
import { afterEach, describe, it } from "mocha";
import { Readable } from "node:stream";
import sinon from "sinon";

import { AppError } from "../../../common/errors/app-error.js";
import { hashPassword } from "../../../common/utils/password.js";
import { authRepository } from "../../../modules/auth/auth.repository.js";
import {
  isAccessTokenCurrent,
  loginUser,
  registerUser,
  requestPasswordReset,
  resetUserPassword,
  verifyPasswordResetOtp,
} from "../../../modules/auth/auth.service.js";
import type { RegisterInput } from "../../../modules/auth/auth.schema.js";
import {
  generatePasswordResetOtp,
  hashPasswordResetOtp,
  hashPasswordResetToken,
} from "../../../common/utils/password-reset.js";

describe("Authentication service", () => {
  afterEach(() => {
    sinon.restore();
  });

  it("rejects a registration identifier already owned by another user", async () => {
    const input: RegisterInput = {
      fullName: "Test User",
      username: "existing",
      email: "new@example.com",
      phoneNumber: "+923001234567",
      city: "Lahore",
      gender: "MALE",
      password: "SecurePass!123",
      confirmPassword: "SecurePass!123",
    };
    const profileImage: Express.Multer.File = {
      fieldname: "profileImage",
      originalname: "profile.png",
      encoding: "7bit",
      mimetype: "image/png",
      size: 1,
      destination: "",
      filename: "",
      path: "",
      buffer: Buffer.from("x"),
      stream: Readable.from([]),
    };

    sinon.stub(authRepository, "findRegistrationConflict").resolves({
      username: input.username,
      email: "another@example.com",
      phoneNumber: "+923009876543",
    });

    try {
      await registerUser(input, profileImage);
      expect.fail("Expected duplicate registration to fail");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).statusCode).to.equal(409);
      expect((error as AppError).code).to.equal("USERNAME_ALREADY_IN_USE");
    }
  });

  it("logs in a user with email and the correct password", async () => {
    const passwordHash = await hashPassword("SecurePass!123");
    const account = {
      id: "11111111-1111-4111-8111-111111111111",
      fullName: "Test User",
      username: "testuser",
      email: "test@example.com",
      phoneNumber: "+923001234567",
      city: "Lahore",
      gender: "MALE" as const,
      profileImageUrl: null,
      passwordHash,
      tokenVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    sinon.stub(authRepository, "findUserForLogin").resolves(account);

    const result = await loginUser({
      identifier: "test@example.com",
      password: "SecurePass!123",
    });

    expect(result.user.id).to.equal(account.id);
    expect(result.accessToken).to.be.a("string").and.not.equal("");
  });

  it("returns a generic invalid-credentials error", async () => {
    sinon.stub(authRepository, "findUserForLogin").resolves(null);

    try {
      await loginUser({
        identifier: "missing@example.com",
        password: "SecurePass!123",
      });
      expect.fail("Expected login to fail");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).code).to.equal("INVALID_CREDENTIALS");
    }
  });

  it("does not reveal unknown reset emails", async () => {
    sinon.stub(authRepository, "findUserForPasswordReset").resolves(null);

    const result = await requestPasswordReset({
      email: "missing@example.com",
    });

    expect(result).to.equal(undefined);
  });

  it("keeps email delivery failures indistinguishable from unknown accounts", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";

    sinon.stub(authRepository, "findUserForPasswordReset").resolves({
      id: userId,
      email: "test@example.com",
      fullName: "Test User",
    });
    let upsertedOtpHash = "";
    sinon
      .stub(authRepository, "upsertPasswordResetChallenge")
      .callsFake((_createdUserId, otpHash, expiresAt) => {
        upsertedOtpHash = otpHash;
        return Promise.resolve({
          id: "22222222-2222-4222-8222-222222222222",
          userId,
          otpHash,
          attempts: 0,
          expiresAt,
          verifiedAt: null,
          resetTokenHash: null,
          resetTokenExpiresAt: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        }) as never;
      });
    const deleteChallenge = sinon
      .stub(authRepository, "deletePasswordResetChallenge")
      .resolves({ count: 1 });

    const result = await requestPasswordReset({
      email: "test@example.com",
    });

    expect(result).to.equal(undefined);
    expect(deleteChallenge.calledOnce).to.equal(true);
    expect(deleteChallenge.firstCall.args[0]).to.equal(
      "22222222-2222-4222-8222-222222222222",
    );
    expect(deleteChallenge.firstCall.args[1]).to.equal(upsertedOtpHash);
    expect(deleteChallenge.firstCall.args[2]).to.be.instanceOf(Date);
  });

  it("rejects an expired or invalid reset OTP", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    sinon.stub(authRepository, "findUserForPasswordReset").resolves({
      id: userId,
      email: "test@example.com",
      fullName: "Test User",
    });

    const otp = generatePasswordResetOtp();
    sinon.stub(authRepository, "findPasswordResetByUserId").resolves({
      id: "22222222-2222-4222-8222-222222222222",
      userId,
      otpHash: hashPasswordResetOtp(otp),
      attempts: 0,
      expiresAt: new Date(Date.now() - 1_000),
      verifiedAt: null,
      resetTokenHash: null,
      resetTokenExpiresAt: null,
    } as never);
    const deleteChallenge = sinon
      .stub(authRepository, "deletePasswordResetChallenge")
      .resolves({ count: 1 });

    try {
      await verifyPasswordResetOtp({
        email: "test@example.com",
        otp,
      });
      expect.fail("Expected expired OTP to fail");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).code).to.equal(
        "INVALID_OR_EXPIRED_RESET_OTP",
      );
      expect(deleteChallenge.calledOnce).to.equal(true);
    }
  });

  it("rejects the OTP after the attempt limit and removes that challenge", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const challengeId = "22222222-2222-4222-8222-222222222222";
    sinon.stub(authRepository, "findUserForPasswordReset").resolves({
      id: userId,
      email: "test@example.com",
      fullName: "Test User",
    });
    sinon.stub(authRepository, "findPasswordResetByUserId").resolves({
      id: challengeId,
      userId,
      otpHash: hashPasswordResetOtp("123456"),
      attempts: 4,
      expiresAt: new Date(Date.now() + 60_000),
      verifiedAt: null,
      resetTokenHash: null,
      resetTokenExpiresAt: null,
    } as never);
    sinon
      .stub(authRepository, "incrementPasswordResetAttempts")
      .resolves({ count: 1 });
    const deleteChallenge = sinon
      .stub(authRepository, "deletePasswordResetChallenge")
      .resolves({ count: 1 });

    try {
      await verifyPasswordResetOtp({
        email: "test@example.com",
        otp: "654321",
      });
      expect.fail("Expected attempts to be exhausted");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).code).to.equal(
        "INVALID_OR_EXPIRED_RESET_OTP",
      );
      expect(deleteChallenge.calledOnce).to.equal(true);
      expect(deleteChallenge.firstCall.args[0]).to.equal(challengeId);
    }
  });

  it("verifies a valid OTP and issues a reset session", async () => {
    const userId = "11111111-1111-4111-8111-111111111111";
    const otp = "123456";
    sinon.stub(authRepository, "findUserForPasswordReset").resolves({
      id: userId,
      email: "test@example.com",
      fullName: "Test User",
    });
    sinon.stub(authRepository, "findPasswordResetByUserId").resolves({
      id: "22222222-2222-4222-8222-222222222222",
      userId,
      otpHash: hashPasswordResetOtp(otp),
      attempts: 0,
      expiresAt: new Date(Date.now() + 60_000),
      verifiedAt: null,
      resetTokenHash: null,
      resetTokenExpiresAt: null,
    } as never);
    const markVerified = sinon
      .stub(authRepository, "markPasswordResetVerified")
      .resolves({ count: 1 });

    const token = await verifyPasswordResetOtp({
      email: "test@example.com",
      otp,
    });

    expect(token).to.be.a("string").and.not.empty;
    expect(markVerified.calledOnce).to.equal(true);
    expect(markVerified.firstCall.args[5]).to.equal(
      hashPasswordResetToken(token),
    );
  });

  it("rejects reuse of the current password during reset", async () => {
    const passwordHash = await hashPassword("CurrentPass!123");
    sinon.stub(authRepository, "findPasswordResetByTokenHash").resolves({
      id: "22222222-2222-4222-8222-222222222222",
      userId: "11111111-1111-4111-8111-111111111111",
      verifiedAt: new Date(),
      resetTokenExpiresAt: new Date(Date.now() + 60_000),
      user: {
        email: "test@example.com",
        fullName: "Test User",
        passwordHash,
      },
    } as never);
    const updatePassword = sinon.stub(
      authRepository,
      "resetPasswordAndDeleteChallenge",
    );

    try {
      await resetUserPassword(
        {
          password: "CurrentPass!123",
          confirmPassword: "CurrentPass!123",
        },
        "valid-reset-token",
      );
      expect.fail("Expected password reuse to be rejected");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).code).to.equal(
        "NEW_PASSWORD_MUST_BE_DIFFERENT",
      );
      expect(updatePassword.called).to.equal(false);
    }
  });

  it("updates password and invalidates prior access-token versions", async () => {
    const oldPasswordHash = await hashPassword("OldPass!123");
    sinon.stub(authRepository, "findPasswordResetByTokenHash").resolves({
      id: "22222222-2222-4222-8222-222222222222",
      userId: "11111111-1111-4111-8111-111111111111",
      verifiedAt: new Date(),
      resetTokenExpiresAt: new Date(Date.now() + 60_000),
      user: {
        email: "test@example.com",
        fullName: "Test User",
        passwordHash: oldPasswordHash,
      },
    } as never);
    const updatePassword = sinon
      .stub(authRepository, "resetPasswordAndDeleteChallenge")
      .resolves({
        email: "test@example.com",
        fullName: "Test User",
      });
    const tokenVersionLookup = sinon
      .stub(authRepository, "findAuthTokenVersionByUserId")
      .resolves({ tokenVersion: 1 });

    await resetUserPassword(
      {
        password: "NewPass!456",
        confirmPassword: "NewPass!456",
      },
      "valid-reset-token",
    );

    expect(updatePassword.calledOnce).to.equal(true);
    expect(await isAccessTokenCurrent(
      "11111111-1111-4111-8111-111111111111",
      0,
    )).to.equal(false);
    expect(await isAccessTokenCurrent(
      "11111111-1111-4111-8111-111111111111",
      1,
    )).to.equal(true);
    expect(tokenVersionLookup.calledTwice).to.equal(true);
  });
});
