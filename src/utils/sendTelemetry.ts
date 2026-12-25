import { configService, Telemetry } from '@config/env.config';
import { ROOT_DIR } from '@config/path.config';
import axios from 'axios';
import fs from 'fs';
import path from 'path';

let apiVersion = 'unknown';
try {
  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  apiVersion = `${packageJson.version}`;
} catch {
  apiVersion = process.env.npm_package_version || 'unknown';
}

export interface TelemetryData {
  route: string;
  apiVersion: string;
  timestamp: Date;
}

export const sendTelemetry = async (route: string): Promise<void> => {
  const telemetryConfig = configService.get<Telemetry>('TELEMETRY');

  if (!telemetryConfig.ENABLED) {
    return;
  }

  if (route === '/' || route === '/health') {
    return;
  }

  const telemetry: TelemetryData = {
    route,
    apiVersion,
    timestamp: new Date(),
  };

  const url =
    telemetryConfig.URL && telemetryConfig.URL !== '' ? telemetryConfig.URL : 'https://log.evolution-api.com/telemetry';

  axios
    .post(url, telemetry, { timeout: 2000 })
    .then(() => {})
    .catch(() => {});
};
