// Import this first from sentry instrument!
// Now import other modules
import { HttpStatus, router } from '@api/routes/index.router';
import { buildLicenseRouter } from '@api/routes/license.router';
import { eventManager, prismaRepository, providerFiles, waMonitor } from '@api/server.module';
import { Auth, configService, Cors, HttpServer, Sentry as SentryConfig, Webhook } from '@config/env.config';
import { onUnexpectedError } from '@config/error.config';
import { Logger } from '@config/logger.config';
import { ROOT_DIR } from '@config/path.config';
import { gateMiddleware, initializeRuntime, shutdown, startHeartbeat } from '@licensing/runtime';
import { setDB } from '@licensing/store';
import { isCorsOriginAllowed } from '@utils/corsOrigin';
import { setupSentryExpressErrorHandler } from '@utils/instrumentSentry';
import { ServerUP } from '@utils/server-up';
import axios from 'axios';
import compression from 'compression';
import cors from 'cors';
import express, { json, NextFunction, Request, Response, urlencoded } from 'express';
import { join } from 'path';

async function initWA() {
  await waMonitor.loadInstance();
}

async function bootstrap() {
  const logger = new Logger('SERVER');
  const app = express();
  const httpServer = configService.get<HttpServer>('SERVER');

  if (providerFiles) {
    await providerFiles.onModuleInit();
    logger.info('Provider:Files - ON');
  }

  // Reuse the single PrismaRepository pool exported by server.module
  await prismaRepository.onModuleInit();

  // Lightweight liveness probe — registered BEFORE licensing gate and telemetry so PaaS
  // healthchecks (Northflank, Render, Fly.io, Railway, K8s) never trigger external calls or 503 loops.
  app.get('/health', (_req: Request, res: Response) => {
    res.status(HttpStatus.OK).json({
      status: 'ok',
      uptime: Math.floor(process.uptime()),
    });
  });

  // Licensing — must be initialized after Prisma is connected and BEFORE any
  // business router is registered. The gate middleware sits in front of routes
  // and returns 503 LICENSE_REQUIRED if the license is not active yet.
  setDB(prismaRepository);
  const licensingRC = await initializeRuntime({
    tier: 'evolution-api',
    version: process.env.npm_package_version || 'unknown',
    globalApiKey: configService.get<Auth>('AUTHENTICATION').API_KEY.KEY,
  });
  const startedAt = new Date();

  app.use(
    cors({
      origin(requestOrigin, callback) {
        const { ORIGIN } = configService.get<Cors>('CORS');
        if (isCorsOriginAllowed(ORIGIN, requestOrigin)) {
          return callback(null, true);
        }
        return callback(new Error('Not allowed by CORS'));
      },
      methods: [...configService.get<Cors>('CORS').METHODS],
      credentials: configService.get<Cors>('CORS').CREDENTIALS,
    }),
    urlencoded({ extended: true, limit: httpServer.BODY_LIMIT }),
    json({
      limit: httpServer.BODY_LIMIT,
      verify: (req: any, _res, buf) => {
        // Capture raw body ONLY for EvoHub HMAC signature verification to avoid doubling RAM on all JSON requests.
        if (req.url && req.url.startsWith('/evohub')) {
          req.rawBody = buf;
        }
      },
    }),
    compression({ threshold: 1024, level: 4 }),
  );

  app.set('view engine', 'hbs');
  app.set('views', join(ROOT_DIR, 'views'));
  app.use(express.static(join(ROOT_DIR, 'public')));

  app.use('/store', express.static(join(ROOT_DIR, 'store')));

  // Licensing — public routes (always work) and gate middleware (blocks rest).
  app.use('/license', buildLicenseRouter(licensingRC));
  app.use(gateMiddleware(licensingRC));

  app.use('/', router);

  const sentryConfig = configService.get<SentryConfig>('SENTRY');
  if (sentryConfig.DSN) {
    logger.info('Sentry - ON');
    // Registered after all routes and BEFORE custom error-handling middlewares
    setupSentryExpressErrorHandler(app);
  }

  app.use(
    (err: Error, req: Request, res: Response, next: NextFunction) => {
      if (err) {
        const webhook = configService.get<Webhook>('WEBHOOK');

        if (webhook.EVENTS.ERRORS_WEBHOOK && webhook.EVENTS.ERRORS_WEBHOOK != '' && webhook.EVENTS.ERRORS) {
          const tzoffset = new Date().getTimezoneOffset() * 60000; //offset in milliseconds
          const localISOTime = new Date(Date.now() - tzoffset).toISOString();
          const now = localISOTime;
          const globalApiKey = configService.get<Auth>('AUTHENTICATION').API_KEY.KEY;
          const serverUrl = configService.get<HttpServer>('SERVER').URL;

          const errorData = {
            event: 'error',
            data: {
              error: err['error'] || 'Internal Server Error',
              message: err['message'] || 'Internal Server Error',
              status: err['status'] || 500,
              response: {
                message: err['message'] || 'Internal Server Error',
              },
            },
            date_time: now,
            api_key: globalApiKey,
            server_url: serverUrl,
          };

          logger.error(errorData);

          const baseURL = webhook.EVENTS.ERRORS_WEBHOOK;
          const httpService = axios.create({ baseURL, timeout: 5000 });

          httpService.post('', errorData).catch(() => {});
        }

        return res.status(err['status'] || 500).json({
          status: err['status'] || 500,
          error: err['error'] || 'Internal Server Error',
          response: {
            message: err['message'] || 'Internal Server Error',
          },
        });
      }

      next();
    },
    (req: Request, res: Response, next: NextFunction) => {
      const { method, url } = req;

      res.status(HttpStatus.NOT_FOUND).json({
        status: HttpStatus.NOT_FOUND,
        error: 'Not Found',
        response: {
          message: [`Cannot ${method.toUpperCase()} ${url}`],
        },
      });

      next();
    },
  );

  ServerUP.app = app;
  let server = ServerUP[httpServer.TYPE];

  if (!server) {
    logger.warn('SSL cert load failed — falling back to HTTP.');
    logger.info("Ensure 'SSL_CONF_PRIVKEY' and 'SSL_CONF_FULLCHAIN' env vars point to valid certificate files.");

    httpServer.TYPE = 'http';
    server = ServerUP[httpServer.TYPE];
  }

  // Outlive the idle timeout of pooled clients and proxies, so they close idle sockets first and never reuse one
  // as Node closes it (ECONNRESET). headersTimeout must stay above keepAliveTimeout.
  server.keepAliveTimeout = httpServer.KEEPALIVE_TIMEOUT;
  server.headersTimeout = httpServer.KEEPALIVE_TIMEOUT + 1000;

  eventManager.init(server);

  server.listen(httpServer.PORT, httpServer.HOST, () =>
    logger.log(`${httpServer.TYPE.toUpperCase()} - ON: ${httpServer.HOST}:${httpServer.PORT}`),
  );

  // Start licensing heartbeat (30 min) — fire-and-forget.
  startHeartbeat(licensingRC, startedAt);

  // Full graceful shutdown for Docker / PaaS (Northflank, Render, Fly.io, Railway, K8s) & local environments.
  let isShuttingDown = false;
  const onSignal = async (signal: string) => {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;
    logger.info(`Received ${signal} — starting graceful shutdown...`);

    const forceExitTimer = setTimeout(() => {
      logger.warn('Graceful shutdown timed out after 15s — forcing exit');
      process.exit(1);
    }, 15000);
    forceExitTimer.unref();

    try {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });

      const instances = Object.values(waMonitor.waInstances || {});
      await Promise.allSettled(
        instances.map((inst: any) => (typeof inst?.destroy === 'function' ? inst.destroy() : Promise.resolve())),
      );

      await Promise.allSettled([prismaRepository.onModuleDestroy(), shutdown(licensingRC)]);
    } catch (error) {
      logger.error(`Error during graceful shutdown: ${error}`);
    } finally {
      clearTimeout(forceExitTimer);
      process.exit(0);
    }
  };
  process.on('SIGTERM', () => onSignal('SIGTERM'));
  process.on('SIGINT', () => onSignal('SIGINT'));

  initWA().catch((error) => {
    logger.error('Error loading instances: ' + error);
  });

  onUnexpectedError();
}

bootstrap();
