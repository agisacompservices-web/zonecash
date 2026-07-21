import { Strategy } from 'passport-local';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthService } from '../auth.service';

@Injectable()
export class LocalStrategy extends PassportStrategy(Strategy) {
  constructor(private authService: AuthService) {
    super({ 
      usernameField: 'email',
      passReqToCallback: true,
    });
  }

  async validate(req: any, email: string, password: string): Promise<any> {
    const clientIp = req.headers['x-forwarded-for'] || req.connection?.remoteAddress || req.ip || 'Unknown IP';
    const deviceInfo = {
      ...(req.body.deviceInfo || {}),
      ip: clientIp
    };
    
    console.log('[LocalStrategy] Validating user:', email);
    console.log('[LocalStrategy] req.body.deviceInfo:', req.body.deviceInfo);
    console.log('[LocalStrategy] Enhanced deviceInfo:', deviceInfo);

    const user = await this.authService.validateUser(email, password, deviceInfo);
    if (!user) {
      throw new UnauthorizedException();
    }
    return user;
  }
}
