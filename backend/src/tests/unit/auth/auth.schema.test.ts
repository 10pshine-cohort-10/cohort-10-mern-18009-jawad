import { expect } from "chai";
import { describe, it } from "mocha";

import {
  loginSchema,
  registerSchema,
  verifyResetOtpSchema,
} from "../../../modules/auth/auth.schema.js";
import { updateProfileSchema } from "../../../modules/users/user.schema.js";

describe("Authentication and profile validation", () => {
  it("normalizes profile usernames and phones consistently", () => {
    const result = updateProfileSchema.parse({
      username: "Test.User",
      phoneNumber: "+92 (300) 123-4567",
    });

    expect(result.username).to.equal("test.user");
    expect(result.phoneNumber).to.equal("+923001234567");
  });

  it("validates registration and login payloads", () => {
    expect(
      registerSchema.safeParse({
        fullName: "Test User",
        username: "testuser",
        email: "Test@Example.COM",
        phoneNumber: "+923001234567",
        city: "Lahore",
        gender: "MALE",
        password: "SecurePass!123",
        confirmPassword: "SecurePass!123",
      }).success,
    ).to.equal(true);

    expect(
      loginSchema.safeParse({
        identifier: "TEST@Example.COM",
        password: "SecurePass!123",
      }).success,
    ).to.equal(true);
  });

  it("requires exactly six numeric OTP digits", () => {
    expect(
      verifyResetOtpSchema.safeParse({
        email: "test@example.com",
        otp: "123456",
      }).success,
    ).to.equal(true);
    expect(
      verifyResetOtpSchema.safeParse({
        email: "test@example.com",
        otp: "12A456",
      }).success,
    ).to.equal(false);
  });

  it("enforces bcrypt's 72-byte limit for ASCII and multibyte passwords", () => {
    const asciiPassword = "A".repeat(69) + "a1!"; // 72 bytes
    const unicodePassword = "A".repeat(67) + "éa1!"; // 72 bytes
    const oversizedUnicodePassword = "A".repeat(68) + "éa1!"; // 73 bytes

    expect(
      registerSchema.safeParse({
        fullName: "Test User",
        username: "testuser",
        email: "test@example.com",
        phoneNumber: "+923001234567",
        city: "Lahore",
        gender: "MALE",
        password: asciiPassword,
        confirmPassword: asciiPassword,
      }).success,
    ).to.equal(true);
    expect(
      registerSchema.safeParse({
        fullName: "Test User",
        username: "testuser",
        email: "test@example.com",
        phoneNumber: "+923001234567",
        city: "Lahore",
        gender: "MALE",
        password: unicodePassword,
        confirmPassword: unicodePassword,
      }).success,
    ).to.equal(true);
    expect(
      registerSchema.safeParse({
        fullName: "Test User",
        username: "testuser",
        email: "test@example.com",
        phoneNumber: "+923001234567",
        city: "Lahore",
        gender: "MALE",
        password: oversizedUnicodePassword,
        confirmPassword: oversizedUnicodePassword,
      }).success,
    ).to.equal(false);
    expect(
      loginSchema.safeParse({
        identifier: "test@example.com",
        password: oversizedUnicodePassword,
      }).success,
    ).to.equal(false);
  });

  it("does not allow email changes through the general profile update schema", () => {
    expect(
      updateProfileSchema.safeParse({
        email: "new@example.com",
      }).success,
    ).to.equal(false);
  });
});
