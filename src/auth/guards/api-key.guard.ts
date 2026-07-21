import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Guard ki pwoteje endpoint integrasyon yo lè li verifye yon header
 * `x-api-key` kont AGISA_API_KEY (pataje sekrè).
 *
 * Itilize li sou kontrolè ki resevwa apèl ki soti sou
 * Agisa back-office (sa vle di endpoint anba /integrations/agisa/*).
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const apiKey =
      request.headers['x-api-key'] || request.headers['X-API-KEY'];
    const expected = this.configService.get<string>('AGISA_API_KEY');

    if (!expected) {
      throw new ForbiddenException(
        'AGISA_API_KEY pa konfigire sou serveur ZoneCash la.',
      );
    }
    if (!apiKey || apiKey !== expected) {
      throw new ForbiddenException('API Key envalid oswa absan.');
    }
    return true;
  }
}
