import { prisma } from "../../lib/prisma.js";

import type { UpdateProfileInput } from "./user.schema.js";

const publicUserSelect = {
  id: true,
  fullName: true,
  username: true,
  email: true,
  phoneNumber: true,
  city: true,
  gender: true,
  profileImageUrl: true,
  createdAt: true,
  updatedAt: true,
} as const;

export const userRepository = {
  findProfileConflict(userId: string, input: UpdateProfileInput) {
    const conflictConditions = [
      ...(input.username
        ? [
            {
              username: input.username,
            },
          ]
        : []),

      ...(input.phoneNumber
        ? [
            {
              phoneNumber: input.phoneNumber,
            },
          ]
        : []),
    ];

    if (conflictConditions.length === 0) {
      return Promise.resolve(null);
    }

    return prisma.user.findFirst({
      where: {
        id: {
          not: userId,
        },

        OR: conflictConditions,
      },

      select: {
        id: true,
        username: true,
        phoneNumber: true,
      },
    });
  },

  updateProfile(userId: string, input: UpdateProfileInput) {
    return prisma.user.update({
      where: {
        id: userId,
      },
      data: input,
      select: publicUserSelect,
    });
  },

  findEmailChangeUser(userId: string) {
    return prisma.user.findUnique({
      where: {
        id: userId,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        passwordHash: true,
      },
    });
  },

  findEmailConflict(userId: string, email: string) {
    return prisma.user.findFirst({
      where: {
        id: {
          not: userId,
        },
        email,
      },
      select: {
        id: true,
      },
    });
  },

  upsertEmailChangeChallenge(
    userId: string,
    oldEmail: string,
    newEmail: string,
    otpHash: string,
    expiresAt: Date,
  ) {
    return prisma.emailChange.upsert({
      where: {
        userId,
      },
      update: {
        oldEmail,
        newEmail,
        otpHash,
        attempts: 0,
        expiresAt,
      },
      create: {
        userId,
        oldEmail,
        newEmail,
        otpHash,
        expiresAt,
      },
    });
  },

  findEmailChangeChallenge(userId: string) {
    return prisma.emailChange.findUnique({
      where: {
        userId,
      },
    });
  },

  incrementEmailChangeAttempts(
    id: string,
    userId: string,
    otpHash: string,
    newEmail: string,
    expiresAt: Date,
    maxAttempts: number,
  ) {
    return prisma.emailChange.updateMany({
      where: {
        id,
        userId,
        otpHash,
        newEmail,
        expiresAt,
        attempts: {
          lt: maxAttempts,
        },
      },
      data: {
        attempts: {
          increment: 1,
        },
      },
    });
  },

  deleteEmailChangeChallenge(
    id: string,
    otpHash: string,
    newEmail: string,
    expiresAt?: Date,
  ) {
    return prisma.emailChange.deleteMany({
      where: {
        id,
        otpHash,
        newEmail,
        ...(expiresAt ? { expiresAt } : {}),
      },
    });
  },

  confirmEmailChange(
    challenge: {
      id: string;
      userId: string;
      oldEmail: string;
      newEmail: string;
      otpHash: string;
      expiresAt: Date;
    },
    now: Date,
    maxAttempts: number,
  ) {
    return prisma.$transaction(async (transaction) => {
      const consumedChallenge = await transaction.emailChange.deleteMany({
        where: {
          id: challenge.id,
          userId: challenge.userId,
          oldEmail: challenge.oldEmail,
          newEmail: challenge.newEmail,
          otpHash: challenge.otpHash,
          expiresAt: {
            equals: challenge.expiresAt,
            gt: now,
          },
          attempts: {
            lt: maxAttempts,
          },
        },
      });

      if (consumedChallenge.count !== 1) {
        return null;
      }

      const updatedUser = await transaction.user.updateMany({
        where: {
          id: challenge.userId,
          email: challenge.oldEmail,
        },
        data: {
          email: challenge.newEmail,
          tokenVersion: {
            increment: 1,
          },
        },
      });

      if (updatedUser.count !== 1) {
        return null;
      }

      const user = await transaction.user.findUnique({
        where: {
          id: challenge.userId,
        },
        select: publicUserSelect,
      });

      if (!user) {
        return null;
      }

      await transaction.passwordReset.deleteMany({
        where: {
          userId: challenge.userId,
        },
      });

      return {
        user,
        oldEmail: challenge.oldEmail,
      };
    });
  },

  findProfileImageByUserId(userId: string) {
    return prisma.user.findUnique({
      where: {
        id: userId,
      },

      select: {
        id: true,
        profileImageUrl: true,
        profileImagePublicId: true,
      },
    });
  },

  replaceProfileImageIfCurrent(
    userId: string,
    expectedProfileImageUrl: string | null,
    expectedProfileImagePublicId: string | null,
    profileImageUrl: string,
    profileImagePublicId: string,
  ) {
    return prisma.$transaction(async (transaction) => {
      const update = await transaction.user.updateMany({
        where: {
          id: userId,
          profileImageUrl: expectedProfileImageUrl,
          profileImagePublicId: expectedProfileImagePublicId,
        },
        data: {
          profileImageUrl,
          profileImagePublicId,
        },
      });

      if (update.count !== 1) {
        return null;
      }

      return transaction.user.findUnique({
        where: {
          id: userId,
        },
        select: publicUserSelect,
      });
    });
  },

  clearProfileImage(
    userId: string,
    expectedProfileImageUrl: string | null,
    expectedProfileImagePublicId: string,
  ) {
    return prisma.$transaction(async (transaction) => {
      const update = await transaction.user.updateMany({
        where: {
          id: userId,
          profileImageUrl: expectedProfileImageUrl,
          profileImagePublicId: expectedProfileImagePublicId,
        },
        data: {
          profileImageUrl: null,
          profileImagePublicId: null,
        },
      });

      if (update.count !== 1) {
        return null;
      }

      return transaction.user.findUnique({
        where: {
          id: userId,
        },
        select: publicUserSelect,
      });
    });
  },

  restoreProfileImage(
    userId: string,
    profileImageUrl: string,
    profileImagePublicId: string,
  ) {
    return prisma.user.updateMany({
      where: {
        id: userId,
        profileImageUrl: null,
        profileImagePublicId: null,
      },
      data: {
        profileImageUrl,
        profileImagePublicId,
      },
    });
  },
};
