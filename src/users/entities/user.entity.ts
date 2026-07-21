import { Exclude } from 'class-transformer';
import { ApiProperty } from '@nestjs/swagger';
import { Adresse } from '../../utility/common/entities/adresse.entity';

export class User {
  @ApiProperty()
  id: string;

  @ApiProperty()
  fullName: string;

  @ApiProperty()
  email: string;

  @Exclude()
  passwordHash: string;

  @ApiProperty({ required: false })
  phone: string | null;

  @ApiProperty({ type: Adresse, required: false })
  adresse?: Adresse;

  @ApiProperty({ required: false })
  avatarUrl: string | null;

  @Exclude()
  avatarPublicId: string | null;

  @ApiProperty()
  isActive: boolean;

  @ApiProperty()
  isVerified: boolean;

  @ApiProperty({ required: false })
  lastLoginAt: Date | null;

  @ApiProperty()
  loginAttempts: number;

  @ApiProperty({ required: false })
  lockoutUntil: Date | null;

  @ApiProperty()
  twoFactorEnabled: boolean;

  @Exclude()
  twoFactorSecret: string | null;

  @Exclude()
  backupCodes: any;

  @Exclude()
  activityLogs: any;

  @Exclude()
  trustedDevices: any;

  @Exclude()
  resetPasswordToken: string | null;

  @Exclude()
  resetPasswordExpires: Date | null;

  @Exclude()
  verificationToken: string | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  constructor(partial: any) {
    if (partial) {
      const { adresseLigne1, departement, commune, sectionCommunale, ...rest } = partial;
      Object.assign(this, rest);
      if (adresseLigne1 || departement || commune || sectionCommunale) {
        this.adresse = {
          adresseLigne1,
          departement,
          commune,
          sectionCommunale,
        };
      }
    }
  }
}
