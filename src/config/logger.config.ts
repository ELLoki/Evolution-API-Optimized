import dayjs from 'dayjs';
import fs from 'fs';
import path from 'path';

import { configService, Log } from './env.config';
import { ROOT_DIR } from './path.config';

let packageVersion = 'unknown';
try {
  const packageJson = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'));
  packageVersion = packageJson.version || 'unknown';
} catch {
  packageVersion = process.env.npm_package_version || 'unknown';
}

const formatDateLog = (timestamp: number) =>
  dayjs(timestamp)
    .toDate()
    .toString()
    .replace(/\sGMT.+/, '');

enum Color {
  LOG = '\x1b[32m',
  INFO = '\x1b[34m',
  WARN = '\x1b[33m',
  ERROR = '\x1b[31m',
  DEBUG = '\x1b[36m',
  VERBOSE = '\x1b[37m',
  DARK = '\x1b[30m',
}

enum Command {
  RESET = '\x1b[0m',
  BRIGHT = '\x1b[1m',
  UNDERSCORE = '\x1b[4m',
}

enum Level {
  LOG = Color.LOG + '%s' + Command.RESET,
  DARK = Color.DARK + '%s' + Command.RESET,
  INFO = Color.INFO + '%s' + Command.RESET,
  WARN = Color.WARN + '%s' + Command.RESET,
  ERROR = Color.ERROR + '%s' + Command.RESET,
  DEBUG = Color.DEBUG + '%s' + Command.RESET,
  VERBOSE = Color.VERBOSE + '%s' + Command.RESET,
}

enum Type {
  LOG = 'LOG',
  WARN = 'WARN',
  INFO = 'INFO',
  DARK = 'DARK',
  ERROR = 'ERROR',
  DEBUG = 'DEBUG',
  VERBOSE = 'VERBOSE',
}

enum Background {
  LOG = '\x1b[42m',
  INFO = '\x1b[44m',
  WARN = '\x1b[43m',
  DARK = '\x1b[40m',
  ERROR = '\x1b[41m',
  DEBUG = '\x1b[46m',
  VERBOSE = '\x1b[47m',
}

export class Logger {
  private readonly configService = configService;
  private context: string;
  private cachedLevelRef: unknown = null;
  private cachedLevels: Set<Type> = new Set();

  constructor(context = 'Logger') {
    this.context = context;
  }

  private instance = null;

  public setContext(value: string) {
    this.context = value;
  }

  public setInstance(value: string) {
    this.instance = value;
  }

  private isLevelEnabled(type: Type): boolean {
    const logConfig = this.configService.get<Log>('LOG');
    if (this.cachedLevelRef !== logConfig.LEVEL) {
      this.cachedLevelRef = logConfig.LEVEL;
      this.cachedLevels = new Set(logConfig.LEVEL.map((level) => Type[level]));
    }
    return this.cachedLevels.has(type);
  }

  private console(value: any, type: Type) {
    if (!this.isLevelEnabled(type)) {
      return;
    }

    const typeValue = typeof value;
    if (this.configService.get<Log>('LOG').COLOR) {
      console.log(
        /*Command.UNDERSCORE +*/ Command.BRIGHT + Level[type],
        '[Evolution API]',
        Command.BRIGHT + Color[type],
        this.instance ? `[${this.instance}]` : '',
        Command.BRIGHT + Color[type],
        `v${packageVersion}`,
        Command.BRIGHT + Color[type],
        process.pid.toString(),
        Command.RESET,
        Command.BRIGHT + Color[type],
        '-',
        Command.BRIGHT + Color.VERBOSE,
        `${formatDateLog(Date.now())}  `,
        Command.RESET,
        Color[type] + Background[type] + Command.BRIGHT,
        `${type} ` + Command.RESET,
        Color.WARN + Command.BRIGHT,
        `[${this.context}]` + Command.RESET,
        Color[type] + Command.BRIGHT,
        `[${typeValue}]` + Command.RESET,
        Color[type],
        typeValue !== 'object' ? value : '',
        Command.RESET,
      );
      typeValue === 'object' ? console.log(/*Level.DARK,*/ value, '\n') : '';
    } else {
      console.log(
        '[Evolution API]',
        this.instance ? `[${this.instance}]` : '',
        process.pid.toString(),
        '-',
        `${formatDateLog(Date.now())}  `,
        `${type} `,
        `[${this.context}]`,
        `[${typeValue}]`,
        value,
      );
    }
  }

  public log(value: any) {
    this.console(value, Type.LOG);
  }

  public info(value: any) {
    this.console(value, Type.INFO);
  }

  public warn(value: any) {
    this.console(value, Type.WARN);
  }

  public error(value: any) {
    this.console(value, Type.ERROR);
  }

  public verbose(value: any) {
    this.console(value, Type.VERBOSE);
  }

  public debug(value: any) {
    this.console(value, Type.DEBUG);
  }

  public dark(value: any) {
    this.console(value, Type.DARK);
  }
}
