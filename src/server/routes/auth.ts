import type { FastifyInstance } from "fastify";
import { loginSchema } from "../../shared/validation.js";
import type { AuthStatusResponse } from "../../shared/types.js";
import {
  clearSessionCookie,
  isAdminSessionValid,
  setSessionCookie,
  verifyAdminPassword,
  type AuthGuards,
} from "../security/auth.js";

export type AuthRouteOptions = {
  adminPassword: string;
  publicOrigin?: string;
  guards: AuthGuards;
};

export function registerAuthRoutes(
  app: FastifyInstance,
  options: AuthRouteOptions,
): void {
  app.post(
    "/api/auth/login",
    {
      config: {
        rateLimit: {
          max: 5,
          timeWindow: "15 minutes",
        },
      },
    },
    async (request, reply) => {
      const body = loginSchema.parse(request.body);
      if (!verifyAdminPassword(body.password, options.adminPassword)) {
        return reply.code(401).send({ error: "Incorrect password" });
      }
      setSessionCookie(request, reply, options.publicOrigin);
      return { ok: true };
    },
  );

  app.get("/api/auth/me", async (request): Promise<AuthStatusResponse> => ({
    authenticated: isAdminSessionValid(request),
  }));

  app.post(
    "/api/auth/logout",
    { preHandler: options.guards.requireAdmin },
    async (request, reply) => {
      clearSessionCookie(request, reply, options.publicOrigin);
      return reply.send({ ok: true });
    },
  );
}
