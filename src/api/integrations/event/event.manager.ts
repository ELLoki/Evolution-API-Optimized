import type { KafkaController } from '@api/integrations/event/kafka/kafka.controller';
import type { NatsController } from '@api/integrations/event/nats/nats.controller';
import type { PusherController } from '@api/integrations/event/pusher/pusher.controller';
import type { RabbitmqController } from '@api/integrations/event/rabbitmq/rabbitmq.controller';
import type { SqsController } from '@api/integrations/event/sqs/sqs.controller';
import { WebhookController } from '@api/integrations/event/webhook/webhook.controller';
import type { WebsocketController } from '@api/integrations/event/websocket/websocket.controller';
import { PrismaRepository } from '@api/repository/repository.service';
import { WAMonitoringService } from '@api/services/monitor.service';
import { configService, Kafka, Nats, Pusher, Rabbitmq, Sqs, Websocket } from '@config/env.config';
import { Server } from 'http';

import { EventController } from './event.controller';

class DisabledEventController extends EventController {
  constructor(prismaRepository: PrismaRepository, waMonitor: WAMonitoringService, name: string) {
    super(prismaRepository, waMonitor, false, name);
  }

  public init(): void {
    // no-op when broker is disabled
  }

  public async emit(): Promise<void> {
    // no-op when broker is disabled
  }
}

export class EventManager {
  private prismaRepository: PrismaRepository;
  private waMonitor: WAMonitoringService;
  private websocketController: WebsocketController;
  private webhookController: WebhookController;
  private rabbitmqController: RabbitmqController;
  private natsController: NatsController;
  private sqsController: SqsController;
  private pusherController: PusherController;
  private kafkaController: KafkaController;

  constructor(prismaRepository: PrismaRepository, waMonitor: WAMonitoringService) {
    this.prisma = prismaRepository;
    this.monitor = waMonitor;

    this.webhook = new WebhookController(prismaRepository, waMonitor);

    // Lazy-load optional broker controllers only when enabled to save ~80-120MB RSS at boot
    if (configService.get<Websocket>('WEBSOCKET')?.ENABLED) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { WebsocketController: WsCtrl } = require('@api/integrations/event/websocket/websocket.controller');
      this.websocket = new WsCtrl(prismaRepository, waMonitor);
    } else {
      this.websocket = new DisabledEventController(prismaRepository, waMonitor, 'websocket') as any;
    }

    if (configService.get<Rabbitmq>('RABBITMQ')?.ENABLED) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { RabbitmqController: RmqCtrl } = require('@api/integrations/event/rabbitmq/rabbitmq.controller');
      this.rabbitmq = new RmqCtrl(prismaRepository, waMonitor);
    } else {
      this.rabbitmq = new DisabledEventController(prismaRepository, waMonitor, 'rabbitmq') as any;
    }

    if (configService.get<Nats>('NATS')?.ENABLED) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { NatsController: NatsCtrl } = require('@api/integrations/event/nats/nats.controller');
      this.nats = new NatsCtrl(prismaRepository, waMonitor);
    } else {
      this.nats = new DisabledEventController(prismaRepository, waMonitor, 'nats') as any;
    }

    if (configService.get<Sqs>('SQS')?.ENABLED) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { SqsController: SqsCtrl } = require('@api/integrations/event/sqs/sqs.controller');
      this.sqs = new SqsCtrl(prismaRepository, waMonitor);
    } else {
      this.sqs = new DisabledEventController(prismaRepository, waMonitor, 'sqs') as any;
    }

    if (configService.get<Pusher>('PUSHER')?.ENABLED) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { PusherController: PusherCtrl } = require('@api/integrations/event/pusher/pusher.controller');
      this.pusher = new PusherCtrl(prismaRepository, waMonitor);
    } else {
      this.pusher = new DisabledEventController(prismaRepository, waMonitor, 'pusher') as any;
    }

    if (configService.get<Kafka>('KAFKA')?.ENABLED) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { KafkaController: KafkaCtrl } = require('@api/integrations/event/kafka/kafka.controller');
      this.kafka = new KafkaCtrl(prismaRepository, waMonitor);
    } else {
      this.kafka = new DisabledEventController(prismaRepository, waMonitor, 'kafka') as any;
    }
  }

  public set prisma(prisma: PrismaRepository) {
    this.prismaRepository = prisma;
  }

  public get prisma() {
    return this.prismaRepository;
  }

  public set monitor(waMonitor: WAMonitoringService) {
    this.waMonitor = waMonitor;
  }

  public get monitor() {
    return this.waMonitor;
  }

  public set websocket(websocket: WebsocketController) {
    this.websocketController = websocket;
  }

  public get websocket() {
    return this.websocketController;
  }

  public set webhook(webhook: WebhookController) {
    this.webhookController = webhook;
  }

  public get webhook() {
    return this.webhookController;
  }

  public set rabbitmq(rabbitmq: RabbitmqController) {
    this.rabbitmqController = rabbitmq;
  }

  public get rabbitmq() {
    return this.rabbitmqController;
  }

  public set nats(nats: NatsController) {
    this.natsController = nats;
  }

  public get nats() {
    return this.natsController;
  }

  public set sqs(sqs: SqsController) {
    this.sqsController = sqs;
  }

  public get sqs() {
    return this.sqsController;
  }

  public set pusher(pusher: PusherController) {
    this.pusherController = pusher;
  }
  public get pusher() {
    return this.pusherController;
  }

  public set kafka(kafka: KafkaController) {
    this.kafkaController = kafka;
  }
  public get kafka() {
    return this.kafkaController;
  }

  public init(httpServer: Server): void {
    this.websocket.init(httpServer);
    this.rabbitmq.init();
    this.nats.init();
    this.sqs.init();
    this.pusher.init();
    this.kafka.init();
  }

  public async emit(eventData: {
    instanceName: string;
    origin: string;
    event: string;
    data: object;
    serverUrl: string;
    dateTime: string;
    sender: string;
    apiKey?: string;
    local?: boolean;
    integration?: string[];
    extra?: Record<string, any>;
  }): Promise<void> {
    const tasks: Promise<void>[] = [this.webhook.emit(eventData)];
    if (this.websocket.status) tasks.push(this.websocket.emit(eventData));
    if (this.rabbitmq.status) tasks.push(this.rabbitmq.emit(eventData));
    if (this.nats.status) tasks.push(this.nats.emit(eventData));
    if (this.sqs.status) tasks.push(this.sqs.emit(eventData));
    if (this.pusher.status) tasks.push(this.pusher.emit(eventData));
    if (this.kafka.status) tasks.push(this.kafka.emit(eventData));

    await Promise.allSettled(tasks);
  }

  public async setInstance(instanceName: string, data: any): Promise<any> {
    if (data.websocket) {
      await this.websocket.set(instanceName, {
        websocket: {
          enabled: true,
          events: data.websocket?.events,
        },
      });
    }

    if (data.rabbitmq) {
      await this.rabbitmq.set(instanceName, {
        rabbitmq: {
          enabled: true,
          events: data.rabbitmq?.events,
        },
      });
    }

    if (data.nats) {
      await this.nats.set(instanceName, {
        nats: {
          enabled: true,
          events: data.nats?.events,
        },
      });
    }

    if (data.sqs) {
      await this.sqs.set(instanceName, {
        sqs: {
          enabled: true,
          events: data.sqs?.events,
        },
      });
    }

    if (data.webhook) {
      await this.webhook.set(instanceName, {
        webhook: {
          enabled: true,
          events: data.webhook?.events,
          url: data.webhook?.url,
          headers: data.webhook?.headers,
          base64: data.webhook?.base64,
          byEvents: data.webhook?.byEvents,
        },
      });
    }

    if (data.pusher) {
      await this.pusher.set(instanceName, {
        pusher: {
          enabled: true,
          events: data.pusher?.events,
          appId: data.pusher?.appId,
          key: data.pusher?.key,
          secret: data.pusher?.secret,
          cluster: data.pusher?.cluster,
          useTLS: data.pusher?.useTLS,
        },
      });
    }

    if (data.kafka) {
      await this.kafka.set(instanceName, {
        kafka: {
          enabled: true,
          events: data.kafka?.events,
        },
      });
    }
  }
}
