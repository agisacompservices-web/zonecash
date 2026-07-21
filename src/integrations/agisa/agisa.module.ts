import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { PrismaModule } from '../../prisma/prisma.module';
import { NotificationsModule } from '../../notifications/notifications.module';
import { ExchangeRateModule } from '../../exchange-rate/exchange-rate.module';

import { GlobalChangeModule } from '../../global-change/global-change.module';
import { AgisaIntegrationController } from './agisa.controller';
import { AgisaIntegrationService } from './agisa.service';

@Module({
  imports: [PrismaModule, NotificationsModule, ConfigModule, ExchangeRateModule, GlobalChangeModule],
  controllers: [AgisaIntegrationController],
  providers: [AgisaIntegrationService],
  exports: [AgisaIntegrationService],
})
export class AgisaIntegrationModule {}
