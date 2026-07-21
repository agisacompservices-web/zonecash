import { IsEmail, IsOptional, IsString, IsPhoneNumber } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

/**
 * DTO for staff-created users.
 * Password is NOT required — a setup link will be emailed to the user.
 */
export class CreateStaffUserDto {
  @ApiProperty({ example: 'John Doe', description: 'Full name of the user' })
  @IsString()
  fullName: string;

  @ApiProperty({ example: 'john@example.com', description: 'Unique email address' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: '+50937000000', description: 'Unique phone number', required: false })
  @IsPhoneNumber()
  @IsOptional()
  phone?: string;

  @ApiProperty({ example: '734, rue sylvestre', description: 'Street address', required: false })
  @IsString()
  @IsOptional()
  adresseLigne1?: string;

  @ApiProperty({ example: 'Nord', description: 'Department', required: false })
  @IsString()
  @IsOptional()
  departement?: string;

  @ApiProperty({ example: 'Saint-Raphael', description: 'Commune', required: false })
  @IsString()
  @IsOptional()
  commune?: string;

  @ApiProperty({ example: 'Sanyago', description: 'Section communale', required: false })
  @IsString()
  @IsOptional()
  sectionCommunale?: string;

  @ApiProperty({
    example: 'https://res.cloudinary.com/demo/image/upload/sample.jpg',
    description: 'Avatar URL',
    required: false,
  })
  @IsString()
  @IsOptional()
  avatarUrl?: string;
}
