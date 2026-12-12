import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./modules.js";

const app = await NestFactory.create(AppModule);
app.setGlobalPrefix("api/v1");
app.use((_request: Request, response: Response, next: NextFunction) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  next();
});
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 4000), process.env.API_HOST ?? "127.0.0.1");
