process.env.NODE_ENV = "test";
process.env.PORT = "5000";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.DATABASE_URL =
  "postgresql://audit:audit@127.0.0.1:5432/notes_app_audit";
process.env.JWT_SECRET =
  "audit-placeholder-jwt-secret-0123456789-abcdefghijklmnopqrstuvwxyz";
process.env.JWT_EXPIRES_IN = "7d";
process.env.JWT_ISSUER = "notes-app-api";
process.env.JWT_AUDIENCE = "notes-app-client";
process.env.COOKIE_NAME = "notes_access_token";
process.env.PASSWORD_RESET_SECRET =
  "audit-placeholder-reset-secret-0123456789-abcdefghijklmnopqrstuvwxyz";
process.env.PASSWORD_RESET_OTP_TTL_MINUTES = "10";
process.env.PASSWORD_RESET_TOKEN_TTL_MINUTES = "10";
process.env.PASSWORD_RESET_MAX_ATTEMPTS = "5";
process.env.PASSWORD_RESET_COOKIE_NAME = "notes_password_reset_token";
process.env.BCRYPT_SALT_ROUNDS = "10";
process.env.MAX_PROFILE_IMAGE_SIZE_MB = "5";
process.env.MAIL_ENABLED = "false";
process.env.CLOUDINARY_CLOUD_NAME = "audit-placeholder";
process.env.CLOUDINARY_API_KEY = "audit-placeholder";
process.env.CLOUDINARY_API_SECRET = "audit-placeholder";
