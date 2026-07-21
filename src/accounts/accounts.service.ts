import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { TransactionType, TransactionStatus } from '../generated/client/enums';

@Injectable()
export class AccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService
  ) { }

  // Triggering NestJS reload for the newly added INVESTMENT and INSURANCE enums

  // Generates a unique account number

  private async generateAccountNumber(): Promise<string> {
    let accountNumber: string;

    do {
      const digits = randomInt(100_000_000, 999_999_999).toString();
      accountNumber = `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`;
      const found = await this.prisma.account.findUnique({
        where: { accountNumber },
      });
      if (found === null) break;
    } while (true);

    return accountNumber;
  }

  async getBusinessAccountFee(): Promise<number> {
    const feeConfig = await this.prisma.remoteDepositFee.findFirst({
      orderBy: { createdAt: 'desc' },
    });
    return feeConfig ? Number(feeConfig.businessAccountFee) : 0;
  }

  async create(userId: string, dto: CreateAccountDto, file?: Express.Multer.File) {
    if (dto.type === 'BUSINESS') {
      if (!dto.name || !dto.name.trim()) {
        throw new BadRequestException('Business name is required for Business accounts');
      }
      if (!file) {
        throw new BadRequestException('Business registration document is required for Business accounts');
      }
    }

    let documentUrl: string | undefined;

    if (file) {
      const uploadRes = await this.cloudinary.uploadImage(file, 'felcash/accounts/documents');
      documentUrl = uploadRes.secure_url;
    }

    const accountNumber = await this.generateAccountNumber();

    // Enforce fee payment for BUSINESS accounts if fee > 0
    if (dto.type === 'BUSINESS') {
      const feeAmount = await this.getBusinessAccountFee();
      if (feeAmount > 0) {
        if (!dto.feeAccountId) {
          throw new BadRequestException('Kòd kont peman an obligatwa pou peye frè ouvèti a.');
        }

        return this.prisma.$transaction(async (tx) => {
          // Fetch payment account
          const paymentAccount = await tx.account.findUnique({
            where: { id: dto.feeAccountId },
          });

          if (!paymentAccount || paymentAccount.userId !== userId) {
            throw new BadRequestException('Kont peman an pa valid.');
          }

          if (paymentAccount.status !== 'ACTIVE') {
            throw new BadRequestException('Kont peman an dwe aktif.');
          }

          if (paymentAccount.type !== 'PERSONAL') {
            throw new BadRequestException('Ou dwe itilize yon kont Pèsonèl sèlman pou peye frè a.');
          }

          let amountToDebit = feeAmount;
          let rateUsed = 1;

          if (paymentAccount.currency === 'USD') {
            const exchangeRate = await tx.exchangeRate.findFirst({
              orderBy: { createdAt: 'desc' },
            });
            if (!exchangeRate) {
              throw new BadRequestException('Taux echanj USD/HTG pa disponib.');
            }
            rateUsed = Number(exchangeRate.achat);
            amountToDebit = feeAmount / rateUsed;
          }

          if (Number(paymentAccount.balance) < amountToDebit) {
            const currencyLabel = paymentAccount.currency === 'USD' ? '$' : 'HTG';
            throw new BadRequestException(
              `Balans kont ou chwazi a pa ase. (Ou bezwen: ${amountToDebit.toFixed(2)} ${currencyLabel})`
            );
          }

          // Debit the account
          await tx.account.update({
            where: { id: paymentAccount.id },
            data: { balance: { decrement: amountToDebit } },
          });

          // Create transaction record
          const transaction = await tx.transaction.create({
            data: {
              accountId: paymentAccount.id,
              type: TransactionType.SERVICE_PAYMENT,
              amount: -amountToDebit,
              status: TransactionStatus.COMPLETED,
              description: `Frè kreyasyon kont Biznis (${dto.name})${paymentAccount.currency === 'USD' ? ` (HTG ${feeAmount} @ ${rateUsed.toFixed(2)})` : ''}`,
            },
          });

          // Create basket record
          await tx.basket.create({
            data: {
              transactionId: transaction.id,
              amount: feeAmount,
              currency: 'HTG',
              description: `Frais d'ouverture Business account - User: ${userId} (${paymentAccount.currency === 'USD' ? `Paid USD ${amountToDebit.toFixed(2)}` : `Paid HTG ${feeAmount}`})`,
            },
          });

          // Create the pending BUSINESS account
          return tx.account.create({
            data: {
              userId,
              accountNumber,
              type: dto.type,
              status: 'PENDING',
              currency: dto.currency,
              color: dto.color,
              icon: dto.icon,
              name: dto.name,
              documentUrl,
              balance: 0,
            },
          });
        });
      }
    }

    return this.prisma.account.create({
      data: {
        userId,
        accountNumber,
        type: dto.type,
        status: dto.type === 'BUSINESS' ? 'PENDING' : 'ACTIVE',
        currency: dto.currency,
        color: dto.color,
        icon: dto.icon,
        name: dto.name,
        documentUrl,
        balance: 0,
      },
    });
  }

  async getPendingBusinessAccounts() {
    return this.prisma.account.findMany({
      where: {
        type: 'BUSINESS',
        status: 'PENDING',
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  async updateAccountStatus(id: string, status: 'ACTIVE' | 'REJECTED') {
    return this.prisma.account.update({
      where: { id },
      data: { status },
    });
  }

  async createDefaultAccounts(userId: string) {
    const htgNumber = await this.generateAccountNumber();
    const usdNumber = await this.generateAccountNumber();

    await this.prisma.account.createMany({
      data: [
        { userId, accountNumber: htgNumber, type: 'PERSONAL', currency: 'HTG', color: '#0052cc', icon: 'htg', balance: 0 },
        { userId, accountNumber: usdNumber, type: 'PERSONAL', currency: 'USD', color: '#22c55e', icon: 'usd', balance: 0 },
      ],
    });
  }

  async findAllByUser(userId: string) {
    return this.prisma.account.findMany({
      where: { userId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findAll() {
    return this.prisma.account.findMany({
      include: { user: { select: { id: true, fullName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string, userId: string) {
    const account = await this.prisma.account.findFirst({
      where: { id, userId },
    });

    if (!account) {
      throw new NotFoundException(`Kont ${id} pa jwenn`);
    }

    return account;
  }

  async lookupByAccountNumber(accountNumber: string, requestingUserId: string) {
    const account = await this.prisma.account.findUnique({
      where: { accountNumber },
      include: { user: { select: { fullName: true, avatarUrl: true } } },
    });
    if (!account) throw new NotFoundException('Account not found');
    if (account.userId === requestingUserId)
      throw new BadRequestException('You cannot send to your own account');
    return {
      id: account.id,
      accountNumber: account.accountNumber,
      currency: account.currency,
      type: account.type,
      ownerName: account.user.fullName,
      avatarUrl: account.user.avatarUrl ?? null,
    };
  }

  async update(id: string, userId: string, dto: UpdateAccountDto, file?: Express.Multer.File) {
    const account = await this.findOne(id, userId);

    let documentUrl: string | undefined = undefined;
    if (file) {
      const uploadRes = await this.cloudinary.uploadImage(file, 'felcash/accounts/documents');
      documentUrl = uploadRes.secure_url;
    }

    const dataToUpdate: any = {
      ...dto,
    };

    if (dto.transactionLimit !== undefined) {
      dataToUpdate.transactionLimit = Number(dto.transactionLimit);
    }

    if (documentUrl) {
      dataToUpdate.documentUrl = documentUrl;
    }

    // Si se yon kont BUSINESS ki te REJECTED, epi yo re-soumèt dokiman oswa chanje non,
    // nou chanje estati l tounen PENDING epi nou netwaye rejectionReason.
    if (account.type === 'BUSINESS' && account.status === 'REJECTED') {
      dataToUpdate.status = 'PENDING';
      dataToUpdate.rejectionReason = null;
      dataToUpdate.rejectName = false;
      dataToUpdate.rejectDocument = false;
    }

    return this.prisma.account.update({
      where: { id },
      data: dataToUpdate,
    });
  }

  async remove(id: string, userId: string) {
    const account = await this.findOne(id, userId);

    if (Number(account.balance) !== 0) {
      throw new BadRequestException(
        'Pa ka efase yon kont ki gen balans. Vide kont la anvan.',
      );
    }

    await this.prisma.account.delete({ where: { id } });
    return { message: 'Kont efase avèk siksè' };
  }

  async getActiveBusinesses() {
    return this.prisma.account.findMany({
      where: {
        type: 'BUSINESS',
        status: 'ACTIVE',
      },
      include: {
        user: {
          select: {
            fullName: true,
            avatarUrl: true,
          }
        }
      },
      orderBy: { name: 'asc' },
    });
  }
}
