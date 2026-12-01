import jwt, { type JwtPayload, type SignOptions } from "jsonwebtoken";

import { env } from "../../config/env.js";

export interface AccessTokenClaims {
  userId: string;
  tokenVersion: number;
}

const getSignOptions = (userId: string): SignOptions => {
  return {
    algorithm: "HS256",
    subject: userId,
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    expiresIn: env.JWT_EXPIRES_IN as SignOptions["expiresIn"],
  };
};

export const createAccessToken = (
  userId: string,
  tokenVersion = 0,
): string => {
  return jwt.sign({ tokenVersion }, env.JWT_SECRET, getSignOptions(userId));
};

export const verifyAccessToken = (token: string): AccessTokenClaims => {
  const decoded = jwt.verify(token, env.JWT_SECRET, {
    algorithms: ["HS256"],
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
  });

  if (
    typeof decoded === "string" ||
    typeof (decoded as JwtPayload).sub !== "string"
  ) {
    throw new Error("Access token subject is missing");
  }

  const payload = decoded as JwtPayload;
  if (typeof payload.sub !== "string") {
    throw new Error("Access token subject is missing");
  }

  const tokenVersion = payload.tokenVersion ?? 0;

  if (!Number.isInteger(tokenVersion) || tokenVersion < 0) {
    throw new Error("Access token version is invalid");
  }

  return {
    userId: payload.sub,
    tokenVersion,
  };
};
