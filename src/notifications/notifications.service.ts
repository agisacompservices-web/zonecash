import { Injectable, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Expo } from 'expo-server-sdk';
import { NotificationType } from '../generated/client/enums';
import * as admin from 'firebase-admin';
import * as path from 'path';

@Injectable()
export class NotificationsService implements OnModuleInit {
  private expo = new Expo();
  private firebaseApp: admin.app.App;

  constructor(private readonly prisma: PrismaService) {}

  onModuleInit() {
    try {
      const serviceAccount = require(path.join(process.cwd(), 'src/firebase-adminsdk.json'));
      this.firebaseApp = admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
      console.log('[NotificationsService] Firebase Admin SDK initialized');
    } catch (err) {
      console.error('[NotificationsService] Firebase initialization failed:', err);
    }
  }

  async create(
    userId: string,
    title: string,
    message: string,
    type: NotificationType = 'SYSTEM',
    data?: Record<string, any>,
  ) {
    return this.prisma.notification.create({
      data: { userId, title, message, type, data },
    });
  }

  async sendPushToUser(
    userId: string,
    title: string,
    body: string,
    data?: Record<string, any>,
  ) {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) return;

    const trustedDevices = (user.trustedDevices as any[]) ?? [];

    // Pou chak aparèy — prefere FCM si disponib, sino Expo
    // Konsa on evite voye 2 push pou menm aparèy (Expo + FCM doublon)
    const sentDeviceIds = new Set<string>();

    for (const device of trustedDevices) {
      const deviceId = device.deviceId || device.id || device.expoPushToken || device.fcmToken;

      // Ignore aparèy duplike (menm device ID)
      if (deviceId && sentDeviceIds.has(deviceId)) continue;
      if (deviceId) sentDeviceIds.add(deviceId);

      const fcmToken = device.fcmToken || device.pushToken;
      const expoToken = device.expoPushToken;

      // Prefere FCM (Firebase) si disponib
      if (fcmToken && !Expo.isExpoPushToken(fcmToken) && this.firebaseApp) {
        try {
          await this.firebaseApp.messaging().send({
            token: fcmToken,
            notification: { title, body },
            data: data ? Object.entries(data).reduce((acc, [k, v]) => ({ ...acc, [k]: String(v) }), {}) : {},
          });
        } catch (err: any) {
          if (err?.code === 'messaging/mismatched-credential') {
            console.warn(`[NotificationsService] FCM Sender ID mismatch for token ${fcmToken.substring(0, 15)}... (falling back to Expo Push)`);
          } else {
            console.warn(`[NotificationsService] FCM send failed for token ${fcmToken.substring(0, 15)}...:`, err?.message || err);
          }
          // Si FCM echwe, eseye Expo kòm backup
          if (expoToken && Expo.isExpoPushToken(expoToken)) {
            try {
              await this.expo.sendPushNotificationsAsync([{
                to: expoToken, title, body,
                data: data ?? {}, sound: 'default' as const,
              }]);
            } catch (expErr: any) {
              console.warn(`[NotificationsService] Expo fallback failed for ${expoToken}:`, expErr?.message || expErr);
            }
          }
        }
      } else if (expoToken && Expo.isExpoPushToken(expoToken)) {
        // Sèlman Expo si pa gen FCM
        try {
          await this.expo.sendPushNotificationsAsync([{
            to: expoToken, title, body,
            data: data ?? {}, sound: 'default' as const,
          }]);
        } catch (err) {
          console.warn(`[NotificationsService] Expo Push send failed for token ${expoToken}:`, err);
        }
      }
    }
  }

  async notify(
    userId: string,
    title: string,
    message: string,
    type: NotificationType,
    data?: Record<string, any>,
  ) {
    const saved = await this.create(userId, title, message, type, data);
    await this.sendPushToUser(userId, title, message, { ...data, notificationId: saved.id });
    return saved;
  }

  async findOneByUser(id: string, userId: string) {
    return this.prisma.notification.findFirst({
      where: { id, userId },
    });
  }

  async findAllByUser(userId: string) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markAsRead(id: string, userId: string) {
    return this.prisma.notification.updateMany({
      where: { id, userId },
      data: { isRead: true },
    });
  }

  async markAllAsRead(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true },
    });
  }

  async markAllAsUnread(userId: string) {
    return this.prisma.notification.updateMany({
      where: { userId, isRead: true },
      data: { isRead: false },
    });
  }

  async deleteOne(id: string, userId: string) {
    return this.prisma.notification.deleteMany({ where: { id, userId } });
  }
}
