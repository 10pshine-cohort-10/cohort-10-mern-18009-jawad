import { app } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./lib/prisma.js";
import { createServerLifecycle } from "./server-lifecycle.js";

const serverLifecycle = createServerLifecycle({
  connect: () => prisma.$connect(),
  disconnect: () => prisma.$disconnect(),
  listen: () => app.listen(env.PORT),
  port: env.PORT,
  environment: env.NODE_ENV,
});

process.once("SIGINT", () => {
  void serverLifecycle.shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void serverLifecycle.shutdown("SIGTERM");
});

void serverLifecycle.start();
