import { expect } from "chai";
import { describe, it } from "mocha";
import pino from "pino";
import { Writable } from "node:stream";

import {
  loggerRedactionOptions,
  loggerRedactionPaths,
} from "../../../lib/logger.js";

describe("Logger redaction", () => {
  it("redacts sensitive values from serialized log output", async () => {
    const chunks: string[] = [];
    const destination = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });
    const testLogger = pino(
      {
        redact: loggerRedactionOptions,
      },
      destination,
    );

    testLogger.info(
      {
        password: "password-secret",
        otp: "otp-secret",
        accessToken: "access-token-secret",
        req: {
          headers: {
            authorization: "authorization-secret",
            cookie: "cookie-secret",
          },
        },
        smtp: {
          pass: "smtp-secret",
        },
        provider: {
          api_secret: "provider-secret",
        },
        database: {
          connectionString: "database-secret",
        },
      },
      "redaction test",
    );

    await new Promise<void>((resolve, reject) => {
      testLogger.flush((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });

    const output = chunks.join("");
    const record = JSON.parse(output) as Record<string, unknown>;

    for (const secret of [
      "password-secret",
      "otp-secret",
      "access-token-secret",
      "authorization-secret",
      "cookie-secret",
      "smtp-secret",
      "provider-secret",
      "database-secret",
    ]) {
      expect(output).not.to.contain(secret);
    }

    expect(record.password).to.equal("[REDACTED]");
    expect(record.otp).to.equal("[REDACTED]");
    expect(record.accessToken).to.equal("[REDACTED]");
  });

  it("includes nested auth and provider credentials in its redaction paths", () => {
    expect(loggerRedactionPaths).to.include("password");
    expect(loggerRedactionPaths).to.include("otp");
    expect(loggerRedactionPaths).to.include("resetToken");
    expect(loggerRedactionPaths).to.include("accessToken");
    expect(loggerRedactionPaths).to.include("*.pass");
    expect(loggerRedactionPaths).to.include("*.api_secret");
    expect(loggerRedactionPaths).to.include("req.headers.authorization");
    expect(loggerRedactionPaths).to.include("req.headers.cookie");
  });
});
