import { Injectable, BadRequestException, ConflictException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CreateUserDto } from './dto/create-user.dto';
import { CreateStaffUserDto } from './dto/create-staff-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from '../email/email.service';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';

@Injectable()
export class UsersService {
  private readonly TEMP_LOCK_AFTER_ATTEMPTS = 3;
  private readonly MAX_LOGIN_ATTEMPTS = 5;
  private readonly LOCK_TIME_MINUTES = 5;

  constructor(
    private prisma: PrismaService,
    private emailService: EmailService,
    private configService: ConfigService,
  ) {}

  async create(createUserDto: CreateUserDto) {
    const { password, confirmPassword, ...userData } = createUserDto;

    if (password !== confirmPassword) {
      throw new BadRequestException('Passwords do not match');
    }

    // Check if user already exists
    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: createUserDto.email },
          { phone: createUserDto.phone },
        ],
      },
    });

    if (existingUser) {
      throw new ConflictException('User with this email or phone already exists');
    }

    // Hash password
    const salt = await bcrypt.genSalt();
    const passwordHash = await bcrypt.hash(password, salt);

    const newUser = await this.prisma.user.create({
      data: {
        ...userData,
        passwordHash,
      },
    });

    // Send welcome email (non-blocking)
    this.emailService.sendWelcomeEmail(newUser.email, newUser.fullName).catch((err) =>
      console.error('Failed to send welcome email:', err),
    );

    return newUser;
  }

  /**
   * createByStaff — used by authenticated staff to create a new user.
   * No password is required. A setup token is generated and emailed to the user.
   * When the user sets their password via the setup link, isVerified becomes true.
   */
  async createByStaff(dto: CreateStaffUserDto) {
    // Check for duplicates
    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { email: dto.email },
          ...(dto.phone ? [{ phone: dto.phone }] : []),
        ],
      },
    });

    if (existingUser) {
      throw new ConflictException('User with this email or phone already exists');
    }

    // Generate a secure random temp password (not shared with user)
    const tempPassword = crypto.randomBytes(32).toString('hex');
    const salt = await bcrypt.genSalt();
    const passwordHash = await bcrypt.hash(tempPassword, salt);

    // Generate setup token (expires in 24h) reusing resetPasswordToken field
    const setupToken = crypto.randomBytes(32).toString('hex');
    const setupExpires = new Date();
    setupExpires.setHours(setupExpires.getHours() + 24);

    const newUser = await this.prisma.user.create({
      data: {
        ...dto,
        passwordHash,
        isVerified: false,
        resetPasswordToken: setupToken,
        resetPasswordExpires: setupExpires,
      },
    });

    // Build the setup link and send welcome email (non-blocking)
    const frontendUrl = this.configService.get<string>('FRONTEND_URL') || 'http://localhost:3000';
    const setupLink = `${frontendUrl}/setup-password?token=${setupToken}`;

    this.emailService.sendWelcomeEmail(newUser.email, newUser.fullName, setupLink).catch((err) =>
      console.error('Failed to send staff welcome email:', err),
    );

    return newUser;
  }

  async findByEmail(email: string) {
    return this.prisma.user.findUnique({
      where: { email },
    });
  }

  async findOne(id: string) {
    return this.prisma.user.findUnique({
      where: { id },
    });
  }

  async findByVerificationToken(token: string) {
    return this.prisma.user.findUnique({
      where: { verificationToken: token },
    });
  }

  async findByResetPasswordToken(token: string) {
    return this.prisma.user.findUnique({
      where: { resetPasswordToken: token },
    });
  }

  async findUsersForVerificationReminder() {
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);

    return this.prisma.user.findMany({
      where: {
        isVerified: false,
        createdAt: {
          lt: yesterday, // Older than 24 hours
        },
        OR: [
          { lastVerificationReminder: null },
          { lastVerificationReminder: { lt: yesterday } } // Not reminded in the last 24h
        ]
      }
    });
  }

  // Security & Lockout Logic
  async checkLockoutStatus(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.lockoutUntil) {
      return { isLocked: false, message: 'Account active' };
    }

    const now = new Date();
    const lockoutUntil = new Date(user.lockoutUntil);

    // Permanent Lock (MAX_LOGIN_ATTEMPTS)
    if (user.loginAttempts >= this.MAX_LOGIN_ATTEMPTS) {
      return {
        isLocked: true,
        isPermanent: true,
        message: 'Your account has been permanently locked due to too many failed login attempts. Please contact support.',
      };
    }

    // Temporary Lock
    if (user.loginAttempts >= this.TEMP_LOCK_AFTER_ATTEMPTS && now < lockoutUntil) {
      const remainingTime = Math.ceil((lockoutUntil.getTime() - now.getTime()) / (1000 * 60));
      const remainingAttempts = this.MAX_LOGIN_ATTEMPTS - user.loginAttempts;
      return {
        isLocked: true,
        remainingTime,
        message: `Temporarily locked. Try again in ${remainingTime} minutes. ${remainingAttempts} attempts left before permanent lock.`,
      };
    }

    // Lock expired or conditions not met
    return { isLocked: false, message: 'Account active' };
  }

  async handleFailedLogin(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return;

    const newAttempts = user.loginAttempts + 1;
    let lockoutUntil = user.lockoutUntil;

    // Apply Temporary Lock
    if (newAttempts === this.TEMP_LOCK_AFTER_ATTEMPTS) {
      lockoutUntil = new Date();
      lockoutUntil.setMinutes(lockoutUntil.getMinutes() + this.LOCK_TIME_MINUTES);
    }

    // Apply Permanent Lock
    if (newAttempts >= this.MAX_LOGIN_ATTEMPTS) {
      lockoutUntil = new Date('2100-01-01');
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: {
        loginAttempts: newAttempts,
        lockoutUntil,
      },
    });
  }

  async resetLoginAttempts(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        loginAttempts: 0,
        lockoutUntil: null,
      },
    });
  }

  async updateLastLogin(userId: string) {
    await this.prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
  }

  // Standard CRUD
  findAll() {
    return this.prisma.user.findMany();
  }

  update(id: string, updateUserDto: UpdateUserDto) {
    return this.prisma.user.update({
      where: { id },
      data: updateUserDto,
    });
  }

  remove(id: string) {
    return this.prisma.user.delete({
      where: { id },
    });
  }
}
