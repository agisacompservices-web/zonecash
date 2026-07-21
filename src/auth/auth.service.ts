import { Injectable, UnauthorizedException, BadRequestException, ConflictException, NotFoundException, InternalServerErrorException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../users/users.service';
import { TwoFactorAuthService } from './two-factor-auth.service';
import { EmailService } from '../email/email.service';
import { AccountsService } from '../accounts/accounts.service';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { jwtConstants } from './constants';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { Expo } from 'expo-server-sdk';
import { Express } from 'express';

interface TrustedDevice {
  deviceId: string;
  deviceName: string;
  osName: string;
  expoPushToken?: string;
  fcmToken?: string;
  lastUsedAt: Date;
}

@Injectable()
export class AuthService {
  private expo = new Expo();

  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private twoFactorAuthService: TwoFactorAuthService,
    private emailService: EmailService,
    private accountsService: AccountsService,
    private cloudinaryService: CloudinaryService,
  ) { }

  async register(createUserDto: CreateUserDto) {
    const { deviceInfo, ...userData } = createUserDto;
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const verificationExpires = new Date();
    verificationExpires.setHours(verificationExpires.getHours() + 1); // 1 hour expiry

    // Create user + welcome email is sent inside usersService.create()
    const user = await this.usersService.create({
      ...userData,
    } as any); // Cast because CreateUserDto expects deviceInfo but usersService.create might not

    const trustedDevices = deviceInfo ? [{ ...deviceInfo, lastUsedAt: new Date() }] : [];

    // Save verification token, expiry, and initial trusted device
    await this.usersService.update(user.id, {
      verificationToken: otp,
      verificationExpires,
      trustedDevices: trustedDevices as any,
    });

    // Create default HTG + USD accounts
    await this.accountsService.createDefaultAccounts(user.id);

    // Send ONLY the verification email
    try {
      await this.emailService.sendVerificationEmail(user.email, user.fullName, otp);
    } catch (error) {
      console.error('Failed to send verification notification:', error);
    }

    return { message: 'Registration successful. Please check your email to verify your account.' };
  }

  async verifyEmail(email: string, code: string) {
    const user = await this.usersService.findByEmail(email.trim().toLowerCase());

    if (!user || user.verificationToken !== code || !user.verificationExpires || new Date() > new Date(user.verificationExpires)) {
      throw new BadRequestException('Invalid or expired verification code');
    }

    await this.usersService.update(user.id, {
      isVerified: true,
      verificationToken: null,
      verificationExpires: null,
    });

    return { message: 'Email verified successfully' };
  }

  async resendVerificationEmail(email: string) {
    const user = await this.usersService.findByEmail(email.trim().toLowerCase());
    if (!user) {
      throw new BadRequestException('User not found');
    }
    if (user.isVerified) {
      throw new BadRequestException('Email is already verified');
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const verificationExpires = new Date();
    verificationExpires.setHours(verificationExpires.getHours() + 1);

    await this.usersService.update(user.id, {
      verificationToken: otp,
      verificationExpires,
    });

    try {
      await this.emailService.sendVerificationEmail(user.email, user.fullName, otp);
    } catch (error) {
      console.error('Failed to resend verification notification:', error);
    }

    return { message: 'Verification email resent successfully' };
  }

  async forgotPassword(email: string) {
    const user = await this.usersService.findByEmail(email.trim().toLowerCase());
    if (!user) {
      // For security, don't reveal if user exists
      return { message: 'If an account exists with this email, a reset code has been sent.' };
    }

    // 6-digit OTP
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const resetExpires = new Date();
    resetExpires.setHours(resetExpires.getHours() + 1); // 1 hour expiry

    await this.usersService.update(user.id, {
      resetPasswordToken: otp,
      resetPasswordExpires: resetExpires,
    });

    await this.emailService.sendPasswordResetEmail(user.email, user.fullName, otp);

    // Try to send Push Notification
    const trustedDevices = (user.trustedDevices as unknown as any[]) || [];
    if (trustedDevices.length > 0) {
      const messages: any[] = [];
      for (const device of trustedDevices) {
        const pushToken = device.expoPushToken || device.pushToken;
        if (pushToken && Expo.isExpoPushToken(pushToken)) {
          messages.push({
            to: pushToken,
            sound: 'default',
            title: 'Password Reset',
            body: `Your reset code is ${otp}. Tap here to reset your password.`,
            data: {
              route: '/(auth)/forgot-password',
              email: user.email,
              step: 'OTP' // Tell the app to go straight to OTP step
            },
          });
        }
      }
      if (messages.length > 0) await this.expo.sendPushNotificationsAsync(messages);
    }

    return { message: 'If an account exists with this email, a reset code has been sent.' };
  }

  async verifyResetOtp(email: string, code: string) {
    const user = await this.usersService.findByEmail(email.trim().toLowerCase());
    if (!user || user.resetPasswordToken !== code || !user.resetPasswordExpires || new Date() > new Date(user.resetPasswordExpires)) {
      throw new BadRequestException('Invalid or expired verification code');
    }
    return { valid: true };
  }

  async resetPasswordWithOtp(email: string, code: string, newPass: string) {
    const user = await this.usersService.findByEmail(email.trim().toLowerCase());

    if (!user || user.resetPasswordToken !== code || !user.resetPasswordExpires || new Date() > new Date(user.resetPasswordExpires)) {
      throw new BadRequestException('Invalid or expired verification code');
    }

    const salt = await bcrypt.genSalt();
    const passwordHash = await bcrypt.hash(newPass, salt);

    await this.usersService.update(user.id, {
      passwordHash,
      resetPasswordToken: null,
      resetPasswordExpires: null,
      loginAttempts: 0,
      lockoutUntil: null,
    });

    return { message: 'Password reset successfully' };
  }

  async resetPassword(token: string, newPass: string) {
    const user = await this.usersService.findByResetPasswordToken(token);

    if (!user || !user.resetPasswordExpires || new Date() > new Date(user.resetPasswordExpires)) {
      throw new BadRequestException('Invalid or expired reset token');
    }

    const salt = await bcrypt.genSalt();
    const passwordHash = await bcrypt.hash(newPass, salt);

    await this.usersService.update(user.id, {
      passwordHash,
      resetPasswordToken: null,
      resetPasswordExpires: null,
      loginAttempts: 0,
      lockoutUntil: null,
    });

    return { message: 'Password reset successfully' };
  }

  /**
   * setupPassword — used by staff-created users clicking the welcome email link.
   * Sets their password AND auto-verifies the account in one step.
   */
  async setupPassword(token: string, password: string, confirmPassword: string) {
    if (password !== confirmPassword) {
      throw new BadRequestException('Passwords do not match');
    }

    const user = await this.usersService.findByResetPasswordToken(token);

    if (!user || !user.resetPasswordExpires || new Date() > new Date(user.resetPasswordExpires)) {
      throw new BadRequestException('Invalid or expired setup link. Please contact your agent.');
    }

    const salt = await bcrypt.genSalt();
    const passwordHash = await bcrypt.hash(password, salt);

    await this.usersService.update(user.id, {
      passwordHash,
      resetPasswordToken: null,
      resetPasswordExpires: null,
      isVerified: true,   // Auto-verify on setup
      loginAttempts: 0,
      lockoutUntil: null,
    });

    return { message: 'Password set successfully. Your account is now active. You can log in.' };
  }

  async validateUser(email: string, pass: string, deviceInfo?: any): Promise<any> {
    const user = await this.usersService.findByEmail(email.trim().toLowerCase());
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Account is inactive');
    }

    if (!user.isVerified) {
      throw new UnauthorizedException('Please verify your email before signing in.');
    }

    // Check Lockout
    const lockout = await this.usersService.checkLockoutStatus(user.id);
    if (lockout.isLocked) {
      throw new UnauthorizedException(lockout.message);
    }

    // Compare password
    const isMatch = await bcrypt.compare(pass, user.passwordHash);

    if (!isMatch) {
      await this.usersService.handleFailedLogin(user.id);
      throw new UnauthorizedException('Invalid credentials');
    }

    return this.processSuccessfulLogin(user, deviceInfo);
  }

  async validatePinLogin(email: string, pin: string, deviceInfo?: any): Promise<any> {
    const user = await this.usersService.findByEmail(email.trim().toLowerCase());
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (!user.pinHash) {
      throw new UnauthorizedException('PIN not configured for this account');
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Account is inactive');
    }

    if (!user.isVerified) {
      throw new UnauthorizedException('Please verify your email before signing in.');
    }

    const lockout = await this.usersService.checkLockoutStatus(user.id);
    if (lockout.isLocked) {
      throw new UnauthorizedException(lockout.message);
    }

    const isMatch = await bcrypt.compare(pin, user.pinHash);

    if (!isMatch) {
      await this.usersService.handleFailedLogin(user.id);
      throw new UnauthorizedException('Invalid PIN');
    }

    return this.processSuccessfulLogin(user, deviceInfo);
  }

  private async processSuccessfulLogin(user: any, deviceInfo?: any): Promise<any> {
    // Success: Reset attempts and return user
    await this.usersService.resetLoginAttempts(user.id);
    await this.usersService.updateLastLogin(user.id);

    // Record Activity Log
    const existingLogs = (user.activityLogs as any[]) || [];
    let updatedLogs = [...existingLogs];

    if (deviceInfo?.deviceId) {
      // Remove older session for the same device to prevent duplicates
      updatedLogs = updatedLogs.filter(log => log.deviceId !== deviceInfo.deviceId);
    }

    let location = deviceInfo?.location || 'Unknown Location';

    if (deviceInfo?.ip && location === 'Unknown Location') {
      try {
        let lookupIp = deviceInfo.ip;
        // Check for local/private IPs and fallback to server's public IP
        if (
          lookupIp === '::1' ||
          lookupIp === '127.0.0.1' ||
          lookupIp.startsWith('192.168.') ||
          lookupIp.startsWith('10.') ||
          lookupIp === 'Unknown IP'
        ) {
          lookupIp = ''; // ip-api defaults to the caller's public IP when empty
        }

        const res = await fetch(`http://ip-api.com/json/${lookupIp}`);
        const data = await res.json();

        if (data && data.status === 'success') {
          location = `${data.city}, ${data.countryCode}`;
        } else if (lookupIp !== '') {
          location = 'Local Network';
        }
      } catch (e) {
        // Fallback silently if the API fails
      }
    }

    const newSession = {
      id: Date.now().toString() + Math.random().toString(36).substring(2, 9),
      device: deviceInfo?.deviceName || 'Unknown Device',
      deviceId: deviceInfo?.deviceId || null,
      ip: deviceInfo?.ip || 'Unknown IP',
      location: location,
      time: new Date().toISOString(),
      isActive: true,
    };

    updatedLogs = [newSession, ...updatedLogs].slice(0, 20); // Keep last 20

    await this.usersService.update(user.id, {
      activityLogs: updatedLogs as any,
    });

    // -- Trusted Device Logic --
    const isTestAccount = user.email === 'playstore@zonecashasf.com';
    if (deviceInfo && deviceInfo.deviceId && !isTestAccount) {
      const trustedDevices = (user.trustedDevices as unknown as TrustedDevice[]) || [];
      const isTrusted = trustedDevices.some(d => d.deviceId === deviceInfo.deviceId);

      // If NOT trusted and user already has other trusted devices -> MFA required
      if (!isTrusted && trustedDevices.length > 0) {
        // Generate new device OTP
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        const otpExpires = new Date();
        otpExpires.setMinutes(otpExpires.getMinutes() + 10); // 10 min expiry

        await this.usersService.update(user.id, {
          newDeviceOtp: otp,
          newDeviceOtpExpires: otpExpires,
        });

        return {
          newDeviceMfaRequired: true,
          userId: user.id,
          email: user.email,
          trustedDevices: trustedDevices.map(d => ({
            deviceName: d.deviceName,
            osName: d.osName,
            deviceId: d.deviceId // Needed for push request
          })),
        };
      }

      // If trusted or first device, update/add to trusted list
      const updatedDevices = isTrusted
        ? trustedDevices.map(d => d.deviceId === deviceInfo.deviceId ? { ...d, ...deviceInfo, lastUsedAt: new Date() } : d)
        : [...trustedDevices, { ...deviceInfo, lastUsedAt: new Date() }];

      await this.usersService.update(user.id, {
        trustedDevices: updatedDevices as any,
      });
    }

    if (user.twoFactorEnabled && !isTestAccount) {
      return {
        twoFactorRequired: true,
        userId: user.id,
        email: user.email,
      };
    }

    return user;
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string) {
    console.log(`[AUTH] changePassword request for user ${userId}`);
    const user = await this.usersService.findOne(userId);
    if (!user) {
      console.log(`[AUTH] User not found`);
      throw new NotFoundException('User not found');
    }

    console.log(`[AUTH] Comparing provided password with hash`);
    const isMatch = await bcrypt.compare(currentPassword, user.passwordHash);
    console.log(`[AUTH] isMatch: ${isMatch}`);

    if (!isMatch) {
      throw new BadRequestException('Incorrect current password');
    }

    if (newPassword.length < 8) {
      throw new BadRequestException('New password must be at least 8 characters');
    }

    const salt = await bcrypt.genSalt();
    const passwordHash = await bcrypt.hash(newPassword, salt);

    await this.usersService.update(userId, { passwordHash });

    return { message: 'Password updated successfully' };
  }

  async setupPin(userId: string, pin: string) {
    if (!/^\d{4}$/.test(pin)) {
      throw new BadRequestException('PIN must be exactly 4 digits');
    }
    const salt = await bcrypt.genSalt();
    const pinHash = await bcrypt.hash(pin, salt);

    await this.usersService.update(userId, {
      pinHash,
    });

    return { message: 'PIN configured successfully' };
  }

  async verifyPin(userId: string, pin: string) {
    const user = await this.usersService.findOne(userId);
    if (!user || !user.pinHash) {
      throw new BadRequestException('User does not have a PIN configured');
    }
    const isMatch = await bcrypt.compare(pin, user.pinHash);
    if (!isMatch) {
      throw new BadRequestException('Incorrect current PIN');
    }
    return { valid: true };
  }

  async changePin(userId: string, currentPin: string, newPin: string) {
    // Re-verify just to be safe
    await this.verifyPin(userId, currentPin);

    if (!/^\d{4}$/.test(newPin)) {
      throw new BadRequestException('New PIN must be exactly 4 digits');
    }

    const salt = await bcrypt.genSalt();
    const pinHash = await bcrypt.hash(newPin, salt);

    await this.usersService.update(userId, { pinHash });
    return { message: 'PIN changed successfully' };
  }

  async login(user: any) {
    const payload = {
      email: user.email,
      sub: user.id,
    };

    return {
      access_token: this.jwtService.sign(payload),
      refresh_token: this.jwtService.sign(payload, {
        expiresIn: jwtConstants.refreshExpiresIn as any,
      }),
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        createdAt: user.createdAt,
        adresseLigne1: user.adresseLigne1,
        departement: user.departement,
        commune: user.commune,
        hasPin: !!user.pinHash,
        pushNotif: user.pushNotif,
        emailNotif: user.emailNotif,
        transNotif: user.transNotif,
      }
    };
  }

  async refreshToken(refreshToken: string) {
    let payload: any;
    try {
      payload = this.jwtService.verify(refreshToken, { secret: jwtConstants.secret });
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const user = await this.usersService.findOne(payload.sub);
    if (!user) throw new UnauthorizedException('User not found');

    const newPayload = { email: user.email, sub: user.id };
    return {
      access_token: this.jwtService.sign(newPayload),
      refresh_token: this.jwtService.sign(newPayload, {
        expiresIn: jwtConstants.refreshExpiresIn as any,
      }),
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        createdAt: user.createdAt,
        adresseLigne1: user.adresseLigne1,
        departement: user.departement,
        commune: user.commune,
        hasPin: !!user.pinHash,
      },
    };
  }

  async verify2FA(userId: string, code: string) {
    const user = await this.usersService.findOne(userId);
    if (!user || !user.twoFactorSecret) {
      throw new UnauthorizedException('Invalid 2FA request');
    }

    const isValid = this.twoFactorAuthService.verifyToken(code, user.twoFactorSecret);
    const isBackupValid = !isValid && user.backupCodes && this.twoFactorAuthService.verifyBackupCode(code, user.backupCodes as string[]);

    if (!isValid && !isBackupValid) {
      throw new UnauthorizedException('Invalid 2FA code');
    }

    return this.login(user);
  }

  async setup2FA(userId: string) {
    const user = await this.usersService.findOne(userId);
    if (!user) throw new NotFoundException('User not found');

    const { secret, qrCodeDataUrl, backupCodes } = await this.twoFactorAuthService.generateSecret(user.email);

    await this.usersService.update(user.id, {
      twoFactorSecret: secret,
      backupCodes: backupCodes,
    });

    return {
      qrCodeDataUrl,
      backupCodes,
    };
  }

  async enable2FA(userId: string, code: string) {
    const user = await this.usersService.findOne(userId);
    if (!user || !user.twoFactorSecret) {
      throw new BadRequestException('2FA setup not initialized');
    }

    const isValid = this.twoFactorAuthService.verifyToken(code, user.twoFactorSecret);
    if (!isValid) {
      throw new UnauthorizedException('Invalid 2FA code');
    }

    await this.usersService.update(userId, {
      twoFactorEnabled: true,
    });

    return { message: '2FA enabled successfully' };
  }

  async requestEmailMfa(userId: string) {
    const user = await this.usersService.findOne(userId);
    if (!user || !user.newDeviceOtp) {
      throw new BadRequestException('Invalid MFA request');
    }

    await this.emailService.sendNewDeviceOtpEmail(user.email, user.fullName, user.newDeviceOtp);
    return { message: 'Verification code sent to your email.' };
  }

  async requestPushMfa(userId: string, targetDeviceId: string, newDeviceName?: string) {
    const user = await this.usersService.findOne(userId);
    if (!user) throw new NotFoundException('User not found');

    const trustedDevices = (user.trustedDevices as unknown as TrustedDevice[]) || [];
    const targetDevice = trustedDevices.find(d => d.deviceId === targetDeviceId);

    console.log(`[PUSH] Request for user ${userId} to device ${targetDeviceId}`);
    console.log(`[PUSH] Target device found:`, !!targetDevice);

    // Support both field names for compatibility
    const pushToken = targetDevice?.expoPushToken || (targetDevice as any)?.pushToken;

    if (targetDevice) {
      console.log(`[PUSH] Device Token present:`, !!pushToken);
    }

    if (!targetDevice || !pushToken) {
      console.log('[PUSH] ABORTING: Device or Token missing');
      throw new BadRequestException('Target device does not support push notifications.');
    }

    // Send push notification using Expo SDK
    try {
      if (!Expo.isExpoPushToken(pushToken)) {
        throw new Error('Invalid push token');
      }

      const messages = [{
        to: pushToken,
        sound: 'default' as const,
        title: 'Connexion détectée',
        body: `Approuvez la connexion depuis ${newDeviceName || 'un nouvel appareil'}`,
        data: {
          type: 'LOGIN_APPROVAL',
          userId: user.id,
          email: user.email,
          trustedDevices: JSON.stringify(trustedDevices.map(d => ({
            deviceName: d.deviceName,
            osName: d.osName,
            deviceId: d.deviceId
          }))),
        },
      }];

      await this.expo.sendPushNotificationsAsync(messages);
      return { message: 'Push notification sent to your trusted device.' };
    } catch (error: any) {
      console.error('Push Notification Error:', error?.message || error);
      throw new InternalServerErrorException('Failed to send push notification. ' + (error?.message || ''));
    }
  }

  async verifyLoginMfa(userId: string, code: string, deviceInfo: any) {
    const user = await this.usersService.findOne(userId);
    if (!user || !user.newDeviceOtp || !user.newDeviceOtpExpires) {
      throw new UnauthorizedException('Invalid or expired MFA session');
    }

    if (new Date() > new Date(user.newDeviceOtpExpires)) {
      throw new UnauthorizedException('Verification code has expired');
    }

    // Allow verification if code matches OR if it was approved remotely via Push
    if (user.newDeviceOtp !== code && !user.newDeviceVerified) {
      throw new UnauthorizedException('Invalid verification code');
    }

    // Success: Trust the device
    const trustedDevices = (user.trustedDevices as unknown as TrustedDevice[]) || [];
    const isAlreadyTrusted = trustedDevices.some(d => d.deviceId === deviceInfo.deviceId);

    if (!isAlreadyTrusted) {
      const updatedDevices = [...trustedDevices, { ...deviceInfo, lastUsedAt: new Date() }];
      await this.usersService.update(user.id, {
        trustedDevices: updatedDevices as any,
        newDeviceOtp: null,
        newDeviceOtpExpires: null,
        newDeviceVerified: false,
      });
    } else {
      await this.usersService.update(user.id, {
        newDeviceOtp: null,
        newDeviceOtpExpires: null,
        newDeviceVerified: false,
      });
    }

    return this.login(user);
  }

  async approveNewDeviceLogin(userId: string) {
    const user = await this.usersService.findOne(userId);
    if (!user || !user.newDeviceOtp) {
      throw new BadRequestException('No pending approval request');
    }

    await this.usersService.update(userId, { newDeviceVerified: true });
    return { message: 'Login approved successfully' };
  }

  async checkNewDeviceStatus(userId: string) {
    const user = await this.usersService.findOne(userId);
    if (!user) throw new NotFoundException('User not found');

    return {
      status: user.newDeviceVerified ? 'approved' : 'pending',
      otp: user.newDeviceVerified ? 'remote-approved' : undefined,
    };
  }

  async updateDeviceMetadata(userId: string, deviceInfo: any): Promise<void> {
    const user = await this.usersService.findOne(userId);
    if (!user) return;

    if (!deviceInfo || !deviceInfo.deviceId) return;

    const trustedDevices = (user.trustedDevices as unknown as TrustedDevice[]) || [];
    let updated = false;

    const updatedDevices = trustedDevices.map(d => {
      if (d.deviceId === deviceInfo.deviceId) {
        updated = true;
        console.log(`[AUTH] Match found for device ${d.deviceId}. Updating...`);
        return {
          ...d,
          ...deviceInfo,
          lastUsedAt: new Date(),
        };
      }
      return d;
    });

    if (updated) {
      console.log('[AUTH] Persisting updated trustedDevices to DB');
      await this.usersService.update(userId, {
        trustedDevices: updatedDevices as any,
      });
    } else {
      console.log(`[AUTH] No matching device id ${deviceInfo.deviceId} found in trusted list.`);
    }
  }

  async uploadAvatar(userId: string, file: Express.Multer.File) {
    const user = await this.usersService.findOne(userId);
    if (user?.avatarPublicId) {
      await this.cloudinaryService.deleteImage(user.avatarPublicId).catch(() => { });
    }
    const result = await this.cloudinaryService.uploadImage(file, 'felcash/avatars');
    return this.usersService.update(userId, {
      avatarUrl: result.secure_url,
      avatarPublicId: result.public_id,
    });
  }
}
