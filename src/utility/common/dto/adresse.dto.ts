import { IsString, IsNotEmpty, IsOptional } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AdresseDto {
  @ApiProperty({
    example: '734, rue sylvestre',
    description: "Ligne d'adresse principale",
    required: true,
  })
  @IsString()
  @IsNotEmpty()
  adresseLigne1: string;

  @ApiProperty({ example: 'Nord', description: 'Département', required: true })
  @IsString()
  @IsNotEmpty()
  departement: string;

  @ApiProperty({
    example: 'Saint-Raphael',
    description: 'Commune',
    required: true,
  })
  @IsString()
  @IsNotEmpty()
  commune: string;

  @ApiProperty({
    example: 'Sanyago',
    description: 'Section communale',
    required: true,
  })
  @IsString()
  @IsNotEmpty()
  sectionCommunale: string;
}
