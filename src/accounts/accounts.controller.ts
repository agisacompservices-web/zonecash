import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseGuards,
  Request,
  HttpCode,
  HttpStatus,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AccountsService } from './accounts.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';

@ApiTags('Accounts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('accounts')
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Post()
  @ApiOperation({ summary: 'Kreye yon nouvo kont pou itilizatè konekte a' })
  @UseInterceptors(FileInterceptor('document'))
  create(
    @Body() dto: CreateAccountDto,
    @Request() req: any,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    console.log(`[AccountsController] Create account attempt:`, JSON.stringify(dto), `File attached: ${!!file}`);
    return this.accountsService.create(req.user.id, dto, file);
  }

  @Get('business-fee')
  @ApiOperation({ summary: 'Jwenn frè pou louvri yon kont biznis' })
  getBusinessFee() {
    return this.accountsService.getBusinessAccountFee();
  }

  @Get('all')
  @ApiOperation({ summary: '[Admin] Jwenn tout kont nan sistèm nan' })
  findAllAdmin() {
    return this.accountsService.findAll();
  }

  @Get('pending-business')
  @ApiOperation({ summary: '[Admin] Jwenn tout kont biznes ki bezwen validasyon' })
  getPendingBusinessAccounts() {
    return this.accountsService.getPendingBusinessAccounts();
  }

  @Patch(':id/status')
  @ApiOperation({ summary: '[Admin] Apwouve oswa Rejte yon kont biznes' })
  updateStatus(@Param('id') id: string, @Body('status') status: 'ACTIVE' | 'REJECTED') {
    return this.accountsService.updateAccountStatus(id, status);
  }

  @Get('user/:userId')
  @ApiOperation({ summary: '[Admin] Jwenn tout kont yon itilizatè espesifik' })
  findByUser(@Param('userId') userId: string) {
    return this.accountsService.findAllByUser(userId);
  }

  @Get()
  @ApiOperation({ summary: 'Jwenn tout kont itilizatè konekte a' })
  findAll(@Request() req: any) {
    return this.accountsService.findAllByUser(req.user.id);
  }

  @Get('businesses')
  @ApiOperation({ summary: 'Jwenn tout kont biznis aktif yo' })
  getActiveBusinesses() {
    return this.accountsService.getActiveBusinesses();
  }

  @Get('lookup/:accountNumber')
  @ApiOperation({ summary: 'Look up account by number — returns owner name + currency, no balance' })
  lookup(@Param('accountNumber') accountNumber: string, @Request() req: any) {
    return this.accountsService.lookupByAccountNumber(accountNumber, req.user.id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Jwenn yon kont espesifik pa ID' })
  findOne(@Param('id') id: string, @Request() req: any) {
    return this.accountsService.findOne(id, req.user.id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Modifye koulè, icon oswa dokiman yon kont' })
  @UseInterceptors(FileInterceptor('document'))
  update(
    @Param('id') id: string,
    @Body() dto: UpdateAccountDto,
    @Request() req: any,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.accountsService.update(id, req.user.id, dto, file);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Efase yon kont (sèlman si balans = 0)' })
  remove(@Param('id') id: string, @Request() req: any) {
    return this.accountsService.remove(id, req.user.id);
  }
}
