import { Router } from "express";
import { TokenCheckAddressSchema, TokenCheckRequestSchema } from "@xauconnect/utils";
import { env } from "../config.js";
import { ApiError, asyncHandler, validate } from "../middleware/error.js";
import { rateLimit } from "../middleware/rate-limit.js";
import { runTokenCheck, tokenCheckMint } from "../services/token-check/service.js";

export const tokenCheckRouter = Router();

tokenCheckRouter.use((_req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (!env.TOKEN_CHECK_ENABLED) return next(new ApiError(503, "Token Check is currently unavailable.", "TOKEN_CHECK_DISABLED"));
  next();
});

tokenCheckRouter.post(
  "/solana/report",
  rateLimit({ prefix: "token-check-report", limit: 20, windowSeconds: 60 }),
  asyncHandler(async (req, res) => {
    res.json(await runTokenCheck(validate(TokenCheckRequestSchema, req.body)));
  }),
);

tokenCheckRouter.get(
  "/solana/mints/:mint",
  rateLimit({ prefix: "token-check-mint", limit: 30, windowSeconds: 60 }),
  asyncHandler(async (req, res) => {
    res.json(await tokenCheckMint(validate(TokenCheckAddressSchema, req.params.mint)));
  }),
);
