import { once } from "node:events";
import type { Server } from "node:http";

import { logger } from "./lib/logger.js";

interface ServerLifecycleDependencies {
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  listen: () => Server;
  port: number;
  environment: string;
  setExitCode?: (code: number) => void;
}

export const createServerLifecycle = ({
  connect,
  disconnect,
  listen,
  port,
  environment,
  setExitCode = (code) => {
    process.exitCode = code;
  },
}: ServerLifecycleDependencies) => {
  let server: Server | undefined;
  let isShuttingDown = false;
  let startupFailed = false;
  let startupTask: Promise<void> | undefined;
  let shutdownTask: Promise<void> | undefined;
  let disconnectTask: Promise<void> | undefined;
  let listeningTask: Promise<void> | undefined;

  const closeHttpServer = async (): Promise<void> => {
    if (!server) {
      return;
    }

    if (!server.listening) {
      if (!listeningTask) {
        return;
      }

      try {
        await listeningTask;
      } catch {
        return;
      }
    }

    if (!server.listening) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      server?.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
  };

  const disconnectDatabase = (): Promise<void> => {
    disconnectTask ??= disconnect();
    return disconnectTask;
  };

  const start = (): Promise<void> => {
    if (startupTask) {
      return startupTask;
    }

    startupTask = (async () => {
      try {
        await connect();
        logger.info("PostgreSQL connection established");

        if (isShuttingDown) {
          return;
        }

        server = listen();
        listeningTask = once(server, "listening").then(() => undefined);
        await listeningTask;

        if (isShuttingDown) {
          await closeHttpServer();
          return;
        }

        logger.info(
          {
            port,
            environment,
          },
          "Notes App API server started",
        );
      } catch (error) {
        startupFailed = true;
        logger.fatal(
          {
            err: error,
            port,
          },
          "Application startup failed",
        );

        try {
          await closeHttpServer();
        } catch (closeError) {
          logger.error(
            {
              err: closeError,
            },
            "Failed to close HTTP server after startup error",
          );
        }

        try {
          await disconnectDatabase();
        } catch (disconnectError) {
          logger.error(
            {
              err: disconnectError,
            },
            "Failed to disconnect from PostgreSQL after startup error",
          );
        }

        setExitCode(1);
      }
    })();

    return startupTask;
  };

  const shutdown = (signal: string): Promise<void> => {
    if (shutdownTask) {
      return shutdownTask;
    }

    isShuttingDown = true;
    logger.info(
      {
        signal,
      },
      "Application shutdown started",
    );

    shutdownTask = (async () => {
      try {
        await startupTask;
        await closeHttpServer();
        await disconnectDatabase();
        logger.info("Application shutdown completed");
        setExitCode(startupFailed ? 1 : 0);
      } catch (error) {
        logger.error(
          {
            err: error,
          },
          "Application shutdown failed",
        );
        setExitCode(1);
      }
    })();

    return shutdownTask;
  };

  return {
    start,
    shutdown,
  };
};
