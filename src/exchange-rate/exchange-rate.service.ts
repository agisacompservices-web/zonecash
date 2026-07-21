import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ExchangeRateService {
  constructor(private readonly prisma: PrismaService) {}

  async getCurrent() {
    const rate = await this.prisma.exchangeRate.findFirst({
      orderBy: { createdAt: 'desc' },
    });
    if (!rate) throw new NotFoundException('No exchange rate configured yet.');
    return rate;
  }

  async upsert(vente: number, achat: number, reference: number) {
    const existing = await this.prisma.exchangeRate.findFirst({
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      return this.prisma.exchangeRate.update({
        where: { id: existing.id },
        data: { vente, achat, reference },
      });
    }
    return this.prisma.exchangeRate.create({ data: { vente, achat, reference } });
  }
}
