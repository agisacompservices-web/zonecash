import { Injectable } from '@nestjs/common';
import * as speakeasy from 'speakeasy';
import * as qrcode from 'qrcode';

@Injectable()
export class TwoFactorAuthService {
  async generateSecret(userEmail: string) {
    const secretObject = speakeasy.generateSecret({
      name: `FelCash (${userEmail})`,
    });
    const secretBase32 = secretObject.base32;

    const otpauthUrl = speakeasy.otpauthURL({
      secret: secretBase32,
      label: encodeURIComponent(userEmail),
      issuer: 'FelCash',
      encoding: 'base32',
    });

    const qrCodeDataUrl = await qrcode.toDataURL(otpauthUrl);

    // Generate 8 backup codes
    const backupCodes = Array(8)
      .fill(0)
      .map(() => speakeasy.generateSecret({ length: 10 }).base32);

    return {
      secret: secretBase32,
      qrCodeDataUrl,
      backupCodes,
    };
  }

  verifyToken(token: string, secret: string): boolean {
    return speakeasy.totp.verify({
      token,
      secret,
      encoding: 'base32',
      window: 1, // Allow 1 step (30s) before/after for synchronization
    });
  }

  verifyBackupCode(code: string, backupCodes: string[]): boolean {
    return backupCodes.includes(code);
  }
}
