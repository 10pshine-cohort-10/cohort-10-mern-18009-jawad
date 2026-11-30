import { expect } from "chai";
import { afterEach, describe, it } from "mocha";
import sinon from "sinon";

import { AppError } from "../../../common/errors/app-error.js";
import { noteRepository } from "../../../modules/notes/note.repository.js";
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
