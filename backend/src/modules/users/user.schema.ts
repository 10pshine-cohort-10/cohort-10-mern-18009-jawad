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

    email: z
      .string()
      .trim()
      .email("A valid email address is required")
      .transform((value) => value.toLowerCase())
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
