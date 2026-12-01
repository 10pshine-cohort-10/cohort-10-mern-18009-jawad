import pino from "pino";

import { env } from "../config/env.js";

export const loggerRedactionPaths = [
  "password",
  "confirmPassword",
  "otp",
  "token",
  "resetToken",
  "accessToken",
  "refreshToken",
  "verificationCode",
  "pass",
  "secret",
  "apiKey",
  "api_key",
  "apiSecret",
  "api_secret",
  "smtpPass",
  "SMTP_PASS",
  "CLOUDINARY_API_SECRET",
  "JWT_SECRET",
  "databaseUrl",
  "connectionString",
  "passwordHash",
  "passwordResetSecret",
  "jwtSecret",
  "*.password",
  "*.confirmPassword",
  "*.otp",
  "*.token",
  "*.resetToken",
  "*.accessToken",
  "*.refreshToken",
  "*.verificationCode",
  "*.pass",
  "*.secret",
  "*.apiKey",
  "*.api_key",
  "*.apiSecret",
  "*.api_secret",
  "*.smtpPass",
  "*.SMTP_PASS",
  "*.CLOUDINARY_API_SECRET",
  "*.JWT_SECRET",
  "*.databaseUrl",
  "*.connectionString",
  "*.auth.password",
  "*.auth.pass",
  "*.config.auth.pass",
  "*.response.config.auth.pass",
  "*.headers.authorization",
  "*.headers.cookie",
  "*.passwordHash",
  "*.passwordResetSecret",
  "*.jwtSecret",
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers['set-cookie']",
  "res.headers['set-cookie']",
] as const;

export const loggerRedactionOptions = {
  paths: [...loggerRedactionPaths],
  censor: "[REDACTED]",
};

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: loggerRedactionOptions,

  transport:
    env.NODE_ENV === "development"
      ? {
          target: "pino-pretty",
          options: {
            colorize: true,
            translateTime: "SYS:standard",
            ignore: "pid,hostname"
          }
        }
      : undefined
});