import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { PrismaModule } from './prisma/prisma.module';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { EmailModule } from './email/email.module';
import { CloudinaryModule } from './cloudinary/cloudinary.module';
import { AccountsModule } from './accounts/accounts.module';
import { TransactionsModule } from './transactions/transactions.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ExchangeRateModule } from './exchange-rate/exchange-rate.module';
import { ContactsModule } from './contacts/contacts.module';
import { AgisaIntegrationModule } from './integrations/agisa/agisa.module';
import { GlobalChangeModule } from './global-change/global-change.module';
import { LegalModule } from './legal/legal.module';
import { HealthModule } from './health/health.module';

import { ScheduleModule } from '@nestjs/schedule';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 100 }]),
    HealthModule,
    PrismaModule,
    UsersModule,
    AuthModule,
    EmailModule,
    CloudinaryModule,
    AccountsModule,
    TransactionsModule,
    NotificationsModule,
    ExchangeRateModule,
    ContactsModule,
    AgisaIntegrationModule,
    GlobalChangeModule,
    LegalModule,
  ],
  controllers: [],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule { }
