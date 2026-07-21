import { Module } from '@nestjs/common';
import { GlobalChangeService } from './global-change.service';
import { GlobalChangeController } from './global-change.controller';
import { PrismaModule } from '../prisma/prisma.module';
import { CloudinaryModule } from '../cloudinary/cloudinary.module';
import { ExchangeRateModule } from '../exchange-rate/exchange-rate.module';
import { NotificationsModule } from '../notifications/notifications.module';

@Module({
  imports: [PrismaModule, CloudinaryModule, ExchangeRateModule, NotificationsModule],
  controllers: [GlobalChangeController],
  providers: [GlobalChangeService],
  exports: [GlobalChangeService],
})
export class GlobalChangeModule {}
