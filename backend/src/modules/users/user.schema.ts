import { z } from "zod";

export const updateProfileSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, "Full name must contain at least 2 characters")
      .max(80, "Full name cannot exceed 80 characters")
      .optional(),

    username: z
      .string()
      .trim()
      .toLowerCase()
      .min(3, "Username must contain at least 3 characters")
      .max(30, "Username cannot exceed 30 characters")
      .regex(
        /^[a-z0-9](?:[a-z0-9._]*[a-z0-9])?$/,
        "Username can only contain lowercase letters, numbers, dots, and underscores",
      )
      .optional(),

    phoneNumber: z
      .string()
      .trim()
      .transform((value) => value.replace(/[\s()-]/g, ""))
      .pipe(
        z
          .string()
          .regex(
            /^\+[1-9]\d{7,14}$/,
            "Phone number must use international format",
          ),
      )
      .optional(),

    city: z
      .string()
      .trim()
      .min(2, "City must contain at least 2 characters")
      .max(80, "City cannot exceed 80 characters")
      .optional(),

    gender: z.enum(["MALE", "FEMALE", "OTHER", "PREFER_NOT_TO_SAY"]).optional(),
  })
  .strict()
  .refine((input) => Object.keys(input).length > 0, {
    message: "At least one profile field is required",
  });

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("A valid email address is required")
  .max(255);

export const requestEmailChangeSchema = z
  .object({
    email: emailSchema,
    currentPassword: z.string().min(1, "Current password is required"),
  })
  .strict();

export type RequestEmailChangeInput = z.infer<
  typeof requestEmailChangeSchema
>;

export const verifyEmailChangeSchema = z
  .object({
    otp: z
      .string()
      .trim()
      .regex(/^\d{6}$/, "OTP must contain exactly 6 digits"),
  })
  .strict();

export type VerifyEmailChangeInput = z.infer<
  typeof verifyEmailChangeSchema
>;
