import { Controller, Post, Body, UseGuards, Request, Get, HttpCode, HttpStatus, Query, Param, Res, Patch, UseInterceptors, UploadedFile, ForbiddenException } from '@nestjs/common';
import { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { CreateUserDto } from '../users/dto/create-user.dto';
import { LocalAuthGuard } from './guards/local-auth.guard';
import { JwtAuthGuard, Public } from './guards/jwt-auth.guard';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Register a new user' })
  @ApiResponse({ status: 201, description: 'User successfully registered' })
  @ApiResponse({ status: 409, description: 'User already exists' })
  register(@Body() createUserDto: CreateUserDto) {
    return this.authService.register(createUserDto);
  }

  @Public()
  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify user email via OTP' })
  verifyEmail(@Body('email') email: string, @Body('code') code: string) {
    return this.authService.verifyEmail(email, code);
  }

  @Public()
  @Post('resend-verification')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Resend verification OTP email' })
  resendVerification(@Body('email') email: string) {
    return this.authService.resendVerificationEmail(email);
  }

  @Public()
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request a password reset email' })
  forgotPassword(@Body('email') email: string) {
    return this.authService.forgotPassword(email);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('verify-reset-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify password reset OTP' })
  verifyResetOtp(@Body('email') email: string, @Body('code') code: string) {
    return this.authService.verifyResetOtp(email, code);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset password using OTP' })
  resetPassword(
    @Body('email') email: string,
    @Body('code') code: string, 
    @Body('password') password: string
  ) {
    return this.authService.resetPasswordWithOtp(email, code, password);
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Refresh access token using refresh token' })
  refresh(@Body('refresh_token') refreshToken: string) {
    return this.authService.refreshToken(refreshToken);
  }

  @Public()
  @Post('setup-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Set password for staff-created account (auto-verifies account)' })
  setupPassword(
    @Body('token') token: string,
    @Body('password') password: string,
    @Body('confirmPassword') confirmPassword: string,
  ) {
    return this.authService.setupPassword(token, password, confirmPassword);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change password for the authenticated user' })
  changePassword(
    @Request() req,
    @Body('currentPassword') currentPassword: string,
    @Body('newPassword') newPassword: string,
  ) {
    return this.authService.changePassword(req.user.id, currentPassword, newPassword);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('setup-pin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Set up a 4-digit PIN for the authenticated user' })
  setupPin(@Request() req, @Body('pin') pin: string) {
    return this.authService.setupPin(req.user.id, pin);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('verify-pin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify current 4-digit PIN for the authenticated user' })
  verifyPin(@Request() req, @Body('pin') pin: string) {
    return this.authService.verifyPin(req.user.id, pin);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('change-pin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Change the 4-digit PIN for the authenticated user' })
  changePin(
    @Request() req,
    @Body('currentPin') currentPin: string,
    @Body('newPin') newPin: string,
  ) {
    return this.authService.changePin(req.user.id, currentPin, newPin);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('login-with-pin')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login with email and PIN' })
  async loginWithPin(
    @Request() req,
    @Body('email') email: string, 
    @Body('pin') pin: string,
    @Body('deviceInfo') deviceInfo?: any
  ) {
    const clientIp = req.headers['x-forwarded-for'] || req.connection?.remoteAddress || req.ip || 'Unknown IP';
    const enhancedDeviceInfo = {
      ...(deviceInfo || {}),
      ip: clientIp
    };

    const user = await this.authService.validatePinLogin(email, pin, enhancedDeviceInfo);
    if (user.twoFactorRequired || user.newDeviceMfaRequired) {
      return user;
    }
    return this.authService.login(user);
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseGuards(LocalAuthGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Login with email and password' })
  @ApiResponse({ status: 200, description: 'Login successful (may return 2FA requirement)' })
  @ApiResponse({ status: 401, description: 'Unauthorized' })
  async login(@Request() req, @Body('deviceInfo') deviceInfo?: any) {
    // If validateUser returned we need 2FA or it's a new device, it will be in req.user
    if (req.user.twoFactorRequired || req.user.newDeviceMfaRequired) {
      return req.user;
    }

    const clientIp = req.headers['x-forwarded-for'] || req.connection?.remoteAddress || req.ip || 'Unknown IP';
    const enhancedDeviceInfo = {
      ...(deviceInfo || {}),
      ip: clientIp
    };

    return this.authService.login(req.user);
  }

  @Public()
  @Post('2fa/verify')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify 2FA code during login' })
  async verify2FA(@Body('userId') userId: string, @Body('code') code: string) {
    return this.authService.verify2FA(userId, code);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get('2fa/setup')
  @ApiOperation({ summary: 'Setup 2FA (returns QR code and backup codes)' })
  async setup2FA(@Request() req) {
    return this.authService.setup2FA(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('2fa/enable')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Enable 2FA after verification' })
  async enable2FA(@Request() req, @Body('code') code: string) {
    return this.authService.enable2FA(req.user.id, code);
  }

  @Public()
  @Post('2fa/new-device/request-email')
  @HttpCode(HttpStatus.OK)
  async requestEmailMfa(@Body('userId') userId: string) {
    return this.authService.requestEmailMfa(userId);
  }

  @Public()
  @Post('2fa/new-device/request-push')
  @HttpCode(HttpStatus.OK)
  async requestPushMfa(@Body('userId') userId: string, @Body('targetDeviceId') targetDeviceId: string, @Body('newDeviceName') newDeviceName?: string) {
    return this.authService.requestPushMfa(userId, targetDeviceId, newDeviceName);
  }

  @Public()
  @Post('2fa/new-device/verify')
  @HttpCode(HttpStatus.OK)
  async verifyNewDevice(@Body('userId') userId: string, @Body('code') code: string, @Body('deviceInfo') deviceInfo: any) {
    return this.authService.verifyLoginMfa(userId, code, deviceInfo);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('2fa/new-device/approve')
  @HttpCode(HttpStatus.OK)
  async approveNewDevice(@Request() req, @Body('userId') userId: string) {
    if (req.user.id !== userId) throw new ForbiddenException();
    return this.authService.approveNewDeviceLogin(userId);
  }

  @Public()
  @Get('2fa/new-device/status/:userId')
  async getNewDeviceStatus(@Param('userId') userId: string) {
    return this.authService.checkNewDeviceStatus(userId);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('update-device-metadata')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Update push token and metadata for a trusted device' })
  async updateDeviceMetadata(@Request() req, @Body('deviceInfo') deviceInfo: any) {
    console.log(`[AUTH] Updating device metadata for user: ${req.user.id}`);
    console.log(`[AUTH] Device Info received:`, JSON.stringify(deviceInfo));
    return this.authService.updateDeviceMetadata(req.user.id, deviceInfo);
  }

  @UseGuards(JwtAuthGuard)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get('profile')
  @ApiOperation({ summary: 'Get current user profile' })
  getProfile(@Request() req) {
    return req.user;
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Patch('avatar')
  @ApiOperation({ summary: 'Upload user avatar to Cloudinary' })
  @UseInterceptors(FileInterceptor('avatar'))
  uploadAvatar(@Request() req, @UploadedFile() file: Express.Multer.File) {
    return this.authService.uploadAvatar(req.user.id, file);
  }
}

