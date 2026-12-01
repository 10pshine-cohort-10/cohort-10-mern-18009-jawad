import { expect } from "chai";
import { afterEach, describe, it } from "mocha";
import type { Request, Response } from "express";
import sinon from "sinon";

import { authenticate } from "../../../common/middleware/authenticate.middleware.js";
import { AppError } from "../../../common/errors/app-error.js";
import { createAccessToken } from "../../../common/utils/jwt.js";
import { env } from "../../../config/env.js";
import { authRepository } from "../../../modules/auth/auth.repository.js";

describe("Authenticate middleware", () => {
  afterEach(() => {
    sinon.restore();
  });

  it("accepts a valid signed access cookie with a current token version", async () => {
    sinon
      .stub(authRepository, "findAuthTokenVersionByUserId")
      .resolves({ tokenVersion: 0 });
    const request = {
      cookies: {
        [env.COOKIE_NAME]: createAccessToken(
          "11111111-1111-4111-8111-111111111111",
        ),
      },
    } as unknown as Request;
    const response = {} as Response;
    let nextCalled = false;

    await authenticate(request, response, () => {
      nextCalled = true;
    });

    expect(nextCalled).to.equal(true);
    expect(request.auth?.userId).to.equal(
      "11111111-1111-4111-8111-111111111111",
    );
  });

  it("rejects a missing access cookie", async () => {
    const request = {
      cookies: {},
    } as unknown as Request;
    let clearedCookie = false;
    const response = {
      clearCookie: () => {
        clearedCookie = true;
      },
    } as unknown as Response;
    let receivedError: unknown;

    await authenticate(request, response, (error) => {
      receivedError = error;
    });

    expect(clearedCookie).to.equal(true);
    expect(receivedError).to.be.instanceOf(AppError);
    expect((receivedError as AppError).code).to.equal(
      "AUTHENTICATION_REQUIRED",
    );
  });

  it("rejects and clears a token invalidated by a password reset", async () => {
    sinon
      .stub(authRepository, "findAuthTokenVersionByUserId")
      .resolves({ tokenVersion: 1 });
    const request = {
      cookies: {
        [env.COOKIE_NAME]: createAccessToken(
          "11111111-1111-4111-8111-111111111111",
          0,
        ),
      },
    } as unknown as Request;
    let clearedCookie = false;
    let receivedError: unknown;
    const response = {
      clearCookie: () => {
        clearedCookie = true;
      },
    } as unknown as Response;

    await authenticate(request, response, (error) => {
      receivedError = error;
    });

    expect(clearedCookie).to.equal(true);
    expect(receivedError).to.be.instanceOf(AppError);
  });
});
