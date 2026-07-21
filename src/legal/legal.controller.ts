import { Controller, Get, Post, Body, Query, UseGuards } from '@nestjs/common';
import { Public } from '../auth/guards/jwt-auth.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { PrismaService } from '../prisma/prisma.service';

export const DEFAULT_CONTENT = {
  English: {
    title: "Privacy Policy & Legal Terms",
    lastUpdated: "Last updated: June 18, 2026",
    sections: [
      {
        title: "1. Information We Collect",
        content: "We collect information you provide directly to us when creating an account, completing transactions, or requesting support. This includes your full name, email address, phone number, NIF/NINU, and address."
      },
      {
        title: "2. How We Use Your Information",
        content: "We use the collected information to process transactions, prevent fraud, secure your account with biometrics, notify you about account activity, and provide customer support."
      },
      {
        title: "3. Data Security",
        content: "We implement robust security measures, including hashing passwords and PINs, encrypting communications, and using industry-standard secure storage solutions on your device and our servers."
      },
      {
        title: "4. Third-Party Sharing",
        content: "We do not sell or rent your personal information to third parties. We may share information with financial service integrations (like Agisa) solely to complete transactions you authorize."
      }
    ]
  },
  Kreyòl: {
    title: "Règleman sou Konfidansyalite ak Tèm Legal",
    lastUpdated: "Dènye mizajou: 18 Jen 2026",
    sections: [
      {
        title: "1. Enfòmasyon Nou Kolekte",
        content: "Nou kolekte enfòmasyon ou bay dirèkteman lè w ap kreye yon kont, fè tranzaksyon, oswa mande sipò. Sa gen ladan non konplè ou, imèl, nimewo telefòn, NIF/NINU, ak adrès ou."
      },
      {
        title: "2. Kijan Nou Itilize Enfòmasyon Ou Yo",
        content: "Nou itilize enfòmasyon sa yo pou jere tranzaksyon yo, anpeche fwod, sekirize kont ou ak byometrik, voye alèt sou aktivite kont ou, epi ba ou sipò lè w bezwen."
      },
      {
        title: "3. Sekirite Done Yo",
        content: "Nou mete an plas gwo mezi sekirite, tankou ankodaj modpas ak kòd PIN, chifreman kominikasyon yo, ak itilizasyon solisyon depo sekirite ki respekte estanda endistri yo sou aparèy ou ak sou sèvè nou yo."
      },
      {
        title: "4. Pataje ak Twazyèm Pati",
        content: "Nou pa vann ni lwe enfòmasyon pèsonèl ou bay lòt moun. Nou ka pataje enfòmasyon yo sèlman ak sèvis finansye patnè nou yo (tankou Agisa) pou konplete tranzaksyon ou otorize yo."
      }
    ]
  },
  Français: {
    title: "Politique de Confidentialité et Conditions Légales",
    lastUpdated: "Dernière mise à jour : 18 juin 2026",
    sections: [
      {
        title: "1. Informations que nous collectons",
        content: "Nous collectons les informations que vous nous fournissez directement lors de la création d'un compte, de la réalisation de transactions ou d'une demande d'assistance. Cela inclut votre nom complet, votre adresse e-mail, votre numéro de téléphone, votre NIF/NINU et votre adresse."
      },
      {
        title: "2. Utilisation de vos informations",
        content: "Nous utilisons les informations collectées pour traiter les transactions, prévenir la fraude, sécuriser votre compte avec la biométrie, vous informer de l'activité du compte et fournir une assistance clientèle."
      },
      {
        title: "3. Securité des données",
        content: "Nous mettons en œuvre des mesures de sécurité robustes, notamment le hachage des mots de passe et des codes PIN, le chiffrement des communications et l'utilisation de solutions de stockage sécurisées standard sur votre appareil et nos serveurs."
      },
      {
        title: "4. Partage avec des tiers",
        content: "Nous ne vendons ni ne louons vos informations personnelles à des tiers. Nous pouvons partager des informations avec des intégrations de services financiers (comme Agisa) uniquement pour finaliser les transactions que vous autorisez."
      }
    ]
  }
};

@ApiTags('Legal')
@Controller('legal')
export class LegalController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get('privacy-policy')
  @ApiOperation({ summary: 'Get the dynamic privacy policy terms' })
  async getPrivacyPolicy(@Query('lang') lang?: string) {
    const selectedLang = lang === 'Kreyòl' ? 'Kreyòl' : lang === 'Français' ? 'Français' : 'English';
    const key = 'privacy-policy';

    let content = await this.prisma.legalContent.findUnique({
      where: {
        lang_key: {
          lang: selectedLang,
          key,
        },
      },
    });

    if (!content) {
      const defaults = DEFAULT_CONTENT[selectedLang];
      content = await this.prisma.legalContent.create({
        data: {
          lang: selectedLang,
          key,
          title: defaults.title,
          lastUpdated: defaults.lastUpdated,
          sections: defaults.sections as any,
        },
      });
    }

    return content;
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('privacy-policy')
  @ApiOperation({ summary: 'Update or create privacy policy terms (Backoffice admin endpoint)' })
  async updatePrivacyPolicy(
    @Body() body: { lang: string; title: string; lastUpdated: string; sections: any[] }
  ) {
    const { lang, title, lastUpdated, sections } = body;
    const selectedLang = lang === 'Kreyòl' ? 'Kreyòl' : lang === 'Français' ? 'Français' : 'English';
    const key = 'privacy-policy';

    return this.prisma.legalContent.upsert({
      where: {
        lang_key: {
          lang: selectedLang,
          key,
        },
      },
      update: {
        title,
        lastUpdated,
        sections: sections as any,
      },
      create: {
        lang: selectedLang,
        key,
        title,
        lastUpdated,
        sections: sections as any,
      },
    });
  }
}
