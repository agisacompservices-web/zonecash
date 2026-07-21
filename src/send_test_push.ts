import { PrismaClient } from './generated/client/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { Expo } from 'expo-server-sdk';
import * as admin from 'firebase-admin';
import * as path from 'path';

const dbUrl = process.env.DATABASE_URL || 'mysql://root:root@localhost:3306/felcash';
const adapter = new PrismaMariaDb(dbUrl);
const prisma = new PrismaClient({ adapter });
const expo = new Expo();

async function main() {
  await prisma.$connect();
  
  // 1. Get all users with trustedDevices
  const users = await prisma.user.findMany({
    select: {
      id: true,
      fullName: true,
      email: true,
      trustedDevices: true,
    }
  });

  console.log('=== Registered Users and Devices ===');
  for (const user of users) {
    console.log(`\nUser: ${user.fullName} (${user.email}) - ID: ${user.id}`);
    const devices = (user.trustedDevices as any[]) ?? [];
    console.log(`Devices count: ${devices.length}`);
    devices.forEach((d, idx) => {
      console.log(`  Device #${idx + 1}:`, {
        deviceId: d.deviceId || d.id,
        deviceName: d.deviceName,
        fcmToken: d.fcmToken ? `${d.fcmToken.substring(0, 20)}...` : null,
        expoPushToken: d.expoPushToken ? `${d.expoPushToken.substring(0, 20)}...` : null,
        pushToken: d.pushToken ? `${d.pushToken.substring(0, 20)}...` : null,
      });
    });
  }

  // 2. Try to initialize Firebase
  let firebaseApp: admin.app.App | null = null;
  try {
    const serviceAccount = require(path.join(process.cwd(), 'src/firebase-adminsdk.json'));
    firebaseApp = admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    }, 'diagnostic-app');
    console.log('\n[Firebase] Firebase Admin SDK initialized successfully.');
  } catch (err: any) {
    console.error('\n[Firebase] Firebase initialization failed:', err.message || err);
  }

  // 3. Test sending a push to each device found
  console.log('\n=== Testing Push Delivery ===');
  for (const user of users) {
    const devices = (user.trustedDevices as any[]) ?? [];
    if (devices.length === 0) continue;

    console.log(`\nTesting for User: ${user.fullName}`);
    for (const device of devices) {
      const fcmToken = device.fcmToken || device.pushToken;
      const expoToken = device.expoPushToken;

      console.log(`  Device name: ${device.deviceName || 'Unknown'}`);

      // Test FCM if token is present
      if (fcmToken && !Expo.isExpoPushToken(fcmToken)) {
        if (firebaseApp) {
          console.log(`    [FCM] Attempting FCM send to token: ${fcmToken}`);
          try {
            const resp = await firebaseApp.messaging().send({
              token: fcmToken,
              notification: { title: 'Test FCM', body: 'This is a test notification via FCM direct' },
            });
            console.log(`    [FCM] SUCCESS:`, resp);
          } catch (err: any) {
            console.error(`    [FCM] FAILED:`, err.message || err);
          }
        } else {
          console.log(`    [FCM] Skipped: Firebase App not initialized.`);
        }
      }

      // Test Expo if token is present
      if (expoToken && Expo.isExpoPushToken(expoToken)) {
        console.log(`    [Expo] Attempting Expo send to token: ${expoToken}`);
        try {
          const resp = await expo.sendPushNotificationsAsync([{
            to: expoToken,
            title: 'Test Expo',
            body: 'This is a test notification via Expo Push',
            sound: 'default',
          }]);
          console.log(`    [Expo] SUCCESS:`, JSON.stringify(resp, null, 2));
        } catch (err: any) {
          console.error(`    [Expo] FAILED:`, err.message || err);
        }
      }
    }
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
