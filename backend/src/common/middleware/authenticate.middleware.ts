import type { RequestHandler } from "express";

import { env } from "../../config/env.js";
import { clearAuthCookie } from "../utils/auth-cookie.js";
import {
  verifyAccessToken,
  type AccessTokenClaims,
} from "../utils/jwt.js";
import { AppError } from "../errors/app-error.js";
import { isAccessTokenCurrent } from "../../modules/auth/auth.service.js";

const createAuthenticationError = (): AppError => {
  return new AppError("Authentication is required", 401, {
    code: "AUTHENTICATION_REQUIRED",
  });
};

export const authenticate: RequestHandler = async (
  request,
  response,
  next,
) => {
  const tokenValue = request.cookies?.[env.COOKIE_NAME];

  if (typeof tokenValue !== "string" || tokenValue.length === 0) {
    clearAuthCookie(response);
    next(createAuthenticationError());
    return;
  }

  let claims: AccessTokenClaims;

  try {
    claims = verifyAccessToken(tokenValue);
  } catch {
    clearAuthCookie(response);
    next(createAuthenticationError());
    return;
  }

  if (!(await isAccessTokenCurrent(claims.userId, claims.tokenVersion))) {
    clearAuthCookie(response);
    next(createAuthenticationError());
    return;
  }

  request.auth = {
    userId: claims.userId,
  };

  next();
};
