import { expect } from "chai";
import { describe, it } from "mocha";
import type { Request, Response } from "express";

import { globalErrorHandler } from "../../../common/middleware/error.middleware.js";

describe("Global error handler", () => {
  it("maps malformed JSON to 400", () => {
    let statusCode = 0;
    let body: unknown;
    const response = {
      getHeader: () => "audit-request",
      status: (value: number) => {
        statusCode = value;
        return response;
      },
      json: (value: unknown) => {
        body = value;
        return response;
      },
    } as unknown as Response;
    const request = {
      method: "POST",
      originalUrl: "/api/v1/notes",
    } as unknown as Request;

    globalErrorHandler(
      { type: "entity.parse.failed" } as unknown,
      request,
      response,
      () => undefined,
    );

    expect(statusCode).to.equal(400);
    expect(body).to.include({ code: "INVALID_JSON", success: false });
  });

  it("maps oversized JSON to 413", () => {
    let statusCode = 0;
    const response = {
      getHeader: () => "audit-request",
      status: (value: number) => {
        statusCode = value;
        return response;
      },
      json: () => response,
    } as unknown as Response;
    const request = {
      method: "POST",
      originalUrl: "/api/v1/notes",
    } as unknown as Request;

    globalErrorHandler(
      { type: "entity.too.large" } as unknown,
      request,
      response,
      () => undefined,
    );

    expect(statusCode).to.equal(413);
  });
});
