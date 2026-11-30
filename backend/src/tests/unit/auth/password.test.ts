import { expect } from "chai";
import { describe, it } from "mocha";

import {
  hashPassword,
  verifyPassword,
} from "../../../common/utils/password.js";

describe("Password hashing", () => {
  it("creates a bcrypt hash and verifies the original password", async () => {
    const password = "SecurePass!123";
    const hash = await hashPassword(password);

    expect(hash).to.match(/^\$2[aby]\$/);
    expect(await verifyPassword(password, hash)).to.equal(true);
  });

  it("rejects a different password", async () => {
    const hash = await hashPassword("SecurePass!123");

    expect(await verifyPassword("WrongPass!123", hash)).to.equal(false);
  });
});
