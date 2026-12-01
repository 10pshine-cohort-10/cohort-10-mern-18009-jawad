import { expect } from "chai";
import { describe, it } from "mocha";

import { createMailerOptions } from "../../../lib/mailer.js";

describe("SMTP transport TLS configuration", () => {
  it("requires STARTTLS for non-implicit-TLS SMTP configurations", () => {
    const options = createMailerOptions({
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: 587,
      SMTP_SECURE: false,
      SMTP_USER: "test@example.test",
      SMTP_PASS: "test-only-placeholder",
    });

    expect(options.secure).to.equal(false);
    expect(options.requireTLS).to.equal(true);
    expect(options.auth).to.deep.equal({
      user: "test@example.test",
      pass: "test-only-placeholder",
    });
  });

  it("preserves implicit TLS without requiring STARTTLS", () => {
    const options = createMailerOptions({
      SMTP_HOST: "smtp.example.test",
      SMTP_PORT: 465,
      SMTP_SECURE: true,
      SMTP_USER: "test@example.test",
      SMTP_PASS: "test-only-placeholder",
    });

    expect(options.secure).to.equal(true);
    expect(options).not.to.have.property("requireTLS");
  });
});
