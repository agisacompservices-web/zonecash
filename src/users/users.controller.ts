import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  UseInterceptors,
  ClassSerializerInterceptor,
  NotFoundException,
  ForbiddenException,
  Request,
  UseGuards,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { AccountsService } from '../accounts/accounts.service';
import { CreateUserDto } from './dto/create-user.dto';
import { CreateStaffUserDto } from './dto/create-staff-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { User } from './entities/user.entity';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApiOperation, ApiTags, ApiBearerAuth } from '@nestjs/swagger';

@ApiTags('Users')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('users')
@UseInterceptors(ClassSerializerInterceptor)
export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly accountsService: AccountsService,
  ) {}

  /**
   * POST /users
   * Create a new user by an authenticated staff member (e.g., a branch agent).
   * This is different from the public /auth/register endpoint.
   * The new user will receive a Welcome email prompting them to set up their password.
   */
  @Post()
  @ApiOperation({ summary: 'Create a new user (authenticated staff only)' })
  async create(@Body() createStaffUserDto: CreateStaffUserDto, @Request() req: any) {
    const user = await this.usersService.createByStaff(createStaffUserDto);
    await this.accountsService.createDefaultAccounts(user.id);
    return new User(user);
  }

  @Get()
  @ApiOperation({ summary: 'Get all users' })
  async findAll() {
    const users = await this.usersService.findAll();
    return users.map((user) => new User(user));
  }

  @Get(':id/accounts')
  @ApiOperation({ summary: 'Get all accounts for a specific user' })
  async findUserAccounts(@Param('id') id: string) {
    return this.accountsService.findAllByUser(id);
  }

  @Patch('profile')
  @ApiOperation({ summary: 'Update authenticated user profile' })
  async updateProfile(@Request() req: any, @Body() body: any) {
    const { phone, adresseLigne1, departement, commune, sectionCommunale, nif, secondaryEmail, secondaryPhone, profession, workAt } = body;
    const updateData: any = {};
    if (phone !== undefined) updateData.phone = phone;
    if (adresseLigne1 !== undefined) updateData.adresseLigne1 = adresseLigne1;
    if (departement !== undefined) updateData.departement = departement;
    if (commune !== undefined) updateData.commune = commune;
    if (sectionCommunale !== undefined) updateData.sectionCommunale = sectionCommunale;
    if (nif !== undefined) updateData.nif = nif;
    if (secondaryEmail !== undefined) updateData.secondaryEmail = secondaryEmail;
    if (secondaryPhone !== undefined) updateData.secondaryPhone = secondaryPhone;
    if (profession !== undefined) updateData.profession = profession;
    if (workAt !== undefined) updateData.workAt = workAt;

    const user = await this.usersService.update(req.user.id, updateData);
    return new User(user);
  }

  @Patch('preferences')
  @ApiOperation({ summary: 'Update authenticated user notification preferences' })
  async updatePreferences(@Request() req: any, @Body() body: any) {
    const { pushNotif, emailNotif, transNotif } = body;
    const updateData: any = {};
    if (pushNotif !== undefined) updateData.pushNotif = pushNotif;
    if (emailNotif !== undefined) updateData.emailNotif = emailNotif;
    if (transNotif !== undefined) updateData.transNotif = transNotif;

    const user = await this.usersService.update(req.user.id, updateData);
    return new User(user);
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Get all active sessions for the authenticated user' })
  async getSessions(@Request() req: any) {
    const user = await this.usersService.findOne(req.user.id);
    return user?.activityLogs || [];
  }

  @Delete('sessions/:sessionId')
  @ApiOperation({ summary: 'Terminate a specific session' })
  async terminateSession(@Request() req: any, @Param('sessionId') sessionId: string) {
    const user = await this.usersService.findOne(req.user.id);
    if (!user) throw new NotFoundException('User not found');

    const logs = (user.activityLogs as any[]) || [];
    const updatedLogs = logs.filter(l => l.id !== sessionId);

    await this.usersService.update(req.user.id, { activityLogs: updatedLogs as any });
    return updatedLogs;
  }

  @Get('devices')
  @ApiOperation({ summary: 'Get all trusted devices for the authenticated user' })
  async getTrustedDevices(@Request() req: any) {
    const user = await this.usersService.findOne(req.user.id);
    return user?.trustedDevices || [];
  }

  @Delete('devices/:deviceId')
  @ApiOperation({ summary: 'Remove a specific trusted device' })
  async removeTrustedDevice(@Request() req: any, @Param('deviceId') deviceId: string) {
    const user = await this.usersService.findOne(req.user.id);
    if (!user) throw new NotFoundException('User not found');

    const devices = (user.trustedDevices as any[]) || [];
    const updatedDevices = devices.filter(d => d.deviceId !== deviceId);

    await this.usersService.update(req.user.id, { trustedDevices: updatedDevices as any });
    return updatedDevices;
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a user by ID' })
  async findOne(@Param('id') id: string, @Request() req) {
    if (req.user.id !== id) throw new ForbiddenException();
    const user = await this.usersService.findOne(id);
    if (!user) throw new NotFoundException(`User with ID ${id} not found`);
    return new User(user);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update a user by ID' })
  async update(@Param('id') id: string, @Body() updateUserDto: UpdateUserDto, @Request() req) {
    if (req.user.id !== id) throw new ForbiddenException();
    const user = await this.usersService.update(id, updateUserDto);
    if (!user) throw new NotFoundException(`User with ID ${id} not found`);
    return new User(user);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a user by ID' })
  async remove(@Param('id') id: string, @Request() req) {
    if (req.user.id !== id) throw new ForbiddenException();
    const user = await this.usersService.remove(id);
    if (!user) throw new NotFoundException(`User with ID ${id} not found`);
    return { message: 'User deleted successfully' };
  }
}
