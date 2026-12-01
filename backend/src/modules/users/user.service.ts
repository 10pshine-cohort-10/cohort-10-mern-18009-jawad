import { AppError } from "../../common/errors/app-error.js";
import {
  deleteProfileImage,
  uploadProfileImage,
} from "../../common/utils/cloudinary-image.js";
import {
  generateEmailChangeOtp,
  hashEmailChangeOtp,
  verifyEmailChangeOtpHash,
} from "../../common/utils/password-reset.js";
import { verifyPassword } from "../../common/utils/password.js";
import { env } from "../../config/env.js";
import { logger } from "../../lib/logger.js";
import { emailChangeEmailService } from "../auth/auth-email.service.js";

import type { PublicUser } from "../auth/auth.types.js";

import { userRepository } from "./user.repository.js";
import type {
  RequestEmailChangeInput,
  UpdateProfileInput,
  VerifyEmailChangeInput,
} from "./user.schema.js";

export const profileImageStorage = {
  upload: uploadProfileImage,
  delete: deleteProfileImage,
};

interface ProfileConflict {
  username: string;
  phoneNumber: string;
}

const isPrismaErrorCode = (error: unknown, code: string): boolean => {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === code
  );
};

const createConflictError = (
  conflict: ProfileConflict,
  input: UpdateProfileInput,
): AppError => {
  if (input.username !== undefined && conflict.username === input.username) {
    return new AppError("This username is already taken", 409, {
      code: "USERNAME_ALREADY_IN_USE",
    });
  }

  return new AppError("An account with this phone number already exists", 409, {
    code: "PHONE_NUMBER_ALREADY_IN_USE",
  });
};

export const updateUserProfile = async (
  userId: string,
  input: UpdateProfileInput,
): Promise<PublicUser> => {
  const conflict = await userRepository.findProfileConflict(userId, input);

  if (conflict) {
    throw createConflictError(conflict, input);
  }

  try {
    const user = await userRepository.updateProfile(userId, input);

    logger.info(
      {
        userId,
        updatedFields: Object.keys(input),
      },
      "User profile updated successfully",
    );

    return user;
  } catch (error) {
    if (isPrismaErrorCode(error, "P2002")) {
      throw new AppError(
        "The supplied profile information is already in use",
        409,
        {
          code: "PROFILE_INFORMATION_ALREADY_IN_USE",
        },
      );
    }

    if (isPrismaErrorCode(error, "P2025")) {
      throw new AppError("User profile was not found", 404, {
        code: "USER_NOT_FOUND",
      });
    }

    logger.error(
      {
        err: error,
        userId,
      },
      "Failed to update user profile",
    );

    throw new AppError("Profile could not be updated", 500, {
      code: "PROFILE_UPDATE_FAILED",
      cause: error,
    });
  }
};

const createInvalidEmailChangeOtpError = (): AppError =>
  new AppError("The email verification code is invalid or has expired", 400, {
    code: "INVALID_OR_EXPIRED_EMAIL_CHANGE_OTP",
  });

export const requestUserEmailChange = async (
  userId: string,
  input: RequestEmailChangeInput,
): Promise<void> => {
  const user = await userRepository.findEmailChangeUser(userId);

  if (!user) {
    throw new AppError("User profile was not found", 404, {
      code: "USER_NOT_FOUND",
    });
  }

  if (!(await verifyPassword(input.currentPassword, user.passwordHash))) {
    throw new AppError("Current password is incorrect", 401, {
      code: "CURRENT_PASSWORD_INVALID",
    });
  }

  if (input.email === user.email) {
    throw new AppError("This is already the account email address", 409, {
      code: "EMAIL_ADDRESS_UNCHANGED",
    });
  }

  if (await userRepository.findEmailConflict(userId, input.email)) {
    throw new AppError("An account with this email already exists", 409, {
      code: "EMAIL_ALREADY_IN_USE",
    });
  }

  const otp = generateEmailChangeOtp();
  const otpHash = hashEmailChangeOtp(otp);
  const expiresAt = new Date(
    Date.now() + env.PASSWORD_RESET_OTP_TTL_MINUTES * 60 * 1000,
  );
  const challenge = await userRepository.upsertEmailChangeChallenge(
    userId,
    user.email,
    input.email,
    otpHash,
    expiresAt,
  );

  try {
    await emailChangeEmailService.sendOtp({
      email: input.email,
      fullName: user.fullName,
      otp,
      expiresInMinutes: env.PASSWORD_RESET_OTP_TTL_MINUTES,
    });
  } catch (error) {
    try {
      await userRepository.deleteEmailChangeChallenge(
        challenge.id,
        otpHash,
        input.email,
        expiresAt,
      );
    } catch (cleanupError) {
      logger.error(
        {
          err: cleanupError,
          userId,
        },
        "Failed to clean up an undelivered email change challenge",
      );
    }

    throw error;
  }

  logger.info({ userId }, "Email change verification code sent");
};

export const verifyUserEmailChange = async (
  userId: string,
  input: VerifyEmailChangeInput,
): Promise<PublicUser> => {
  const challenge = await userRepository.findEmailChangeChallenge(userId);
  const now = new Date();

  if (!challenge) {
    throw createInvalidEmailChangeOtpError();
  }

  if (
    challenge.expiresAt <= now ||
    challenge.attempts >= env.PASSWORD_RESET_MAX_ATTEMPTS
  ) {
    await userRepository.deleteEmailChangeChallenge(
      challenge.id,
      challenge.otpHash,
      challenge.newEmail,
      challenge.expiresAt,
    );
    throw createInvalidEmailChangeOtpError();
  }

  if (!verifyEmailChangeOtpHash(input.otp, challenge.otpHash)) {
    const updated = await userRepository.incrementEmailChangeAttempts(
      challenge.id,
      userId,
      challenge.otpHash,
      challenge.newEmail,
      challenge.expiresAt,
      env.PASSWORD_RESET_MAX_ATTEMPTS,
    );

    if (
      updated.count === 1 &&
      challenge.attempts + 1 >= env.PASSWORD_RESET_MAX_ATTEMPTS
    ) {
      await userRepository.deleteEmailChangeChallenge(
        challenge.id,
        challenge.otpHash,
        challenge.newEmail,
        challenge.expiresAt,
      );
    }

    throw createInvalidEmailChangeOtpError();
  }

  try {
    const result = await userRepository.confirmEmailChange(
      challenge,
      now,
      env.PASSWORD_RESET_MAX_ATTEMPTS,
    );

    if (!result) {
      throw createInvalidEmailChangeOtpError();
    }

    logger.info({ userId }, "Account recovery email changed");

    void emailChangeEmailService.sendNotice({
      email: result.oldEmail,
      fullName: result.user.fullName,
    }).catch((error: unknown) => {
      logger.warn(
        {
          err: error,
          userId,
        },
        "Recovery email change notification could not be delivered",
      );
    });

    return result.user;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    if (isPrismaErrorCode(error, "P2002")) {
      throw new AppError("An account with this email already exists", 409, {
        code: "EMAIL_ALREADY_IN_USE",
      });
    }

    throw error;
  }
};

export const replaceUserProfileImage = async (
  userId: string,
  profileImageFile: Express.Multer.File,
): Promise<PublicUser> => {
  const existingProfile = await userRepository.findProfileImageByUserId(userId);

  if (!existingProfile) {
    throw new AppError("User profile was not found", 404, {
      code: "USER_NOT_FOUND",
    });
  }

  let uploadedImage;

  try {
    uploadedImage = await profileImageStorage.upload(profileImageFile);
  } catch (error) {
    logger.error(
      {
        err: error,
        userId,
      },
      "New profile image upload failed",
    );

    throw new AppError("Profile image could not be uploaded", 500, {
      code: "PROFILE_IMAGE_UPLOAD_FAILED",
      cause: error,
    });
  }

  let updatedUser: PublicUser | null;

  try {
    updatedUser = await userRepository.replaceProfileImageIfCurrent(
      userId,
      existingProfile.profileImageUrl,
      existingProfile.profileImagePublicId,
      uploadedImage.url,
      uploadedImage.publicId,
    );
  } catch (error) {
    try {
      await profileImageStorage.delete(uploadedImage.publicId);
    } catch (cleanupError) {
      logger.error(
        {
          err: cleanupError,
          publicId: uploadedImage.publicId,
        },
        "New profile image cleanup failed after database error",
      );
    }

    logger.error(
      {
        err: error,
        userId,
      },
      "Profile image database update failed",
    );

    throw new AppError("Profile image could not be updated", 500, {
      code: "PROFILE_IMAGE_UPDATE_FAILED",
      cause: error,
    });
  }

  if (!updatedUser) {
    try {
      await profileImageStorage.delete(uploadedImage.publicId);
    } catch (cleanupError) {
      logger.error(
        {
          err: cleanupError,
          publicId: uploadedImage.publicId,
        },
        "New profile image cleanup failed after a concurrent image change",
      );
    }

    throw new AppError(
      "Profile image changed while this upload was processing; try again",
      409,
      {
        code: "PROFILE_IMAGE_CHANGED",
      },
    );
  }

  if (
    existingProfile.profileImagePublicId &&
    existingProfile.profileImagePublicId !== uploadedImage.publicId
  ) {
    try {
      await profileImageStorage.delete(existingProfile.profileImagePublicId);
    } catch (error) {
      /*
       * Database already points to the
       * new image. Old-image cleanup
       * failure should not fail the
       * successful API request.
       */
      logger.warn(
        {
          err: error,
          userId,
          publicId: existingProfile.profileImagePublicId,
        },
        "Old profile image could not be deleted",
      );
    }
  }

  logger.info(
    {
      userId,
    },
    "User profile image updated successfully",
  );

  return updatedUser;
};

export const removeUserProfileImage = async (
  userId: string,
): Promise<PublicUser> => {
  const existingProfile = await userRepository.findProfileImageByUserId(userId);

  if (!existingProfile) {
    throw new AppError("User profile was not found", 404, {
      code: "USER_NOT_FOUND",
    });
  }

  if (!existingProfile.profileImagePublicId) {
    throw new AppError("Profile image is not currently set", 409, {
      code: "PROFILE_IMAGE_NOT_SET",
    });
  }

  let user: PublicUser;

  try {
    const clearedUser = await userRepository.clearProfileImage(
      userId,
      existingProfile.profileImageUrl,
      existingProfile.profileImagePublicId,
    );

    if (!clearedUser) {
      throw new AppError(
        "Profile image changed while this request was processing",
        409,
        {
          code: "PROFILE_IMAGE_CHANGED",
        },
      );
    }

    user = clearedUser;
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    logger.error(
      {
        err: error,
        userId,
      },
      "Profile image metadata could not be cleared",
    );

    throw new AppError(
      "Profile image could not be removed from the account",
      500,
      {
        code: "PROFILE_IMAGE_METADATA_CLEAR_FAILED",
        cause: error,
      },
    );
  }

  try {
    await profileImageStorage.delete(existingProfile.profileImagePublicId);
  } catch (error) {
    if (existingProfile.profileImageUrl) {
      try {
        await userRepository.restoreProfileImage(
          userId,
          existingProfile.profileImageUrl,
          existingProfile.profileImagePublicId,
        );
      } catch (restoreError) {
        logger.error(
          {
            err: restoreError,
            userId,
            publicId: existingProfile.profileImagePublicId,
          },
          "Profile image metadata rollback failed",
        );
      }
    }

    logger.error(
      {
        err: error,
        userId,
        publicId: existingProfile.profileImagePublicId,
      },
      "Profile image could not be deleted from storage",
    );

    throw new AppError("Profile image could not be deleted", 502, {
      code: "PROFILE_IMAGE_DELETE_FAILED",
      cause: error,
    });
  }

  logger.info(
    {
      userId,
    },
    "User profile image removed successfully",
  );

  return user;
};
