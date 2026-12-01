import { expect } from "chai";
import { afterEach, describe, it } from "mocha";
import sinon from "sinon";

import { AppError } from "../../../common/errors/app-error.js";
import type { Prisma } from "../../../generated/prisma/client.js";
import {
  noteRepository,
  permanentlyDeleteNoteInTransaction,
  restoreNoteInTransaction,
} from "../../../modules/notes/note.repository.js";
import {
  createNoteForUser,
  deleteNoteForUser,
  getNoteForUser,
  getNotesForUser,
  getNoteStatsForUser,
  restoreNoteForUser,
  updateNoteForUser,
  updateNoteFavoriteStatusForUser,
  updateNotePinnedStatusForUser,
} from "../../../modules/notes/note.service.js";
import { sanitizeNoteContent } from "../../../modules/notes/note.sanitizer.js";

const userId = "11111111-1111-4111-8111-111111111111";

const noteId = "22222222-2222-4222-8222-222222222222";

const sampleNote = {
  id: noteId,
  title: "Testing Note",
  content: "<p>Test content</p>",
  isPinned: false,
  isFavorite: false,
  deletedAt: null,
  userId,
  createdAt: new Date(),
  updatedAt: new Date(),
};

type StoredNote = Omit<typeof sampleNote, "deletedAt"> & {
  deletedAt: Date | null;
};

type NoteWhere = {
  id: string;
  userId: string;
  deletedAt: null | { not: null };
};

type LifecycleActivity = {
  userId: string;
  noteId: string | null;
  type: "RESTORED" | "PERMANENTLY_DELETED";
  noteTitle: string;
};

interface LifecycleHarnessOptions {
  beforeRestoreUpdate?: (currentNote: StoredNote | null) => StoredNote | null;
  beforePermanentDelete?: (
    currentNote: StoredNote | null,
  ) => StoredNote | null;
}

const createLifecycleHarness = (
  initialNote: StoredNote | null,
  options: LifecycleHarnessOptions = {},
) => {
  let storedNote = initialNote ? { ...initialNote } : null;
  const activities: LifecycleActivity[] = [];
  const operations = {
    finds: [] as NoteWhere[],
    updates: [] as Array<{
      where: NoteWhere;
      data: { deletedAt: Date | null };
    }>,
    deletes: [] as NoteWhere[],
    activityCreates: [] as LifecycleActivity[],
  };

  const matches = (where: NoteWhere): boolean => {
    if (
      !storedNote ||
      storedNote.id !== where.id ||
      storedNote.userId !== where.userId
    ) {
      return false;
    }

    return where.deletedAt === null
      ? storedNote.deletedAt === null
      : storedNote.deletedAt !== null;
  };

  const transaction = {
    note: {
      findFirst: async ({ where }: { where: NoteWhere }) => {
        operations.finds.push(where);
        return matches(where) ? { ...storedNote! } : null;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: NoteWhere;
        data: { deletedAt: Date | null };
      }) => {
        operations.updates.push({ where, data });
        if (options.beforeRestoreUpdate) {
          storedNote = options.beforeRestoreUpdate(storedNote);
        }

        if (!matches(where) || !storedNote) {
          return { count: 0 };
        }

        storedNote = {
          ...storedNote,
          deletedAt: data.deletedAt,
        };
        return { count: 1 };
      },
      deleteMany: async ({ where }: { where: NoteWhere }) => {
        operations.deletes.push(where);
        if (options.beforePermanentDelete) {
          storedNote = options.beforePermanentDelete(storedNote);
        }

        if (!matches(where)) {
          return { count: 0 };
        }

        storedNote = null;
        return { count: 1 };
      },
    },
    noteActivity: {
      create: async ({ data }: { data: LifecycleActivity }) => {
        operations.activityCreates.push(data);
        activities.push(data);
        return data;
      },
    },
  };

  return {
    get note() {
      return storedNote;
    },
    activities,
    operations,
    transaction: transaction as unknown as Prisma.TransactionClient,
  };
};

describe("Note status service", () => {
  afterEach(() => {
    sinon.restore();
  });

  it("pins an active user note", async () => {
    const pinnedNote = {
      ...sampleNote,
      isPinned: true,
    };

    const repositoryStub = sinon
      .stub(noteRepository, "updatePinnedStatus")
      .resolves(pinnedNote);

    const result = await updateNotePinnedStatusForUser(userId, noteId, {
      isPinned: true,
    });

    expect(result.isPinned).to.equal(true);

    expect(repositoryStub.calledOnceWithExactly(noteId, userId, true)).to.equal(
      true,
    );
  });

  it("throws when pinning a missing note", async () => {
    sinon.stub(noteRepository, "updatePinnedStatus").resolves(null);

    try {
      await updateNotePinnedStatusForUser(userId, noteId, {
        isPinned: true,
      });

      expect.fail("Expected the service to throw");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);

      expect((error as AppError).code).to.equal("NOTE_NOT_FOUND");
    }
  });

  it("marks a note as favorite", async () => {
    const favoriteNote = {
      ...sampleNote,
      isFavorite: true,
    };

    sinon.stub(noteRepository, "updateFavoriteStatus").resolves(favoriteNote);

    const result = await updateNoteFavoriteStatusForUser(userId, noteId, {
      isFavorite: true,
    });

    expect(result.isFavorite).to.equal(true);
  });

  it("moves an active note to trash", async () => {
    const deleteStub = sinon
      .stub(noteRepository, "softDeleteByIdAndUserId")
      .resolves(sampleNote);

    await deleteNoteForUser(userId, noteId);

    expect(deleteStub.calledOnceWithExactly(noteId, userId)).to.equal(true);
  });

  it("restores a deleted note", async () => {
    sinon.stub(noteRepository, "restoreByIdAndUserId").resolves(sampleNote);

    const result = await restoreNoteForUser(userId, noteId);

    expect(result.id).to.equal(noteId);
  });

  it("returns real dashboard statistics", async () => {
    const expectedStats = {
      total: 8,
      pinned: 2,
      favorites: 3,
      deleted: 1,
      thisWeek: 4,
    };

    sinon.stub(noteRepository, "getStatsByUserId").resolves(expectedStats);

    const result = await getNoteStatsForUser(userId);

    expect(result).to.deep.equal(expectedStats);
  });

  it("sanitizes note content and creates an owned note", async () => {
    const repositoryStub = sinon.stub(noteRepository, "create").resolves({
      ...sampleNote,
      title: "Safe title",
      content: "<p>Hello <strong>world</strong></p>",
    });

    const result = await createNoteForUser(userId, {
      title: "  Safe title  ",
      content:
        "<p>Hello <strong onclick=\"alert(1)\">world</strong><script>alert(1)</script></p>",
    });

    expect(result.content).to.equal("<p>Hello <strong>world</strong></p>");
    expect(repositoryStub.calledOnce).to.equal(true);
  });

  it("accepts a title at the database limit after sanitization", async () => {
    const title = "x".repeat(200);
    const createStub = sinon.stub(noteRepository, "create").resolves({
      ...sampleNote,
      title,
    });

    await createNoteForUser(userId, {
      title,
      content: "<p>Content</p>",
    });

    expect(createStub.calledOnce).to.equal(true);
    expect(createStub.firstCall.args[0].title).to.equal(title);
  });

  it("rejects titles whose sanitized value exceeds the database limit", async () => {
    const createStub = sinon.stub(noteRepository, "create");

    try {
      await createNoteForUser(userId, {
        title: "&".repeat(200),
        content: "<p>Content</p>",
      });
      expect.fail("Expected sanitized title length to be checked");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).statusCode).to.equal(400);
      expect((error as AppError).code).to.equal("NOTE_TITLE_TOO_LONG");
      expect(createStub.called).to.equal(false);
    }
  });

  it("checks sanitized title length during updates as well", async () => {
    const updateStub = sinon.stub(noteRepository, "updateByIdAndUserId");

    try {
      await updateNoteForUser(userId, noteId, {
        title: "&".repeat(200),
      });
      expect.fail("Expected sanitized title length to be checked");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).statusCode).to.equal(400);
      expect((error as AppError).code).to.equal("NOTE_TITLE_TOO_LONG");
      expect(updateStub.called).to.equal(false);
    }
  });

  it("lists only the requesting user's notes", async () => {
    const findStub = sinon
      .stub(noteRepository, "findAllByUserId")
      .resolves([sampleNote]);

    const result = await getNotesForUser(userId);

    expect(result).to.deep.equal([sampleNote]);
    expect(findStub.calledOnceWithExactly(userId)).to.equal(true);
  });

  it("sanitizes updates and scopes them to the owning user", async () => {
    const updateStub = sinon
      .stub(noteRepository, "updateByIdAndUserId")
      .resolves({
        ...sampleNote,
        title: "Updated title",
        content: "<p>Updated <strong>content</strong></p>",
      });

    const result = await updateNoteForUser(userId, noteId, {
      title: " Updated title ",
      content:
        '<p>Updated <strong onclick="run()">content</strong><script>run()</script></p>',
    });

    expect(result.title).to.equal("Updated title");
    expect(result.content).to.equal("<p>Updated <strong>content</strong></p>");
    expect(updateStub.calledOnce).to.equal(true);
    expect(updateStub.firstCall.args).to.deep.equal([
      noteId,
      userId,
      {
        title: "Updated title",
        content: "<p>Updated <strong>content</strong></p>",
      },
    ]);
  });

  it("removes dangerous rich-text elements before storage", () => {
    const sanitized = sanitizeNoteContent(
      '<iframe src="https://evil.example"></iframe><p><a href="javascript:alert(1)">link</a></p>',
    );

    expect(sanitized).to.equal("<p><a>link</a></p>");
  });

  it("does not expose or update another user's note", async () => {
    sinon.stub(noteRepository, "findByIdAndUserId").resolves(null);
    sinon.stub(noteRepository, "updateByIdAndUserId").resolves(null);

    try {
      await getNoteForUser(
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
      );
      expect.fail("Expected cross-user note read to fail");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).code).to.equal("NOTE_NOT_FOUND");
    }

    try {
      await updateNoteForUser(
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
        { title: "Unauthorized title" },
      );
      expect.fail("Expected cross-user note update to fail");
    } catch (error) {
      expect(error).to.be.instanceOf(AppError);
      expect((error as AppError).code).to.equal("NOTE_NOT_FOUND");
    }
  });
});

describe("Note repository lifecycle transactions", () => {
  afterEach(() => {
    sinon.restore();
  });

  it("restores a trashed note and records RESTORED activity", async () => {
    const harness = createLifecycleHarness({
      ...sampleNote,
      deletedAt: new Date(),
    });

    const restoredNote = await restoreNoteInTransaction(
      harness.transaction,
      noteId,
      userId,
    );

    expect(restoredNote).not.to.equal(null);
    expect(restoredNote?.deletedAt).to.equal(null);
    expect(harness.note?.deletedAt).to.equal(null);
    expect(harness.operations.updates).to.deep.equal([
      {
        where: {
          id: noteId,
          userId,
          deletedAt: { not: null },
        },
        data: { deletedAt: null },
      },
    ]);
    expect(harness.operations.deletes).to.have.length(0);
    expect(harness.activities).to.deep.equal([
      {
        userId,
        noteId,
        type: "RESTORED",
        noteTitle: sampleNote.title,
      },
    ]);
  });

  it("returns null when the trashed note does not exist", async () => {
    const harness = createLifecycleHarness(null);

    const result = await restoreNoteInTransaction(
      harness.transaction,
      noteId,
      userId,
    );

    expect(result).to.equal(null);
    expect(harness.operations.updates).to.have.length(0);
    expect(harness.activities).to.have.length(0);
  });

  it("does not restore a note owned by another user", async () => {
    const harness = createLifecycleHarness({
      ...sampleNote,
      userId: "33333333-3333-4333-8333-333333333333",
      deletedAt: new Date(),
    });

    const result = await restoreNoteInTransaction(
      harness.transaction,
      noteId,
      userId,
    );

    expect(result).to.equal(null);
    expect(harness.operations.updates).to.have.length(0);
    expect(harness.activities).to.have.length(0);
  });

  it("does not restore a note that another request already restored", async () => {
    const harness = createLifecycleHarness(
      {
        ...sampleNote,
        deletedAt: new Date(),
      },
      {
        beforeRestoreUpdate: (currentNote) =>
          currentNote ? { ...currentNote, deletedAt: null } : null,
      },
    );

    const result = await restoreNoteInTransaction(
      harness.transaction,
      noteId,
      userId,
    );

    expect(result).to.equal(null);
    expect(harness.note?.deletedAt).to.equal(null);
    expect(harness.activities).to.have.length(0);
  });

  it("permanently deletes a trashed note and records its title", async () => {
    const harness = createLifecycleHarness({
      ...sampleNote,
      deletedAt: new Date(),
    });

    const deletedNote = await permanentlyDeleteNoteInTransaction(
      harness.transaction,
      noteId,
      userId,
    );

    expect(deletedNote?.id).to.equal(noteId);
    expect(harness.note).to.equal(null);
    expect(harness.operations.deletes).to.deep.equal([
      {
        id: noteId,
        userId,
        deletedAt: { not: null },
      },
    ]);
    expect(harness.activities).to.deep.equal([
      {
        userId,
        noteId: null,
        type: "PERMANENTLY_DELETED",
        noteTitle: sampleNote.title,
      },
    ]);
  });

  it("does not permanently delete an active note", async () => {
    const harness = createLifecycleHarness(sampleNote);

    const result = await permanentlyDeleteNoteInTransaction(
      harness.transaction,
      noteId,
      userId,
    );

    expect(result).to.equal(null);
    expect(harness.note?.deletedAt).to.equal(null);
    expect(harness.operations.deletes).to.have.length(0);
    expect(harness.activities).to.have.length(0);
  });

  it("does not permanently delete another user's trashed note", async () => {
    const harness = createLifecycleHarness({
      ...sampleNote,
      userId: "33333333-3333-4333-8333-333333333333",
      deletedAt: new Date(),
    });

    const result = await permanentlyDeleteNoteInTransaction(
      harness.transaction,
      noteId,
      userId,
    );

    expect(result).to.equal(null);
    expect(harness.note?.userId).not.to.equal(userId);
    expect(harness.operations.deletes).to.have.length(0);
    expect(harness.activities).to.have.length(0);
  });

  it("does not delete a note restored by a concurrent request", async () => {
    const harness = createLifecycleHarness(
      {
        ...sampleNote,
        deletedAt: new Date(),
      },
      {
        beforePermanentDelete: (currentNote) =>
          currentNote ? { ...currentNote, deletedAt: null } : null,
      },
    );

    const result = await permanentlyDeleteNoteInTransaction(
      harness.transaction,
      noteId,
      userId,
    );

    expect(result).to.equal(null);
    expect(harness.note?.deletedAt).to.equal(null);
    expect(harness.activities).to.have.length(0);
  });

  it("does not record activity when another request already deleted the note", async () => {
    const harness = createLifecycleHarness(
      {
        ...sampleNote,
        deletedAt: new Date(),
      },
      {
        beforePermanentDelete: () => null,
      },
    );

    const result = await permanentlyDeleteNoteInTransaction(
      harness.transaction,
      noteId,
      userId,
    );

    expect(result).to.equal(null);
    expect(harness.note).to.equal(null);
    expect(harness.activities).to.have.length(0);
  });
});
