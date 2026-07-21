import { IsEmail, IsNotEmpty, IsOptional, IsString, MinLength, IsPhoneNumber } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateUserDto {
  @ApiProperty({ example: 'John Doe', description: 'Full name of the user' })
  @IsNotEmpty()
  @IsString()
  fullName: string;

  @ApiProperty({ example: 'john@example.com', description: 'Unique email address' })
  @IsNotEmpty()
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'password123', description: 'Password (min 8 characters)' })
  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  password: string;

  @ApiProperty({ example: 'password123', description: 'Confirm Password' })
  @IsNotEmpty()
  @IsString()
  @MinLength(8)
  confirmPassword: string;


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
    example: 'https://res.cloudinary.com/demo/image/upload/v12345/sample.jpg', 
    description: 'Avatar URL',
    required: false 
  })
  @IsString()
  @IsOptional()
  avatarUrl?: string;

  @ApiProperty({ description: 'Device information for push notifications', required: false })
  @IsOptional()
  deviceInfo?: any;
}
