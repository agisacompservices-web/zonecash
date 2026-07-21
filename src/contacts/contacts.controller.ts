import { Controller, Get, Post, Delete, Body, Param, UseGuards, Request } from '@nestjs/common';
import { ContactsService } from './contacts.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

class SaveContactDto {
  @IsString() name!: string;
  @IsString() accountNumber!: string;
  @IsOptional() @IsString() ownerName?: string;
  @IsOptional() @IsString() currency?: string;
}

@ApiTags('Contacts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('contacts')
export class ContactsController {
  constructor(private readonly contactsService: ContactsService) {}

  @Get()
  @ApiOperation({ summary: 'Get all contacts for logged-in user' })
  findAll(@Request() req: any) {
    return this.contactsService.findAll(req.user.id);
  }

  @Post()
  @ApiOperation({ summary: 'Save or update a contact' })
  save(@Body() dto: SaveContactDto, @Request() req: any) {
    return this.contactsService.save(req.user.id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a contact' })
  remove(@Param('id') id: string, @Request() req: any) {
    return this.contactsService.remove(id, req.user.id);
  }
}
