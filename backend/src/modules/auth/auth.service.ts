import { AppError } from "../../common/errors/app-error.js";
import {
  deleteProfileImage,
  uploadProfileImage,
} from "../../common/utils/cloudinary-image.js";
import { hashPassword, verifyPassword } from "../../common/utils/password.js";
import { logger } from "../../lib/logger.js";
import { sendWelcomeEmail } from "./auth-email.service.js";
import { authRepository } from "./auth.repository.js";
import type { RegisterInput } from "./auth.schema.js";
import type {
  PublicUser,
  LoginResult,
  UploadedProfileImage,
} from "./auth.types.js";

import { createAccessToken } from "../../common/utils/jwt.js";
import type { LoginInput } from "./auth.schema.js";
import type { LoginUserRecord } from "./auth.repository.js";

import { env } from "../../config/env.js";
import {
  generatePasswordResetOtp,
  generatePasswordResetToken,
  hashPasswordResetOtp,
  hashPasswordResetToken,
  verifyPasswordResetOtpHash,
} from "../../common/utils/password-reset.js";
import {
  sendPasswordResetOtpEmail,
  sendPasswordResetSuccessEmail,
} from "./auth-email.service.js";
import type {
  ForgotPasswordInput,
  ResetPasswordInput,
  VerifyResetOtpInput,
} from "./auth.schema.js";

const createRegistrationConflictError = (
  conflict: {
    email: string;
    username: string;
    phoneNumber: string;
  },
  input: RegisterInput,
): AppError => {
  if (conflict.email === input.email) {
    return new AppError("An account with this email already exists", 409, {
      code: "EMAIL_ALREADY_IN_USE",
    });
  }

  if (conflict.username === input.username) {
    return new AppError("This username is already taken", 409, {
      code: "USERNAME_ALREADY_IN_USE",
    });
  }

  return new AppError("An account with this phone number already exists", 409, {
    code: "PHONE_NUMBER_ALREADY_IN_USE",
  });
};

const isUniqueConstraintError = (
  error: unknown,
): error is { code: "P2002" } => {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
};

const createInvalidCredentialsError = (): AppError => {
  return new AppError("Invalid email/username or password", 401, {
    code: "INVALID_CREDENTIALS",
  });
};

const mapLoginUserToPublicUser = (account: LoginUserRecord): PublicUser => {
  return {
    id: account.id,
    fullName: account.fullName,
    username: account.username,
    email: account.email,
    phoneNumber: account.phoneNumber,
    city: account.city,
    gender: account.gender,
    profileImageUrl: account.profileImageUrl,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
  };
};

export const registerUser = async (
  input: RegisterInput,
  profileImageFile: Express.Multer.File,
): Promise<PublicUser> => {
  const conflict = await authRepository.findRegistrationConflict({
    username: input.username,
    email: input.email,
    phoneNumber: input.phoneNumber,
  });

  if (conflict) {
    throw createRegistrationConflictError(conflict, input);
  }

  const passwordHash = await hashPassword(input.password);

  let uploadedImage: UploadedProfileImage | undefined;

  try {
    uploadedImage = await uploadProfileImage(profileImageFile);

    const user = await authRepository.createUser({
      fullName: input.fullName,
      username: input.username,
      email: input.email,
      phoneNumber: input.phoneNumber,
      city: input.city,
      gender: input.gender,
      profileImageUrl: uploadedImage.url,
      profileImagePublicId: uploadedImage.publicId,
      passwordHash,
    });

    logger.info(
      {
        userId: user.id,
        username: user.username,
      },
      "User account created successfully",
    );

    void sendWelcomeEmail({
      email: user.email,
      fullName: user.fullName,
    }).catch((error: unknown) => {
      logger.warn(
        {
          err: error,
          userId: user.id,
        },
        "Welcome email could not be delivered",
      );
    });

    return user;
  } catch (error) {
    if (uploadedImage) {
      try {
        await deleteProfileImage(uploadedImage.publicId);
      } catch (cleanupError) {
        logger.error(
          {
            err: cleanupError,
            publicId: uploadedImage.publicId,
          },
          "Failed to clean up uploaded profile image",
        );
      }
    }

    if (isUniqueConstraintError(error)) {
      throw new AppError(
        "An account with the supplied information already exists",
        409,
        {
          code: "ACCOUNT_ALREADY_EXISTS",
        },
      );
    }

    throw error;
  }
};

export const loginUser = async (input: LoginInput): Promise<LoginResult> => {
  const account = await authRepository.findUserForLogin(input.identifier);

  if (!account) {
    throw createInvalidCredentialsError();
  }

  const passwordMatches = await verifyPassword(
    input.password,
    account.passwordHash,
  );

  if (!passwordMatches) {
    throw createInvalidCredentialsError();
  }

  const user = mapLoginUserToPublicUser(account);

  const accessToken = createAccessToken(user.id, account.tokenVersion);

  logger.info(
    {
      userId: user.id,
      username: user.username,
    },
    "User logged in successfully",
  );

  return {
    user,
    accessToken,
  };
};

const createInvalidOtpError = (): AppError => {
  return new AppError("The verification code is invalid or has expired", 400, {
    code: "INVALID_OR_EXPIRED_RESET_OTP",
  });
};

const createInvalidResetSessionError = (): AppError => {
  return new AppError(
    "The password reset session is invalid or has expired",
    401,
    {
      code: "INVALID_OR_EXPIRED_RESET_SESSION",
    },
  );
};

export const requestPasswordReset = async (
  input: ForgotPasswordInput,
): Promise<void> => {
  const user = await authRepository.findUserForPasswordReset(input.email);

  /*
   * Unknown email par bhi same successful
   * API response diya jayega.
   */
  if (!user) {
    return;
  }

  const otp = generatePasswordResetOtp();

  const otpHash = hashPasswordResetOtp(otp);

  const expiresAt = new Date(
    Date.now() + env.PASSWORD_RESET_OTP_TTL_MINUTES * 60 * 1000,
  );

  const challenge = await authRepository.upsertPasswordResetChallenge(
    user.id,
    otpHash,
    expiresAt,
  );

  try {
    await sendPasswordResetOtpEmail({
      email: user.email,
      fullName: user.fullName,
      otp,
      expiresInMinutes: env.PASSWORD_RESET_OTP_TTL_MINUTES,
    });
  } catch (error) {
    let challengeRemoved = false;

    try {
      const cleanup = await authRepository.deletePasswordResetChallenge(
        challenge.id,
        otpHash,
        expiresAt,
      );
      challengeRemoved = cleanup.count > 0;
    } catch (cleanupError) {
      logger.error(
        {
          err: cleanupError,
          userId: user.id,
        },
        "Failed to clean up an undelivered password reset challenge",
      );
    }

    logger.error(
      {
        err: error,
        userId: user.id,
        challengeRemoved,
      },
      "Password reset OTP email delivery failed",
    );
    return;
  }

  logger.info(
    {
      userId: user.id,
    },
    "Password reset OTP email sent",
  );
};

export const verifyPasswordResetOtp = async (
  input: VerifyResetOtpInput,
): Promise<string> => {
  const user = await authRepository.findUserForPasswordReset(input.email);

  if (!user) {
    throw createInvalidOtpError();
  }

  const challenge = await authRepository.findPasswordResetByUserId(user.id);

  const now = new Date();

  if (!challenge || challenge.verifiedAt !== null) {
    throw createInvalidOtpError();
  }

  if (
    challenge.expiresAt <= now ||
    challenge.attempts >= env.PASSWORD_RESET_MAX_ATTEMPTS
  ) {
    await authRepository.deletePasswordResetChallenge(
      challenge.id,
      challenge.otpHash,
      challenge.expiresAt,
    );
    throw createInvalidOtpError();
  }

  const otpMatches = verifyPasswordResetOtpHash(input.otp, challenge.otpHash);

  if (!otpMatches) {
    const updatedChallenge = await authRepository.incrementPasswordResetAttempts(
      challenge.id,
      challenge.otpHash,
      challenge.expiresAt,
      env.PASSWORD_RESET_MAX_ATTEMPTS,
    );

    if (
      updatedChallenge.count === 1 &&
      challenge.attempts + 1 >= env.PASSWORD_RESET_MAX_ATTEMPTS
    ) {
      await authRepository.deletePasswordResetChallenge(
        challenge.id,
        challenge.otpHash,
        challenge.expiresAt,
      );
    }

    throw createInvalidOtpError();
  }

  const resetToken = generatePasswordResetToken();

  const resetTokenHash = hashPasswordResetToken(resetToken);

  const resetTokenExpiresAt = new Date(
    Date.now() + env.PASSWORD_RESET_TOKEN_TTL_MINUTES * 60 * 1000,
  );

  const verification = await authRepository.markPasswordResetVerified(
    challenge.id,
    challenge.otpHash,
    challenge.expiresAt,
    now,
    env.PASSWORD_RESET_MAX_ATTEMPTS,
    resetTokenHash,
    resetTokenExpiresAt,
  );

  if (verification.count !== 1) {
    throw createInvalidOtpError();
  }

  logger.info(
    {
      userId: user.id,
    },
    "Password reset OTP verified",
  );

  return resetToken;
};

export const resetUserPassword = async (
  input: ResetPasswordInput,
  resetToken: string,
): Promise<void> => {
  const resetTokenHash = hashPasswordResetToken(resetToken);

  const challenge =
    await authRepository.findPasswordResetByTokenHash(resetTokenHash);

  if (
    !challenge ||
    !challenge.verifiedAt ||
    !challenge.resetTokenExpiresAt ||
    challenge.resetTokenExpiresAt <= new Date()
  ) {
    throw createInvalidResetSessionError();
  }

  const matchesOldPassword = await verifyPassword(
    input.password,
    challenge.user.passwordHash,
  );

  if (matchesOldPassword) {
    throw new AppError(
      "New password must be different from the current password",
      400,
      {
        code: "NEW_PASSWORD_MUST_BE_DIFFERENT",
      },
    );
  }

  const passwordHash = await hashPassword(input.password);

  const user = await authRepository.resetPasswordAndDeleteChallenge(
    challenge.id,
    challenge.userId,
    resetTokenHash,
    new Date(),
    passwordHash,
  );

  if (!user) {
    throw createInvalidResetSessionError();
  }

  logger.info(
    {
      userId: challenge.userId,
    },
    "User password reset successfully",
  );

  void sendPasswordResetSuccessEmail({
    email: user.email,
    fullName: user.fullName,
  }).catch((error: unknown) => {
    logger.warn(
      {
        err: error,
        userId: challenge.userId,
      },
      "Password reset confirmation email could not be delivered",
    );
  });
};

export const getCurrentUser = async (userId: string): Promise<PublicUser> => {
  const user = await authRepository.findPublicUserById(userId);

  if (!user) {
    throw new AppError("Authenticated user no longer exists", 401, {
      code: "AUTHENTICATED_USER_NOT_FOUND",
    });
  }

  return user;
};

export const isAccessTokenCurrent = async (
  userId: string,
  tokenVersion: number,
): Promise<boolean> => {
  const account = await authRepository.findAuthTokenVersionByUserId(userId);

  return account?.tokenVersion === tokenVersion;
};
