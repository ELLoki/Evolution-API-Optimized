import { configService, Sentry as SentryConfig } from '@config/env.config';
import type { Express } from 'express';

const sentryConfig = configService.get<SentryConfig>('SENTRY');

let sentryModule: typeof import('@sentry/node') | null = null;

if (sentryConfig.DSN) {
  // Lazy-load @sentry/node only when DSN is configured to save ~35-60MB RSS at boot
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  sentryModule = require('@sentry/node') as typeof import('@sentry/node');
  sentryModule.init({
    dsn: sentryConfig.DSN,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: sentryConfig.TRACES_SAMPLE_RATE,
    profilesSampleRate: sentryConfig.PROFILES_SAMPLE_RATE,
  });
}

export function setupSentryExpressErrorHandler(app: Express): void {
  if (sentryModule && sentryConfig.DSN) {
    sentryModule.setupExpressErrorHandler(app);
  }
}
