import { expect } from "chai";
import { describe, it } from "mocha";
import { createServer, type Server } from "node:http";

import { createServerLifecycle } from "../../server-lifecycle.js";

const deferred = <T>() => {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });

  return {
    promise,
    resolve,
  };
};

describe("server lifecycle", () => {
  it("does not start a listener when shutdown begins during database connection", async () => {
    const connection = deferred<void>();
    let listenCalls = 0;
    let disconnectCalls = 0;
    const exitCodes: number[] = [];

    const lifecycle = createServerLifecycle({
      connect: () => connection.promise,
      disconnect: async () => {
        disconnectCalls += 1;
      },
      listen: () => {
        listenCalls += 1;
        return createServer();
      },
      port: 5000,
      environment: "test",
      setExitCode: (code) => exitCodes.push(code),
    });

    const startup = lifecycle.start();
    const shutdown = lifecycle.shutdown("SIGTERM");
    connection.resolve();

    await Promise.all([startup, shutdown]);

    expect(listenCalls).to.equal(0);
    expect(disconnectCalls).to.equal(1);
    expect(exitCodes).to.deep.equal([0]);
  });

  it("closes a normally started listener and disconnects once for repeated signals", async () => {
    let httpServer: Server | undefined;
    let disconnectCalls = 0;
    const exitCodes: number[] = [];

    const lifecycle = createServerLifecycle({
      connect: async () => undefined,
      disconnect: async () => {
        disconnectCalls += 1;
      },
      listen: () => {
        httpServer = createServer();
        return httpServer.listen(0, "127.0.0.1");
      },
      port: 0,
      environment: "test",
      setExitCode: (code) => exitCodes.push(code),
    });

    await lifecycle.start();
    expect(httpServer?.listening).to.equal(true);

    const firstShutdown = lifecycle.shutdown("SIGINT");
    const repeatedShutdown = lifecycle.shutdown("SIGTERM");
    expect(repeatedShutdown).to.equal(firstShutdown);
    await firstShutdown;

    expect(httpServer?.listening).to.equal(false);
    expect(disconnectCalls).to.equal(1);
    expect(exitCodes).to.deep.equal([0]);
  });
});
