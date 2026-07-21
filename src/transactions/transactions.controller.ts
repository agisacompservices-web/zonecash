import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  UseGuards,
  Request,
  ParseIntPipe,
  DefaultValuePipe,
} from '@nestjs/common';
import { TransactionsService } from './transactions.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { TransferDto } from './dto/transfer.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';

@ApiTags('Transactions')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly transactionsService: TransactionsService) {}

  @Post()
  @ApiOperation({ summary: 'Create a transaction (updates account balance)' })
  create(@Body() dto: CreateTransactionDto, @Request() req: any) {
    return this.transactionsService.create(req.user.id, dto);
  }

  @Post('transfer')
  @ApiOperation({ summary: 'Transfer between two accounts (with auto currency conversion)' })
  transfer(@Body() dto: TransferDto, @Request() req: any) {
    return this.transactionsService.transfer(req.user.id, dto);
  }

  @Post('schedule')
  @ApiOperation({ summary: 'Schedule a transfer for a future date' })
  scheduleTransfer(@Body() dto: { fromAccountId: string; toAccountId: string; amount: number; description?: string; scheduledDate: string }, @Request() req: any) {
    return this.transactionsService.scheduleTransfer(req.user.id, dto);
  }

  @Get('all')
  @ApiOperation({ summary: '[Admin] Get all transactions in the system' })
  @ApiQuery({ name: 'skip', required: false, type: Number })
  @ApiQuery({ name: 'take', required: false, type: Number })
  findAll(
    @Query('skip', new DefaultValuePipe(0), ParseIntPipe) skip: number,
    @Query('take', new DefaultValuePipe(100), ParseIntPipe) take: number,
  ) {
    return this.transactionsService.findAll({ skip, take });
  }

  @Get()
  @ApiOperation({ summary: 'Get all transactions across all accounts of the logged-in user' })
  @ApiQuery({ name: 'skip', required: false, type: Number })
  @ApiQuery({ name: 'take', required: false, type: Number })
  findAllByUser(
    @Request() req: any,
    @Query('skip', new DefaultValuePipe(0), ParseIntPipe) skip: number,
    @Query('take', new DefaultValuePipe(50), ParseIntPipe) take: number,
  ) {
    return this.transactionsService.findAllByUser(req.user.id, { skip, take });
  }

  @Get('account/:accountId')
  @ApiOperation({ summary: 'Get transactions for a specific account' })
  @ApiQuery({ name: 'skip', required: false, type: Number })
  @ApiQuery({ name: 'take', required: false, type: Number })
  findAllByAccount(
    @Param('accountId') accountId: string,
    @Request() req: any,
    @Query('skip', new DefaultValuePipe(0), ParseIntPipe) skip: number,
    @Query('take', new DefaultValuePipe(50), ParseIntPipe) take: number,
  ) {
    return this.transactionsService.findAllByAccount(accountId, req.user.id, { skip, take });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single transaction by ID' })
  findOne(@Param('id') id: string, @Request() req: any) {
    return this.transactionsService.findOne(id, req.user.id);
  }

  @Post(':id/cancel')
  @ApiOperation({ summary: 'Cancel a scheduled transfer and refund the user' })
  cancelScheduledTransfer(@Param('id') id: string, @Request() req: any) {
    return this.transactionsService.cancelScheduledTransfer(req.user.id, id);
  }
}
