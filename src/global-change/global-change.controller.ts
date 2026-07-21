import { Body, Controller, Get, Param, Post, Req, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { GlobalChangeService } from './global-change.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { FileInterceptor } from '@nestjs/platform-express';

// Triggering recompile for new routes
@Controller('global-change')
export class GlobalChangeController {
  constructor(private readonly service: GlobalChangeService) {}

  @Get('fees')
  @UseGuards(JwtAuthGuard)
  getFees() {
    return this.service.getFees();
  }

  @Get('basket')
  @UseGuards(JwtAuthGuard)
  getBasket() {
    return this.service.getBasket();
  }

  @Get('status')
  @UseGuards(JwtAuthGuard)
  getStatus(@Req() req: any) {
    return this.service.getStatus(req.user.id);
  }

  // -------------------------------------------------------------
  // P2P Requests
  // -------------------------------------------------------------

  @Post('request')
  @UseGuards(JwtAuthGuard)
  createRequest(@Req() req: any, @Body() dto: { amount: number; currency: 'HTG' | 'USD'; targetCurrency: 'HTG' | 'USD'; accountId: string }) {
    return this.service.createRequest(req.user.id, dto);
  }

  @Get('requests/my')
  @UseGuards(JwtAuthGuard)
  getMyRequests(@Req() req: any) {
    return this.service.getMyRequests(req.user.id);
  }

  @Get('requests/pending')
  @UseGuards(JwtAuthGuard)
  getPendingRequests(@Req() req: any) {
    return this.service.getPendingRequests(req.user.id);
  }

  @Post('request/:id/accept')
  @UseGuards(JwtAuthGuard)
  acceptRequest(@Req() req: any, @Param('id') id: string) {
    return this.service.acceptRequest(req.user.id, id);
  }

  @Post('request/:id/complete')
  @UseGuards(JwtAuthGuard)
  completeRequest(@Req() req: any, @Param('id') id: string, @Body('accountId') accountId: string) {
    return this.service.completeRequest(req.user.id, id, accountId);
  }

  @Get('registrations')
  @UseGuards(JwtAuthGuard)
  getAllRegistrations() {
    return this.service.getAllRegistrations();
  }

  @Post('approve')
  @UseGuards(JwtAuthGuard)
  approve(@Body('id') id: string) {
    return this.service.approveRegistration(id);
  }

  @Post('reject')
  @UseGuards(JwtAuthGuard)
  reject(@Body('id') id: string) {
    return this.service.rejectRegistration(id);
  }

  @Post('register')
  @UseGuards(JwtAuthGuard)
  @UseInterceptors(FileInterceptor('patent'))
  register(
    @Req() req: any,
    @Body() dto: any,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.service.register(req.user.id, dto, file);
  }
}
