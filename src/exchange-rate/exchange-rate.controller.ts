import { Controller, Get, Patch, Body, UseGuards } from '@nestjs/common';
import { ExchangeRateService } from './exchange-rate.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { IsNumber, Min } from 'class-validator';

class UpdateRateDto {
  @IsNumber() @Min(0.0001) vente!: number;
  @IsNumber() @Min(0.0001) achat!: number;
  @IsNumber() @Min(0.0001) reference!: number;
}

@ApiTags('Exchange Rate')
@Controller('exchange-rate')
export class ExchangeRateController {
  constructor(private readonly service: ExchangeRateService) { }

  @Get()
  @ApiOperation({ summary: 'Get current exchange rates (public)' })
  getCurrent() {
    return this.service.getCurrent();
  }

  @Patch()
  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard)
  @ApiOperation({ summary: 'Update exchange rates (admin)' })
  update(@Body() dto: UpdateRateDto) {
    return this.service.upsert(dto.vente, dto.achat, dto.reference);
  }
}
