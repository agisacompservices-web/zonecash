import { Injectable, ConflictException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export interface SaveContactDto {
  name: string;
  accountNumber: string;
  ownerName?: string;
  currency?: string;
}

@Injectable()
export class ContactsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(userId: string) {
    return this.prisma.contact.findMany({
      where: { userId },
      orderBy: { name: 'asc' },
    });
  }

  async save(userId: string, dto: SaveContactDto) {
    try {
      return await this.prisma.contact.upsert({
        where: { userId_accountNumber: { userId, accountNumber: dto.accountNumber } },
        update: { name: dto.name, ownerName: dto.ownerName, currency: dto.currency },
        create: { userId, ...dto },
      });
    } catch {
      throw new ConflictException('Contact already exists');
    }
  }

  async remove(id: string, userId: string) {
    return this.prisma.contact.deleteMany({ where: { id, userId } });
  }
}
