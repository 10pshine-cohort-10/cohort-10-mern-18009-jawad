import { Router } from "express";

import { authenticate } from "../../common/middleware/authenticate.middleware.js";
import {
  uploadProfileImageMiddleware,
  validateProfileImage,
} from "../../common/middleware/upload-profile-image.middleware.js";
import { validateBody } from "../../common/middleware/validate.middleware.js";
import {
  emailChangeRequestLimiter,
  emailChangeVerificationLimiter,
} from "../../common/middleware/auth-rate-limit.middleware.js";

import {
  updateMe,
  updateMyProfileImage,
  deleteMyProfileImage,
  requestMyEmailChange,
  verifyMyEmailChange,
} from "./user.controller.js";
import {
  requestEmailChangeSchema,
  updateProfileSchema,
  verifyEmailChangeSchema,
} from "./user.schema.js";

export const userRouter = Router();

userRouter.patch(
  "/me",
  authenticate,
  validateBody(updateProfileSchema),
  updateMe,
);

userRouter.post(
  "/me/email-change/request",
  authenticate,
  emailChangeRequestLimiter,
  validateBody(requestEmailChangeSchema),
  requestMyEmailChange,
);

userRouter.post(
  "/me/email-change/verify",
  authenticate,
  emailChangeVerificationLimiter,
  validateBody(verifyEmailChangeSchema),
  verifyMyEmailChange,
);

userRouter.patch(
  "/me/profile-image",
  authenticate,
  uploadProfileImageMiddleware.single("profileImage"),
  validateProfileImage,
  updateMyProfileImage,
);

userRouter.delete("/me/profile-image", authenticate, deleteMyProfileImage);
