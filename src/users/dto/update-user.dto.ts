import { PartialType } from '@nestjs/swagger';
import { CreateUserDto } from './create-user.dto';
import { IsOptional, IsBoolean, IsString, IsDate, IsInt } from 'class-validator';

export class UpdateUserDto extends PartialType(CreateUserDto) {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isVerified?: boolean;

  @IsOptional()
  @IsString()
  adresseLigne1?: string;

  @IsOptional()
  @IsString()
  departement?: string;

  @IsOptional()
  @IsString()
  commune?: string;

  @IsOptional()
  @IsString()
  sectionCommunale?: string;

  @IsOptional()
  @IsString()
  nif?: string;

  @IsOptional()
  @IsString()
  secondaryEmail?: string;

  @IsOptional()
  @IsString()
  secondaryPhone?: string;

  @IsOptional()
  @IsString()
  profession?: string;

  @IsOptional()
  @IsString()
  workAt?: string;

  // Security fields used by AuthService
  @IsOptional()
  @IsString()
  passwordHash?: string;

  @IsOptional()
  @IsString()
  pinHash?: string | null;

  @IsOptional()
  @IsString()
  verificationToken?: string | null;

  @IsOptional()
  @IsDate()
  verificationExpires?: Date | null;

  @IsOptional()
  @IsDate()
  lastVerificationReminder?: Date | null;

  @IsOptional()
  @IsString()
  resetPasswordToken?: string | null;

  @IsOptional()
  @IsDate()
  resetPasswordExpires?: Date | null;

  @IsOptional()
  @IsString()
  twoFactorSecret?: string | null;

  @IsOptional()
  @IsBoolean()
  twoFactorEnabled?: boolean;

  @IsOptional()
  backupCodes?: string[] | any;

  @IsOptional()
  @IsDate()
  lastLoginAt?: Date | null;

  @IsOptional()
  @IsInt()
  loginAttempts?: number;

  @IsOptional()
  @IsDate()
  lockoutUntil?: Date | null;

  @IsOptional()
  @IsString()
  newDeviceOtp?: string | null;

  @IsOptional()
  @IsDate()
  newDeviceOtpExpires?: Date | null;

  @IsOptional()
  @IsBoolean()
  newDeviceVerified?: boolean;

  @IsOptional()
  trustedDevices?: any;

  @IsOptional()
  activityLogs?: any;

  @IsOptional()
  @IsString()
  avatarPublicId?: string | null;
}
